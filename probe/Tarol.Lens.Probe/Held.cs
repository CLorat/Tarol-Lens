using System.Runtime.CompilerServices;
using Tarol.Options;
using Tarol.Persistence;

namespace Tarol.Lens;

/// <summary>
/// The host's outbox, which hands out only the rows the lens lets go. The product's own worker still runs them: its lease, retries,
/// backoff and giving up are the real ones.
/// </summary>
class HeldOutbox(IOutbox inner, Stage stage) : IOutbox
{
    readonly SemaphoreSlim _one = new(1);

    /// <summary>Tarol asks what else its store's outbox can do (audited dead letters), so the held one has to be able to do the same.</summary>
    public static HeldOutbox Of(IOutbox inner, Stage stage) => inner is IDeadLetterSource letters ? new WithLetters(inner, letters, stage) : new HeldOutbox(inner, stage);

    sealed class WithLetters(IOutbox inner, IDeadLetterSource letters, Stage stage) : HeldOutbox(inner, stage), IDeadLetterSource
    {
        public string Kind => letters.Kind;
        public Task<DeadLetterPage> List(DeadLetterQuery query, CancellationToken cancellationToken) => letters.List(query, cancellationToken);
        public Task<bool> Redrive(long id, string actor, CancellationToken cancellationToken) => letters.Redrive(id, actor, cancellationToken);
        public Task<bool> Discard(long id, string actor, CancellationToken cancellationToken) => letters.Discard(id, actor, cancellationToken);
    }

    /// <summary>What is due right now, all of it handed back: rows of before the lens was there, or redriven ones.</summary>
    public async Task<IReadOnlyList<OutboxRow>> Look(CancellationToken cancellationToken)
    {
        await _one.WaitAsync(cancellationToken);
        try
        {
            var rows = await inner.Claim(1000, TimeSpan.FromMinutes(1), cancellationToken);
            foreach (var row in rows) await inner.Release(row, CancellationToken.None);
            return rows;
        }
        finally { _one.Release(); }
    }

    public async Task<IReadOnlyList<OutboxRow>> Claim(int max, TimeSpan lease, CancellationToken cancellationToken)
    {
        if (!stage.HoldsWork) return stage.Started(await inner.Claim(max, lease, cancellationToken));
        if (!stage.HasAsked) return [];
        await _one.WaitAsync(cancellationToken);                       // one look at a time: the others would find the rows gone
        try
        {
            var mine = new List<OutboxRow>();
            foreach (var row in await inner.Claim(1000, lease, cancellationToken))
                if (mine.Count < max && stage.MayRun(row)) mine.Add(row);
                else await inner.Release(row, CancellationToken.None);  // not counted as an attempt
            return stage.Started(mine);
        }
        finally { _one.Release(); }
    }

    public async Task<bool> Complete(OutboxRow row, CancellationToken cancellationToken) => stage.Ended(row, await inner.Complete(row, cancellationToken), null, null);
    public async Task<bool> Retry(OutboxRow row, DateTimeOffset retryAt, string reason, CancellationToken cancellationToken) => stage.Ended(row, await inner.Retry(row, retryAt, reason, cancellationToken), reason, retryAt);
    public async Task<bool> Bury(OutboxRow row, string reason, CancellationToken cancellationToken) => stage.Ended(row, await inner.Bury(row, reason, cancellationToken), reason, null);
    public Task<bool> Release(OutboxRow row, CancellationToken cancellationToken) => inner.Release(row, cancellationToken);
    public Task<bool> Extend(OutboxRow row, TimeSpan lease, CancellationToken cancellationToken) => inner.Extend(row, lease, cancellationToken);
    public Task<IReadOnlyList<DeadLetter>> DeadLetters(int max, CancellationToken cancellationToken) => inner.DeadLetters(max, cancellationToken);
    public Task<IReadOnlyList<DeadLetter>> DeadLetters(DeadLetterQuery query, CancellationToken cancellationToken) => inner.DeadLetters(query, cancellationToken);
    public Task<bool> Redrive(long id, CancellationToken cancellationToken) => inner.Redrive(id, cancellationToken);
    public Task<bool> Discard(long id, CancellationToken cancellationToken) => inner.Discard(id, cancellationToken);
    public Task<Option<DateTimeOffset>> OldestDue(CancellationToken cancellationToken) => inner.OldestDue(cancellationToken);
    public Task<long> Pending(CancellationToken cancellationToken) => inner.Pending(cancellationToken);
    public Task<long> Due(CancellationToken cancellationToken) => inner.Due(cancellationToken);
    public Task WaitForRows(TimeSpan timeout, CancellationToken cancellationToken) => inner.WaitForRows(stage.HoldsWork ? TimeSpan.FromMilliseconds(Math.Min(50, timeout.TotalMilliseconds)) : timeout, cancellationToken);
}

/// <summary>The host's feed as its lists read it: while the lens holds them, it ends where they were last updated.</summary>
class HeldFeed(IEventFeed inner, Stage stage) : IEventFeed
{
    /// <summary>Tarol's lists isolate a stream they can't read only when their feed is such a store: the held one stays one.</summary>
    public static HeldFeed Of(IEventFeed inner, Stage stage) => inner is IDataProtectionStore store ? new OfStore(inner, store, stage) : new HeldFeed(inner, stage);

    sealed class OfStore(IEventFeed inner, IDataProtectionStore store, Stage stage) : HeldFeed(inner, stage), IDataProtectionStore
    {
        public Task<IReadOnlyList<PositionedEvent>> ReadStream(StreamRef stream, CancellationToken cancellationToken) => store.ReadStream(stream, cancellationToken);
        public Task<IReadOnlyList<StreamRef>> Streams(Guid tenant, string streamType, CancellationToken cancellationToken) => store.Streams(tenant, streamType, cancellationToken);
        public Task<IReadOnlyList<StreamRef>> StreamsOf(Guid tenant, Guid subject, CancellationToken cancellationToken) => store.StreamsOf(tenant, subject, cancellationToken);
        public Task<IReadOnlyList<PositionedEvent>> EventsOf(Guid tenant, Guid subject, CancellationToken cancellationToken) => store.EventsOf(tenant, subject, cancellationToken);
        public Task<byte[]?> StateOf(StreamRef stream, Guid subject, CancellationToken cancellationToken) => store.StateOf(stream, subject, cancellationToken);
        public Task<int> DeletePersonalLookups(Guid tenant, IReadOnlyCollection<StreamRef> streams, CancellationToken cancellationToken) => store.DeletePersonalLookups(tenant, streams, cancellationToken);
        public Task<IReadOnlyList<StreamRef>> DeleteStreams(string streamType, DateTimeOffset olderThan, int batch, CancellationToken cancellationToken) => store.DeleteStreams(streamType, olderThan, batch, cancellationToken);
        public Task<IReadOnlyList<StreamRef>> UnfinishedDeletions(int batch, CancellationToken cancellationToken) => store.UnfinishedDeletions(batch, cancellationToken);
        public Task FinishDeletions(IReadOnlyCollection<StreamRef> streams, CancellationToken cancellationToken) => store.FinishDeletions(streams, cancellationToken);
        public Task Audit(string actor, string action, string target, string? detail, CancellationToken cancellationToken) => store.Audit(actor, action, target, detail, cancellationToken);
        public Task<int> PurgeAudit(DateTimeOffset olderThan, int batch, CancellationToken cancellationToken) => store.PurgeAudit(olderThan, batch, cancellationToken);
    }

    public IEventFeed Inner => inner;

    public IAsyncEnumerable<PositionedEvent> ReadAll(GlobalPosition after, int limit, CancellationToken cancellationToken) => UpTo(inner.ReadAll(after, limit, cancellationToken), cancellationToken);

    public IAsyncEnumerable<PositionedEvent> ReadAll(GlobalPosition after, int limit, ICollection<UnreadableEvent> unreadable, CancellationToken cancellationToken)
        => UpTo(inner.ReadAll(after, limit, unreadable, cancellationToken), cancellationToken);

    async IAsyncEnumerable<PositionedEvent> UpTo(IAsyncEnumerable<PositionedEvent> events, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var end = stage.ListsEnd;
        await foreach (var e in events.WithCancellation(cancellationToken))
        {
            if (end is { } p && e.Position > p) yield break;
            yield return e;
        }
    }
}
