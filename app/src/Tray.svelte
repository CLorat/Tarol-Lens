<!-- What waits in the host's outbox: reactions and timers, each with the event that caused it, let go one by one. -->
<script lang="ts">
    import Out from './Out.svelte';
    import { actor, gap, nameOf, workName, type Stage, type Waiting } from './live';
    let { stage, ask, readonly, undock }: { stage: Stage; ask: (m: Record<string, unknown>) => void; readonly: boolean; undock?: (() => void) | undefined } = $props();
    const now = $derived(stage.clock.now ? Date.parse(stage.clock.now) : Date.now() + stage.clock.ahead * 1000);
    const due = (w: Waiting) => Date.parse(w.dueAt) <= now, ready = $derived(stage.waiting.filter(w => due(w) && !w.behind));
    /** Of a reaction that takes long the host runs only a few at once; everything else goes on beside it. */ const full = (w: Waiting) => stage.waiting.some(o => o.running && o.reaction === w.reaction);
    const state = (w: Waiting) => w.running ? 'runs now' : w.asked && full(w) ? 'starts as soon as there is room beside the running ones' : w.asked ? w.retryAt ? 'runs again as soon as its pause is over' : 'starts' : !due(w) ? `timer, due in ${gap(Date.parse(w.dueAt) - now)}` : w.behind ? 'waits for an earlier event of the same stream' : w.timer ? 'timer, due' : 'due';
</script>
<aside class="tray" aria-label="Waiting work">
    <header><b>Waiting</b><span>{stage.waiting.length}</span>{#if undock}<Out of="Waiting work" onclick={undock} />{/if}{#if ready.length && !readonly}<button class="all" onclick={() => { ask({ what: 'run-all' }); }}>Run all that is due</button>{/if}</header>
    {#if stage.work === 'runs'}<p>Workers run by themselves: only what isn’t due yet waits here.</p>{:else if !stage.waiting.length}<p>Nothing waits. When something happens, what follows from it waits here for your click.</p>{/if}
    <ul>{#each stage.waiting as w (w.id + w.reaction)}<li class:due={due(w) && !w.behind}>
        <b>{workName(w.reaction)}</b><small>because of {nameOf(w.type)}, by {actor(w.who)}</small><em>{state(w)}</em>
        {#if w.error}<p class="why">Attempt {w.attempts} failed: {w.error}</p>{/if}
        {#if !readonly && stage.work === 'held'}<button disabled={!due(w) || w.behind || w.asked || w.running} aria-label="Run {workName(w.reaction)}" onclick={() => { ask({ what: 'run', event: w.id, reaction: w.reaction }); }}>Run</button>{/if}
    </li>{/each}</ul>
    {#if stage.others}<p>And {stage.others} more from before the lens was there: it doesn’t know their events, so they stay where they are.</p>{/if}
</aside>
