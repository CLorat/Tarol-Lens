using System.Diagnostics;
using System.Runtime.CompilerServices;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace Tarol.Lens;

/// <summary>
/// Decides whether a host gets a <see cref="Stage"/>: a Tarol host (it has an outbox) in the Development environment, and a lens on
/// this machine. While the host is built, its clock, outbox, feed and sign-in are wrapped; once it runs, the lens hears it.
/// </summary>
static class Attachment
{
    public static void Hosting(string url, string what, object? value)
    {
        if (what == "HostBuilding" && value is IHostBuilder builder)
            builder.ConfigureServices((context, services) =>
            {
                if (services.All(d => d.ServiceType.FullName != "Tarol.Persistence.IOutbox")) return;
                if (Refusal(url, context.HostingEnvironment.EnvironmentName) is { } why) { Console.Error.WriteLine($"Tarol Lens is not attached: {why}"); return; }
                Wrap(new Uri(url), services);
            });
        if (what == "HostBuilt" && value is IHost host) Run(host);
    }

    /// <summary>The lens can sign anybody in and stop the clock: never in production, never over a network.</summary>
    static string? Refusal(string url, string environment)
        => environment != Environments.Development ? $"this host runs as {environment}, and the lens is for Development only."
         : !Uri.TryCreate(url, UriKind.Absolute, out var lens) || !lens.IsLoopback ? $"TAROL_LENS_URL is '{url}', and the lens has to run on this machine (http://127.0.0.1:4800)."
         : null;

    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Wrap(Uri lens, IServiceCollection services)
    {
        var stage = new Stage(lens, Environment.GetEnvironmentVariable("LENS_HOLD") ?? "time,work");
        stage.Wrap(services);
        services.AddSingleton(stage);
        ActivitySource.AddActivityListener(new ActivityListener
        {
            ShouldListenTo = s => s.Name.StartsWith("Tarol.", StringComparison.Ordinal) || s.Name is "Microsoft.AspNetCore" or Calls,
            // of the calls going out only those the product's work makes: the probe's own lines to the lens belong to nothing
            Sample = (ref ActivityCreationOptions<ActivityContext> o) => o.Source.Name == Calls && o.Parent == default ? ActivitySamplingResult.None : ActivitySamplingResult.AllDataAndRecorded,
            ActivityStarted = a => { if (a.Source.Name == Calls && a.Parent is not null) stage.Calls(a); },
            ActivityStopped = a => { if (a.Source.Name.StartsWith("Tarol.", StringComparison.Ordinal)) stage.Heard(a); },
        });
    }

    /// <summary>.NET's own source of outgoing HTTP calls.</summary>
    const string Calls = "System.Net.Http";

    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Run(IHost host)
    {
        if (host.Services.GetService<Stage>() is { } stage) stage.Attach(host.Services);
    }
}
