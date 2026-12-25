namespace Tarol.Lens;

/// <summary>The host's business clock while the lens is attached: it stands still, is moved on, or runs. Within a story it never
/// goes back; only a new story, in a tenant where nothing has happened yet, may begin at another time (<see cref="Set"/>).</summary>
sealed class LensClock(bool running) : TimeProvider
{
    readonly Lock _gate = new();
    DateTimeOffset _at = System.GetUtcNow(), _since = System.GetUtcNow();
    bool _running = running;

    public bool Running { get { lock (_gate) return _running; } }

    public override DateTimeOffset GetUtcNow()
    {
        lock (_gate) return Now();
    }

    public void Move(TimeSpan by)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(by, TimeSpan.Zero);
        lock (_gate) (_at, _since) = (Now() + by, System.GetUtcNow());
    }

    public void Run(bool run)
    {
        lock (_gate) (_at, _since, _running) = (Now(), System.GetUtcNow(), run);
    }

    /// <summary>Stands still at this moment, earlier or later: for a test's own story, and back from it.</summary>
    public void Set(DateTimeOffset at)
    {
        lock (_gate) (_at, _since, _running) = (at, System.GetUtcNow(), false);
    }

    DateTimeOffset Now() => _running ? _at + (System.GetUtcNow() - _since) : _at;
}
