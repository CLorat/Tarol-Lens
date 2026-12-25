namespace Tarol.Lens;

/// <summary>The host's business clock while the lens is attached: it stands still, is moved on, or runs. It never goes back.</summary>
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

    DateTimeOffset Now() => _running ? _at + (System.GetUtcNow() - _since) : _at;
}
