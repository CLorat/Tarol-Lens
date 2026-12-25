using System.Diagnostics;
using System.Runtime.CompilerServices;

/// <summary>
/// Attaches Tarol Lens (<c>TAROL_LENS_URL</c>) to a Tarol host that knows nothing of it (<c>DOTNET_STARTUP_HOOKS</c>, or the package's <c>build/Tarol.Lens.targets</c>). Without
/// <c>TAROL_LENS_URL</c> nothing happens. The variables also reach processes that are no Tarol host (the <c>dotnet</c> command, an Aspire
/// AppHost), so nothing here loads a type such a process may not have: see <see cref="Tarol.Lens.Attachment"/>.
/// </summary>
internal static class StartupHook
{
    public static void Initialize()
    {
        if (Environment.GetEnvironmentVariable("TAROL_LENS_URL") is not { Length: > 0 } url) return;
        // once: a host that references the package and is started by the lens has the hook twice
        if (AppContext.GetData("Tarol.Lens") is not null) return;
        AppContext.SetData("Tarol.Lens", url);
        // the host says when it is being built and when it is: the way EF Core's tools find an application's services
        DiagnosticListener.AllListeners.Subscribe(new On<DiagnosticListener>(l =>
        {
            if (l.Name == "Microsoft.Extensions.Hosting") l.Subscribe(new On<KeyValuePair<string, object?>>(e => Hosting(url, e.Key, e.Value)));
        }));
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Hosting(string url, string what, object? value) => Tarol.Lens.Attachment.Hosting(url, what, value);

    sealed class On<T>(Action<T> next) : IObserver<T>
    {
        public void OnCompleted() { }
        public void OnError(Exception error) { }
        public void OnNext(T value) => next(value);
    }
}
