using System.Runtime.CompilerServices;
using Tarol.Kernel;
using Tarol.Options;
using Tarol.Persistence;
using Tarol.Primitives;
using Tarol.Results;
using Tarol.StronglyTypedId;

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
            await HandBack(rows);
            return rows;
        }
        finally { _one.Release(); }
    }

    /// <summary>Not counted as an attempt. A few at a time: a database that has seen many tests has many rows that wait.</summary>
    Task HandBack(IReadOnlyList<OutboxRow> rows) => Parallel.ForEachAsync(rows, new ParallelOptions { MaxDegreeOfParallelism = 8 }, async (row, _) => await inner.Release(row, CancellationToken.None));

    public Task<IReadOnlyList<OutboxRow>> Claim(int max, TimeSpan lease, CancellationToken cancellationToken) => Claim(new OutboxClaim(max, lease), cancellationToken);

    /// <summary>A worker leaves out what is slow, and asks for more of it by name.</summary>
    public async Task<IReadOnlyList<OutboxRow>> Claim(OutboxClaim claim, CancellationToken cancellationToken)
    {
        if (!stage.HoldsWork) return stage.Started(await inner.Claim(claim, cancellationToken));
        if (!stage.HasAsked) return [];
        await _one.WaitAsync(cancellationToken);                       // one look at a time: the others would find the rows gone
        try
        {
            var (mine, others) = (new List<OutboxRow>(), new List<OutboxRow>());
            foreach (var row in await inner.Claim(claim with { Max = 1000 }, cancellationToken)) (mine.Count < claim.Max && stage.MayRun(row) ? mine : others).Add(row);
            await HandBack(others);
            return stage.Started(mine);
        }
        finally { _one.Release(); }
    }

    public async Task<bool> Complete(OutboxRow row, CancellationToken cancellationToken) => stage.Ended(row, await inner.Complete(row, cancellationToken), null, null);
    public async Task<bool> Retry(OutboxRow row, DateTimeOffset retryAt, string reason, CancellationToken cancellationToken) => stage.Ended(row, await inner.Retry(row, retryAt, reason, cancellationToken), reason, retryAt);
    public async Task<bool> Bury(OutboxRow row, string reason, CancellationToken cancellationToken) => stage.Ended(row, await inner.Bury(row, reason, cancellationToken), reason, null);
    public async Task<bool> Release(OutboxRow row, CancellationToken cancellationToken) => stage.GivenBack(row, await inner.Release(row, cancellationToken));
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

/// <summary>
/// The host's store, which tells the lens which change makes a commit, on what state it was decided, and where it stands in the feed. PostgreSQL shows a commit there only when no older
/// transaction is open any more, so "it is committed" doesn't mean "it can be read": who wants to see it has to wait for its position.
/// </summary>
class HeardStore(IAggregateStore inner, Stage stage) : IAggregateStore
{
    /// <summary>Tarol asks its store for past versions (messages) and for the ids of a type (jobs): the heard one can do what the store can.</summary>
    public static IAggregateStore Of(IAggregateStore inner, Stage stage)
    {
        switch (inner is IAggregateHistory, inner is IStreamIds)
        {
            case (true, true): return new Full(inner, (IAggregateHistory)inner, (IStreamIds)inner, stage);
            case (false, false): return new HeardStore(inner, stage);
            default: stage.Problem($"{inner.GetType().Name} is a store of its own kind: the lens may show what it commits a moment late."); return inner;
        }
    }

    sealed class Full(IAggregateStore inner, IAggregateHistory history, IStreamIds ids, Stage stage) : HeardStore(inner, stage), IAggregateHistory, IStreamIds
    {
        public ValueTask<Option<T>> LoadAt<T>(Id<T> id, long version, OperationContext context, CancellationToken cancellationToken) where T : AggregateRoot<T>, IAggregateRoot<T> => history.LoadAt(id, version, context, cancellationToken);
        public ValueTask<IReadOnlyList<Guid>> StreamIds(string streamType, CancellationToken cancellationToken) => ids.StreamIds(streamType, cancellationToken);
    }

    public async ValueTask<Result<GlobalPosition>> Append<T>(T aggregate, long expectedVersion, OperationContext context, Option<IdempotencyKey> key, CancellationToken cancellationToken) where T : AggregateRoot<T>, IAggregateRoot<T>
    {
        // begun before the commit: its events may be read, and told, before this goes on
        var commit = stage.Commits(aggregate.Id.Value, expectedVersion); GlobalPosition? end = null;
        try
        {
            var result = await inner.Append(aggregate, expectedVersion, context, key, cancellationToken);
            if (result.TryGetValue(out GlobalPosition position)) end = position;
            return result;
        }
        finally { stage.Committed(commit, end); }
    }

    public async ValueTask<Option<T>> Load<T>(Id<T> id, OperationContext context, CancellationToken cancellationToken) where T : AggregateRoot<T>, IAggregateRoot<T>
    {
        var found = await inner.Load(id, context, cancellationToken);
        if (found.TryGetValue(out T? aggregate)) stage.Loaded(id.Value, aggregate.Version);
        return found;
    }

    public ValueTask<Option<Id<T>>> Find<T>(string lookup, string key, OperationContext context, CancellationToken cancellationToken) where T : AggregateRoot<T>, IAggregateRoot<T> => inner.Find<T>(lookup, key, context, cancellationToken);
    public ValueTask<Option<StoredOutcome>> Seen(IdempotencyKey key, CancellationToken cancellationToken) => inner.Seen(key, cancellationToken);
}
