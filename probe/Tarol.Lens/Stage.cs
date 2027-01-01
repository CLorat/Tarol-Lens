using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using System.Threading.Channels;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Tarol.Changes;
using Tarol.Changes.AspNetCore;
using Tarol.Persistence;

namespace Tarol.Lens;

/// <summary>What the lens holds of a host, what waits there, and the two lines to the lens: what happens, and what it asks for.</summary>
sealed class Stage
{
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { TypeInfoResolver = new DefaultJsonTypeInfoResolver() };

    /// <summary>A piece of work the outbox holds: one reaction (or publication, or effect) to one event.</summary>
    sealed class Work
    {
        public required PositionedEvent Event { get; init; }
        public required string Reaction { get; init; }
        public required DateTimeOffset DueAt { get; init; }
        /// <summary>A timer runs by its time; everything else of one stream runs in the stream's order.</summary>
        public required bool Timer { get; init; }
        public int Attempts { get; set; }
        public string? LastError { get; set; }
        public DateTimeOffset? RetryAt { get; set; }
        public bool Asked { get; set; }
        public bool Running { get; set; }
        /// <summary>When it began, by the machine's clock.</summary>
        public DateTimeOffset Since { get; set; }
        public (Guid, string) Key => (Event.Event.EventId, Reaction);
        public string? Tenant => TenantOf(Event);
        public (string, Guid, string) Line => (Event.StreamType, Event.Event.StreamId, Reaction);
    }

    readonly Channel<object?> _out = Channel.CreateUnbounded<object?>();
    readonly Uri _lens;
    readonly LensClock _clock;
    readonly People _people = new();
    readonly Lock _gate = new();
    readonly List<Work> _waiting = [];
    readonly HashSet<(Guid, string)> _ended = [];
    readonly Dictionary<Guid, PositionedEvent> _events = [];
    bool _holdsWork;
    /// <summary>The tenants tests were played in: what waits there isn't shown beside the product's own work.</summary>
    readonly HashSet<string> _stories = [];
    string? _story;
    (DateTimeOffset At, bool Running) _own;
    GlobalPosition? _listsEnd;
    readonly bool _holdLists;
    GlobalPosition _seen;
    IServiceProvider? _services;
    IOutboxRowHandler? _rows;
    IEventFeed? _feed;
    IOutbox? _outbox;
    bool _caughtUp;
    string? _told;

    public Stage(Uri lens, string hold)
    {
        _lens = lens;
        _clock = new LensClock(running: !hold.Contains("time", StringComparison.Ordinal));
        _holdsWork = hold.Contains("work", StringComparison.Ordinal);
        _holdLists = hold.Contains("lists", StringComparison.Ordinal);
        if (_holdLists) _listsEnd = GlobalPosition.Start;
    }

    public bool HoldsWork { get { lock (_gate) return _holdsWork; } }
    public bool HasAsked { get { lock (_gate) return _waiting.Any(w => w.Asked && !w.Running); } }
    /// <summary>The last event the lists may read; <see langword="null"/>: all.</summary>
    public GlobalPosition? ListsEnd { get { lock (_gate) return _listsEnd; } }

    // ---- while the host is built ----

    public void Wrap(IServiceCollection services)
    {
        services.RemoveAll<TimeProvider>();
        services.AddSingleton<TimeProvider>(_clock);
        // leases, backoffs and polling stay on the machine's clock, or a paused host would never retry
        services.TryAddSingleton(new InfrastructureClock(TimeProvider.System));
        // a store without a signal has its lists look every 100 ms, and a test waits for each of them; one with a signal keeps its own
        services.TryAddSingleton<Tarol.Queries.IFeedSignal>(_wake);
        Decorate<IOutbox>(services, o => HeldOutbox.Of(o, this));
        Decorate<IAggregateStore>(services, s => HeardStore.Of(s, this));
        Decorate<IEventFeed>(services, f => HeldFeed.Of(f, this));
        // a host without the ASP.NET Core framework doesn't have the types People needs
        if (services.Any(d => d.ServiceType.FullName == "Tarol.Changes.AspNetCore.ChangeEndpointOptions")) _people.Wrap(services);
    }

    static void Decorate<T>(IServiceCollection services, Func<T, T> wrap) where T : class
    {
        for (var i = services.Count - 1; i >= 0; i--)
        {
            var d = services[i];
            if (d.ServiceType != typeof(T) || d.IsKeyedService) continue;
            services[i] = ServiceDescriptor.Singleton(p => wrap((T)(d.ImplementationInstance ?? d.ImplementationFactory?.Invoke(p) ?? ActivatorUtilities.CreateInstance(p, d.ImplementationType!))));
            return;
        }
    }

    // ---- while it runs ----

    public void Attach(IServiceProvider services)
    {
        _services = services;
        _ = Task.Run(() => Forever(Tell));
        // the lists and workers are resolved with the host's hosted services; what they need exists by then
        services.GetRequiredService<IHostApplicationLifetime>().ApplicationStarted.Register(() =>
        {
            _outbox = services.GetService<IOutbox>();
            _feed = services.GetService<IEventFeed>() is HeldFeed held ? held.Inner : null;
            IOutboxRowHandler[] handlers = [.. services.GetService<ReactionSet>() is { } set ? [set] : Array.Empty<IOutboxRowHandler>(), .. services.GetServices<IOutboxRowHandler>()];
            _rows = handlers.Length == 0 ? null : OutboxRows.Combine(handlers);
            if (_feed is null || _rows is null) Problem("This host has no event feed or no reaction worker: there is nothing the lens could hold.");
            foreach (var name in services.GetServices<IHostedService>().Select(h => h.GetType().Name).Where(n => n is "JobHost" or "MessagingHost").Distinct())
                Problem(name == "JobHost" ? "This host has jobs. The lens can't hold them yet: they run by themselves." : "This host receives messages. The lens can't hold them yet: they arrive by themselves.");
            // where the host put the model's commands and lists: a host may map them below a group, and the findings where it likes
            _out.Writer.TryWrite(_people.Wrapped ? new { t = "host", routes = Routes(services), findings = Routes(services, "TarolFindings").FirstOrDefault(), webhooks = Webhooks(services) }
                : new { t = "host", routes = Array.Empty<string>(), findings = (string?)null, webhooks = Array.Empty<string>() });
            Changed();
            _ = Task.Run(() => Forever(Listen));
        });
    }

    static string[] Routes(IServiceProvider services, string? name = null)
        => [.. (services.GetService<EndpointDataSource>()?.Endpoints ?? []).OfType<RouteEndpoint>()
            .Where(e => name is null ? e.Metadata.GetMetadata<TarolEndpointMetadata>() is not null : e.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName == name)
            .SelectMany(e => e.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods.Select(m => $"{m} /{e.RoutePattern.RawText?.TrimStart('/')}") ?? [])
            .Distinct().Order(StringComparer.Ordinal)];

    /// <summary>Tarol maps a webhook as <c>/webhooks/{sender}</c>, without saying in its metadata what it is.</summary>
    static string[] Webhooks(IServiceProvider services)
        => [.. (services.GetService<EndpointDataSource>()?.Endpoints ?? []).OfType<RouteEndpoint>().Select(e => "/" + e.RoutePattern.RawText?.TrimStart('/'))
            .Where(r => r.Split('/') is [.., "webhooks", _]).Select(r => "POST " + r).Distinct().Order(StringComparer.Ordinal)];

    async Task Forever(Func<Task> what)
    {
        while (true)
        {
            try { await what(); }
            catch (Exception e) when (e is HttpRequestException or IOException or OperationCanceledException) { /* no lens: the product goes on */ }
            catch (Exception e) { Problem(e.ToString()); }
            await Task.Delay(500);
        }
    }

    public void Problem(string what) => _out.Writer.TryWrite(new { t = "problem", what });
    void Changed() => _out.Writer.TryWrite(null);

    /// <summary>Wakes the lists when a change has committed.</summary>
    sealed class Wake : Tarol.Queries.IFeedSignal
    {
        static readonly TimeSpan Usual = TimeSpan.FromMilliseconds(100);
        TaskCompletionSource _next = new(TaskCreationOptions.RunContinuationsAsynchronously);
        void Once() => Interlocked.Exchange(ref _next, new(TaskCreationOptions.RunContinuationsAsynchronously)).TrySetResult();
        /// <summary>More than once: a list that is just between its look and its wait misses the first.</summary>
        public async void Now()
        {
            foreach (var ms in (int[])[0, 5, 20]) { await Task.Delay(ms); Once(); }
        }
        /// <summary>Never longer than a list waits without a signal: with one, Tarol looks only once a second by itself.</summary>
        public async ValueTask Wait(TimeSpan max, CancellationToken cancellationToken)
            => await Task.WhenAny(Volatile.Read(ref _next).Task, Task.Delay(max < Usual ? max : Usual, cancellationToken));
    }
    readonly Wake _wake = new();

    /// <summary>The newest commit of this host; the feed shows it now or in a moment (<see cref="HeardStore"/>).</summary>
    GlobalPosition _committed;
    /// <summary>
    /// A commit of the product, and the change that makes it: several may be under way, and the feed shows what they record in its own time.
    /// Two can want the same version of a stream. Only how each of them ends says whose the events are.
    /// </summary>
    public sealed class Commit
    {
        public required Guid Stream { get; init; }
        /// <summary>The version of its first event.</summary>
        public required long First { get; init; }
        public required string? Change { get; init; }
        /// <summary>Where its last event stands, once it is committed.</summary>
        public GlobalPosition? Last { get; set; }
    }
    readonly List<Commit> _commits = [];
    public Commit Commits(Guid stream, long after)
    {
        var commit = new Commit { Stream = stream, First = after + 1, Change = ChangeNow() }; lock (_gate) _commits.Add(commit);
        return commit;
    }
    /// <summary>It ended: <paramref name="position"/> is where it stands in the feed, or <see langword="null"/> when nothing of it was recorded.</summary>
    public void Committed(Commit commit, GlobalPosition? position)
    {
        lock (_gate)
            if (position is not { } p) { _commits.Remove(commit); return; }
            else { commit.Last = p; if (p > _committed) _committed = p; }
        _wake.Now();
    }
    /// <summary>What each change under way has loaded last: a change that lost a race has decided again, on what the winner left.</summary>
    readonly Dictionary<string, Dictionary<Guid, long>> _loaded = [];
    public void Loaded(Guid stream, long version)
    {
        if (ChangeNow() is not { } change) return;
        lock (_gate) { if (!_loaded.TryGetValue(change, out var all)) _loaded[change] = all = []; all[stream] = version; }
    }
    Dictionary<Guid, long>? LoadedBy(Activity a) { lock (_gate) return _loaded.Remove(a.SpanId.ToHexString(), out var all) ? all : null; }
    static string? ChangeNow()
    {
        var change = Activity.Current; while (change is not null && change.GetTagItem("tarol.change") is null) change = change.Parent;
        return change?.SpanId.ToHexString();
    }
    /// <summary>The change that recorded this event. One that may have is waited for: an event can be read a moment before its commit returns.</summary>
    async Task<string?> ChangeOf(PositionedEvent p)
    {
        for (var until = TimeProvider.System.GetUtcNow().AddSeconds(10); ; await Task.Delay(1))
            lock (_gate)
            {
                var may = _commits.FindAll(c => c.Stream == p.Event.StreamId && c.First <= p.Event.Event.Version);
                if (may.Find(c => c.Last >= p.Position) is { } it) return it.Change;
                if (may.TrueForAll(c => c.Last is not null) || TimeProvider.System.GetUtcNow() > until) return null;
            }
    }
    bool Behind { get { lock (_gate) return _seen < _committed; } }

    public void Heard(Activity a) => _out.Writer.TryWrite(new Finished(new
    {
        t = "span", source = a.Source.Name, name = a.DisplayName, trace = a.TraceId.ToHexString(), span = a.SpanId.ToHexString(),
        parent = a.ParentSpanId == default ? null : a.ParentSpanId.ToHexString(), links = a.Links.Select(l => l.Context.TraceId.ToHexString()).ToArray(),
        at = new DateTimeOffset(a.StartTimeUtc).ToUnixTimeMilliseconds(), ms = Math.Round(a.Duration.TotalMilliseconds, 2),
        // business time: a refused change records no event that would say it
        now = _clock.GetUtcNow(), status = a.Status.ToString(), why = a.StatusDescription, loaded = LoadedBy(a), tags = a.TagObjects.ToDictionary(t => t.Key, t => t.Value?.ToString()),
    }));

    /// <summary>The product calls somebody outside: which piece of its work does. The call carries the same trace.</summary>
    public void Calls(Activity call)
    {
        for (var a = call.Parent; ; a = a.Parent)
            if (a is null || a.GetTagItem("tarol.reaction") is not null)
            {
                _out.Writer.TryWrite(new { t = "calls", trace = call.TraceId.ToHexString(), reaction = a?.GetTagItem("tarol.reaction") as string, @event = a?.GetTagItem("messaging.message.id") as string });
                return;
            }
    }

    // ---- the outbox asks ----

    public bool MayRun(OutboxRow row)
    {
        lock (_gate) return _waiting.Any(w => w.Asked && !w.Running && w.Key == (row.Event.Event.EventId, row.Reaction));
    }

    public IReadOnlyList<OutboxRow> Started(IReadOnlyList<OutboxRow> rows)
    {
        if (rows.Count == 0) return rows;
        lock (_gate)
            foreach (var row in rows)
                if (_waiting.Find(w => w.Key == (row.Event.Event.EventId, row.Reaction)) is { } w) (w.Asked, w.Running, w.Since) = (false, true, TimeProvider.System.GetUtcNow());
        Changed();
        return rows;
    }

    /// <summary>A worker gave back a row that it didn't run after all (no room for one more slow one): it runs at the next chance.</summary>
    public bool GivenBack(OutboxRow row, bool kept)
    {
        if (!kept) return false;
        lock (_gate)
            if (_waiting.Find(w => w.Key == (row.Event.Event.EventId, row.Reaction)) is { Running: true } w) (w.Asked, w.Running) = (_holdsWork, false);
        Changed();
        return true;
    }

    /// <summary>A run ended: done (no <paramref name="reason"/>), to be tried again at <paramref name="retryAt"/>, or given up.</summary>
    public bool Ended(OutboxRow row, bool kept, string? reason, DateTimeOffset? retryAt)
    {
        if (!kept) return false;                                       // another worker has it
        lock (_gate)
        {
            var key = (row.Event.Event.EventId, row.Reaction);
            var w = _waiting.Find(w => w.Key == key);
            if (retryAt is null) { _ended.Add(key); if (w is not null) _waiting.Remove(w); }
            else if (w is not null) (w.Running, w.Attempts, w.LastError, w.RetryAt) = (false, row.Attempts, reason, retryAt);
        }
        Changed();
        return true;
    }

    // ---- telling the lens ----

    async Task Tell()
    {
        using var http = new HttpClient { BaseAddress = _lens };
        var early = new List<object>(); var since = DateTimeOffset.MinValue;
        await foreach (var first in _out.Reader.ReadAllAsync())
        {
            var batch = early; early = [];
            for (var m = first; ; ) { if (m is not null) batch.Add(m); if (!_out.Reader.TryRead(out m)) break; }
            // what a change recorded goes before its activity
            var asked = batch.OfType<Answer>().ToArray();
            batch.InsertRange(0, await Recorded(wait: asked.Length > 0));
            if (Behind)
                if (asked.Length == 0)
                {
                    // committed, but not readable yet (PostgreSQL, while another transaction is open): the activities wait for their events
                    if (since == DateTimeOffset.MinValue) since = TimeProvider.System.GetUtcNow();
                    if (TimeProvider.System.GetUtcNow() - since < TimeSpan.FromSeconds(10)) { early = batch.FindAll(m => m is Finished); batch.RemoveAll(m => m is Finished); }
                    SoonAgain();
                }
                else batch = [.. batch.Select(m => m is Answer { why: null } a ? a with { ok = false, why = "The feed hasn't shown the last commit for 10 seconds: some transaction in the database is still open." } : m)];
            else since = DateTimeOffset.MinValue;
            var state = await State(); var text = JsonSerializer.Serialize(state, Json);
            if (text != _told) { _told = text; batch.Add(state); }
            if (batch.Count == 0) continue;
            using var _ = await http.PostAsync("/probe", new StringContent(JsonSerializer.Serialize(batch.Select(m => m is Finished e ? e.Span : m), Json), Encoding.UTF8, "application/json"));
        }
    }

    async void SoonAgain() { await Task.Delay(20); Changed(); }

    /// <summary>An activity that has ended.</summary>
    sealed record Finished(object Span);

    /// <summary>What the lens asked for is done, or why not.</summary>
    sealed record Answer(string t, int id, bool ok, string? why);

    /// <summary>
    /// The events recorded since the last look, for the lens; what they set off is noted as waiting. With <paramref name="wait"/> all
    /// of them that this host has committed.
    /// </summary>
    async Task<List<object>> Recorded(bool wait)
    {
        var until = TimeProvider.System.GetUtcNow().AddSeconds(10);
        var list = new List<object>();
        if (_feed is null) { lock (_gate) _commits.Clear(); return list; }
        if (!_caughtUp) await History();
        for (var more = true; more;)
        {
            more = false;
            await foreach (var p in _feed.ReadAll(_seen, 500, CancellationToken.None))
            {
                more = true;
                lock (_gate) { _seen = p.Position; _events[p.Event.EventId] = p; foreach (var w in SetOff(p)) if (!_ended.Contains(w.Key)) _waiting.Add(w); }
                list.Add(Told(p, "event", change: await ChangeOf(p)));
                lock (_gate) _commits.RemoveAll(c => c.Last <= p.Position);
            }
            if (!more && wait && Behind && TimeProvider.System.GetUtcNow() < until) { more = true; await Task.Delay(3); }
        }
        return list;
    }

    /// <summary>
    /// A store with a past: what of it still waits? A timer that isn't due yet can't have run. What is due says the outbox itself
    /// (<see cref="Adopt"/>). The events aren't told: they happened before the lens was there.
    /// </summary>
    async Task History()
    {
        var last = DateTimeOffset.MinValue; var timers = new List<Work>();
        for (var more = true; more;)
        {
            more = false;
            await foreach (var p in _feed!.ReadAll(_seen, 500, CancellationToken.None))
            {
                (more, _seen) = (true, p.Position);
                if (p.Event.RecordedAt > last) last = p.Event.RecordedAt;
                timers.AddRange(SetOff(p).Where(w => w.Timer));
            }
        }
        // the clock was moved on when these were recorded: it goes on from there, never back
        if (last - _clock.GetUtcNow() is { Ticks: > 0 } ahead) _clock.Move(ahead);
        lock (_gate) foreach (var w in timers.Where(w => w.DueAt > _clock.GetUtcNow())) { _events[w.Event.Event.EventId] = w.Event; _waiting.Add(w); }
        _caughtUp = true;
    }

    IEnumerable<Work> SetOff(PositionedEvent p)
    {
        if (_rows is null) yield break;
        var e = p.Event.Event.Event;
        foreach (var reaction in _rows.ReactionsTo(e).ToArray())
            yield return new Work { Event = p, Reaction = reaction, Timer = _rows.IsScheduled(reaction), DueAt = _rows.DueAt(e, reaction) is { } at && at > p.Event.RecordedAt ? at : p.Event.RecordedAt };
    }

    /// <summary>Rows the outbox has and the tray doesn't: from before the lens was there, or redriven after they were given up.</summary>
    async Task Adopt()
    {
        if (_outbox is not HeldOutbox held || !HoldsWork) return;
        foreach (var row in await held.Look(CancellationToken.None))
            lock (_gate)
            {
                var key = (row.Event.Event.EventId, row.Reaction);
                // an event the feed hasn't shown yet brings its work itself, in a moment: listed twice, one of them would wait forever
                if (row.Event.Position > _seen || _waiting.Exists(w => w.Key == key)) continue;
                _ended.Remove(key); _events[key.EventId] = row.Event;
                _waiting.Add(new Work { Event = row.Event, Reaction = row.Reaction, Timer = _rows!.IsScheduled(row.Reaction), DueAt = row.DueAt ?? row.Event.Event.RecordedAt });
            }
    }

    (long Pending, DateTimeOffset At) _looked;

    static string? TenantOf(PositionedEvent p) => p.Event.Context.Tenant.Match<string?>(static t => t.ToString(), static () => null);

    /// <summary>Whether this work belongs to what is on the stage: the story of the test that plays, or the product's own.</summary>
    bool OnStage(Work w) => _story is null ? w.Tenant is null || !_stories.Contains(w.Tenant) : w.Tenant == _story;

    static object Told(PositionedEvent p, string t, string? how = null, Guid? origin = null, string? change = null)
    {
        var (r, e) = (p.Event, p.Event.Event.Event);
        return new
        {
            t, how, origin, change, id = r.EventId, tenant = TenantOf(p), position = $"{p.Position.Transaction}.{p.Position.Position}", stream = r.StreamId, streamType = p.StreamType, entity = r.Event.EntityId, version = r.Event.Version, type = e.GetType().FullName,
            at = t == "event" ? (object)r.RecordedAt : TimeProvider.System.GetUtcNow().ToUnixTimeMilliseconds(), data = JsonSerializer.SerializeToElement(e, e.GetType(), Json), who = r.Context.Actor.ToString(),
            correlation = r.Context.CorrelationId.ToString(), causation = r.Context.CausationId.Match<string?>(static c => c.ToString(), static () => null),
        };
    }

    async Task<object> State()
    {
        var pending = _outbox is null ? 0 : await _outbox.Pending(CancellationToken.None);
        bool more; lock (_gate) more = pending > _waiting.Count;
        // some rows can't be claimed yet (they wait behind another): the same number again is no reason to look again at once
        var real = TimeProvider.System.GetUtcNow();
        if (more && (pending != _looked.Pending || real - _looked.At > TimeSpan.FromSeconds(1))) { _looked = (pending, real); await Adopt(); }
        lock (_gate)
        {
            var now = _clock.GetUtcNow(); var lines = new HashSet<(string, Guid, string)>();
            return new
            {
                t = "state",
                // a running clock isn't told every moment: the page counts on from here
                clock = new { running = _clock.Running, now = _clock.Running ? (DateTimeOffset?)null : now, ahead = _clock.Running ? Math.Round((now - TimeProvider.System.GetUtcNow()).TotalSeconds) : 0 },
                work = _holdsWork ? "held" : "runs", lists = _listsEnd is null ? "run" : "held", behind = _listsEnd is { } end ? _events.Values.Count(e => e.Position > end) : 0,
                story = _story,
                waiting = _waiting.Where(OnStage).Select(w => new
                {
                    id = w.Event.Event.EventId, reaction = w.Reaction, type = w.Event.Event.Event.Event.GetType().FullName, stream = w.Event.Event.StreamId, who = w.Event.Event.Context.Actor.ToString(),
                    dueAt = w.DueAt, timer = w.Timer, attempts = w.Attempts, error = w.LastError, retryAt = w.RetryAt, asked = w.Asked, running = w.Running,
                    behind = !w.Timer && !lines.Add(w.Line),
                }).ToArray(),
                // rows the lens can't name: said, not hidden
                others = Math.Max(0, pending - _waiting.Count),
            };
        }
    }

    // ---- what the lens asks for ----

    async Task Listen()
    {
        using var http = new HttpClient { BaseAddress = _lens, Timeout = Timeout.InfiniteTimeSpan };
        using var lines = new StreamReader(await http.GetStreamAsync("/control"));
        _told = null; Changed();                                       // a lens that starts later, or again, hears how things are
        while (await lines.ReadLineAsync() is { } line)
        {
            if (!line.StartsWith("data: ", StringComparison.Ordinal)) continue;
            var ask = JsonDocument.Parse(line.AsMemory(6)).RootElement; var id = ask.GetProperty("id").GetInt32();
            string? why;
            try { why = await Do(ask); } catch (Exception e) { why = $"{e.GetType().Name}: {e.Message}"; }
            _out.Writer.TryWrite(new Answer("answer", id, why is null, why));
        }
    }

    /// <summary>Does what the lens asks; the answer is why not.</summary>
    async Task<string?> Do(JsonElement ask)
    {
        string Text(string name) => ask.GetProperty(name).GetString()!;
        switch (Text("what"))
        {
            // its answer follows everything recorded before it: see Tell
            case "sync": return null;
            case "key": _people.Key = Text("key"); return null;
            case "story": Begin(Guid.Parse(Text("tenant")).ToString(), DateTimeOffset.Parse(Text("at"), CultureInfo.InvariantCulture)); return null;
            case "at" when _story is null: return "Only a test's own story has its own time.";
            case "at": _clock.Set(DateTimeOffset.Parse(Text("at"), CultureInfo.InvariantCulture)); return null;
            case "end-story": End(); return null;
            case "time" when ask.GetProperty("ms").GetDouble() < 0: return "Time never goes back.";
            case "time": _clock.Move(TimeSpan.FromMilliseconds(ask.GetProperty("ms").GetDouble())); return null;
            case "clock": _clock.Run(ask.GetProperty("run").GetBoolean()); return null;
            case "work": lock (_gate) { _holdsWork = ask.GetProperty("hold").GetBoolean(); foreach (var w in _waiting) w.Asked = false; } return null;
            case "lists": { var end = ask.GetProperty("hold").GetBoolean() ? await Head() : (GlobalPosition?)null; lock (_gate) _listsEnd = end; return null; }
            case "update-lists": { var end = await Head(); lock (_gate) if (_listsEnd is not null) _listsEnd = end; return null; }
            case "lists-follow": return await ListsFollow();
            case "run": return Ask((Guid.Parse(Text("event")), Text("reaction")));
            case "run-all": return await RunAll(ask.TryGetProperty("patient", out var patient) && patient.GetBoolean());
            case "again": case "as-if": return await Fire(Text("what"), Guid.Parse(Text("event")), ask.TryGetProperty("data", out var data) ? data : null);
            default: return $"The lens asked for {Text("what")}, which this probe doesn't know.";
        }
    }

    /// <summary>
    /// A test plays in a tenant of its own, at its own time: nothing has happened there, so it may begin earlier than the product's
    /// clock says. The product's own work and time wait until it is over.
    /// </summary>
    void Begin(string tenant, DateTimeOffset at)
    {
        lock (_gate)
        {
            if (_events.Values.Any(e => TenantOf(e) == tenant)) throw new InvalidOperationException("A story begins in a tenant where nothing has happened yet.");
            if (_story is null) _own = (_clock.GetUtcNow(), _clock.Running);
            _story = tenant; _stories.Add(tenant); _holdsWork = true;
            foreach (var w in _waiting) w.Asked = false;
        }
        _clock.Set(at);
    }

    void End()
    {
        lock (_gate) { if (_story is null) return; _story = null; }
        _clock.Set(_own.At); if (_own.Running) _clock.Run(true);
    }

    /// <summary>Waits until every list knows everything that is recorded: a rule may count a list's rows, and a list follows a moment later.</summary>
    async Task<string?> ListsFollow()
    {
        if (ListsEnd is not null) return "The lists stand still.";
        // every list follows the same feed, so the last commit is far enough even while the feed doesn't show it yet
        var head = await Head(); lock (_gate) if (_committed > head) head = _committed;
        using var late = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        foreach (var list in _services!.GetServices<Tarol.Queries.ProjectionHost>())
            try { await list.WaitFor(head, TimeSpan.FromSeconds(10), late.Token); }
            catch (OperationCanceledException) { return $"{list.Name} had not caught up after 10 seconds."; }
        return null;
    }

    async Task<GlobalPosition> Head()
    {
        var end = _seen;
        await foreach (var p in _feed!.ReadAll(end, int.MaxValue, CancellationToken.None)) end = p.Position;
        return end;
    }

    string? Ask((Guid Event, string Reaction) key)
    {
        lock (_gate)
        {
            if (_waiting.Find(w => w.Key == key) is not { } work) return $"{key.Reaction} doesn't wait (any more).";
            if (work.Running) return $"{key.Reaction} runs already.";
            if (work.DueAt > _clock.GetUtcNow()) return $"{key.Reaction} is due at {work.DueAt:u}; move the clock there first.";
            if (!work.Timer && _waiting.TakeWhile(w => w != work).Any(w => !w.Timer && w.Line == work.Line)) return $"{key.Reaction} waits for an earlier event of the same stream.";
            work.Asked = true;
        }
        Changed();
        return null;
    }

    /// <summary>
    /// Runs what is due, and what that makes due, until nothing is; what failed waits for its next click. Work that calls somebody
    /// outside may run as long as they take to answer: unless <paramref name="patient"/>, neither that is waited for, nor more of the
    /// same (the host runs a few of them at once). Everything else goes on.
    /// </summary>
    async Task<string?> RunAll(bool patient)
    {
        var until = TimeProvider.System.GetUtcNow().AddSeconds(20); var tried = new HashSet<(Guid, string)>();
        while (TimeProvider.System.GetUtcNow() < until)
        {
            bool busy;
            var aSecondAgo = TimeProvider.System.GetUtcNow().AddSeconds(-1);
            lock (_gate)
            {
                foreach (var w in _waiting.Where(w => OnStage(w) && !w.Asked && !w.Running && w.DueAt <= _clock.GetUtcNow()).ToArray())
                    if (!tried.Contains(w.Key) && Ask(w.Key) is null) tried.Add(w.Key);
                var slow = patient ? [] : _waiting.Where(w => w.Running && w.Since < aSecondAgo).Select(w => w.Reaction).ToHashSet();
                busy = _waiting.Any(w => w.Running ? patient || w.Since >= aSecondAgo : w.Asked && w.RetryAt is null && !slow.Contains(w.Reaction));
            }
            if (!busy && !Behind && (await Unread()) == 0) return null;
            if (Behind) Changed();
            await Task.Delay(15);
        }
        return "Work was still coming after 20 seconds.";
    }

    // events a run just committed, whose reactions the lens hasn't listed yet
    async Task<int> Unread() { var n = 0; await foreach (var _ in _feed!.ReadAll(_seen, 10, CancellationToken.None)) n++; if (n > 0) Changed(); return n; }

    /// <summary>
    /// Gives an event to its reactions: <c>again</c>, the event as it was recorded (a second delivery), or <c>as-if</c>, a copy with
    /// an id of its own and other values, which is not recorded. What the reactions do is recorded.
    /// </summary>
    async Task<string?> Fire(string how, Guid id, JsonElement? data)
    {
        PositionedEvent? p; lock (_gate) _events.TryGetValue(id, out p);
        if (p is null) return "The lens has not seen this event.";
        if (_rows is null) return "This product has no reactions: nothing would hear of it.";
        if (how == "as-if")
        {
            var type = p.Event.Event.Event.GetType();
            var domainEvent = data is { } d ? (Tarol.Primitives.DomainEvent)d.Deserialize(type, Json)! : p.Event.Event.Event;
            p = p with { Event = p.Event with { EventId = Guid.CreateVersion7(), RecordedAt = _clock.GetUtcNow(), Event = p.Event.Event with { Event = domainEvent } } };
        }
        _out.Writer.TryWrite(Told(p, "fire", how, id));
        var names = _rows.ReactionsTo(p.Event.Event.Event).ToArray(); var pipeline = _services!.GetRequiredService<ChangePipeline>();
        foreach (var reaction in names)
        {
            string outcome; string? why = null;
            try
            {
                var result = await _rows.RunPositioned(pipeline, reaction, p, CancellationToken.None);
                outcome = result.Match(o => o.Replayed ? "replayed" : o.Skipped || o.Events == 0 ? "nothing" : "committed", v => { why = v.ToString(); return "refused"; });
            }
            catch (Exception e) { (outcome, why) = ("failed", $"{e.GetType().Name}: {e.Message}"); }
            _out.Writer.TryWrite(new { t = "fired", how, id = p.Event.EventId, reaction, outcome, why, at = TimeProvider.System.GetUtcNow().ToUnixTimeMilliseconds() });
        }
        if (names.Length == 0) _out.Writer.TryWrite(new { t = "fired", how, id = p.Event.EventId, reaction = (string?)null, outcome = "nobody", why = (string?)null, at = TimeProvider.System.GetUtcNow().ToUnixTimeMilliseconds() });
        return null;
    }
}
