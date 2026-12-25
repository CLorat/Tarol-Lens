using System.Diagnostics;
using Microsoft.Extensions.Hosting;
using Tarol.Lens;

/// <summary>
/// Attaches Tarol Lens (LENS_URL) to a Tarol host that knows nothing of it. While the host is being built, its clock, its outbox
/// and its feed are wrapped, so the lens can hold them; once it runs, the lens hears the framework's activities and the recorded
/// events. Without LENS_URL nothing happens.
/// </summary>
internal static class StartupHook
{
    public static void Initialize()
    {
        if (Environment.GetEnvironmentVariable("LENS_URL") is not { Length: > 0 } url) return;
        var stage = new Stage(new Uri(url), Environment.GetEnvironmentVariable("LENS_HOLD") ?? "time,work");
        // the host says when it is being built and when it is: the way EF Core's tools find an application's services
        DiagnosticListener.AllListeners.Subscribe(new On<DiagnosticListener>(l =>
        {
            if (l.Name != "Microsoft.Extensions.Hosting") return;
            l.Subscribe(new On<KeyValuePair<string, object?>>(e =>
            {
                if (e is { Key: "HostBuilding", Value: IHostBuilder builder }) builder.ConfigureServices((_, services) => stage.Wrap(services));
                if (e is { Key: "HostBuilt", Value: IHost host }) stage.Attach(host.Services);
            }));
        }));
        ActivitySource.AddActivityListener(new ActivityListener
        {
            ShouldListenTo = s => s.Name.StartsWith("Tarol.", StringComparison.Ordinal) || s.Name == "Microsoft.AspNetCore",
            Sample = (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllDataAndRecorded,
            ActivityStopped = a => { if (a.Source.Name.StartsWith("Tarol.", StringComparison.Ordinal)) stage.Heard(a); },
        });
    }

    sealed class On<T>(Action<T> next) : IObserver<T>
    {
        public void OnCompleted() { }
        public void OnError(Exception error) { }
        public void OnNext(T value) => next(value);
    }
}
