using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using System.Threading.Channels;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Tarol.Persistence;

/// <summary>
/// Tells Tarol Lens (LENS_URL) what a running Tarol host does: the framework's spans (changes, reactions, projections), as any
/// OpenTelemetry collector would get them, and the recorded events with their data, which no span carries.
/// </summary>
internal static class StartupHook
{
    static readonly Channel<object> Out = Channel.CreateUnbounded<object>();
    static IServiceProvider? _services;
    static GlobalPosition _seen;

    public static void Initialize()
    {
        if (Environment.GetEnvironmentVariable("LENS_URL") is not { Length: > 0 } url) return;
        // the host says when it is built: the way EF Core's tools find an application's services
        DiagnosticListener.AllListeners.Subscribe(new On<DiagnosticListener>(l =>
        {
            if (l.Name == "Microsoft.Extensions.Hosting")
                l.Subscribe(new On<KeyValuePair<string, object?>>(e => { if (e is { Key: "HostBuilt", Value: IHost host }) _services = host.Services; }));
        }));
        ActivitySource.AddActivityListener(new ActivityListener
        {
            ShouldListenTo = s => s.Name.StartsWith("Tarol.", StringComparison.Ordinal) || s.Name == "Microsoft.AspNetCore",
            Sample = (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllDataAndRecorded,
            ActivityStopped = a => { if (a.Source.Name.StartsWith("Tarol.", StringComparison.Ordinal)) Out.Writer.TryWrite(Span(a)); },
        });
        _ = Task.Run(() => Send(new Uri(url)));
    }

    static object Span(Activity a) => new
    {
        t = "span", source = a.Source.Name, name = a.DisplayName, trace = a.TraceId.ToHexString(), span = a.SpanId.ToHexString(),
        parent = a.ParentSpanId == default ? null : a.ParentSpanId.ToHexString(), links = a.Links.Select(l => l.Context.TraceId.ToHexString()).ToArray(),
        at = new DateTimeOffset(a.StartTimeUtc).ToUnixTimeMilliseconds(), ms = Math.Round(a.Duration.TotalMilliseconds, 2),
        // business time: a refused change records no event that would say it
        now = (_services?.GetService<TimeProvider>() ?? TimeProvider.System).GetUtcNow(), status = a.Status.ToString(), why = a.StatusDescription, tags = a.TagObjects.ToDictionary(t => t.Key, t => t.Value?.ToString()),
    };

    static async Task Send(Uri url)
    {
        using var http = new HttpClient { BaseAddress = url };
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web) { TypeInfoResolver = new DefaultJsonTypeInfoResolver() };
        await foreach (var first in Out.Reader.ReadAllAsync())
        {
            var batch = new List<object>();
            for (object? m = first; m is not null; m = Out.Reader.TryRead(out var next) ? next : null)
                batch.Add(m);
            // a span ends after its commit, so its events are readable now: they go before it
            try { batch.InsertRange(0, await Recorded(json)); } catch (Exception e) { batch.Add(new { t = "problem", what = e.ToString() }); }
            try { using var _ = await http.PostAsync("/probe", new StringContent(JsonSerializer.Serialize(batch, json))); } catch (HttpRequestException) { /* no lens: the product goes on */ }
        }
    }

    static async Task<List<object>> Recorded(JsonSerializerOptions json)
    {
        var list = new List<object>();
        if (_services?.GetService<IEventFeed>() is not { } feed) return list;
        await foreach (var p in feed.ReadAll(_seen, 200, CancellationToken.None))
        {
            _seen = p.Position;
            var (r, e) = (p.Event, p.Event.Event.Event);
            list.Add(new
            {
                t = "event", id = r.EventId, stream = r.StreamId, streamType = p.StreamType, entity = r.Event.EntityId, version = r.Event.Version, type = e.GetType().FullName,
                at = r.RecordedAt, data = JsonSerializer.SerializeToElement(e, e.GetType(), json), who = r.Context.Actor.ToString(),
                correlation = r.Context.CorrelationId.ToString(), causation = r.Context.CausationId.Match<string?>(static c => c.ToString(), static () => null),
            });
        }
        return list;
    }

    sealed class On<T>(Action<T> next) : IObserver<T>
    {
        public void OnCompleted() { }
        public void OnError(Exception error) { }
        public void OnNext(T value) => next(value);
    }
}
