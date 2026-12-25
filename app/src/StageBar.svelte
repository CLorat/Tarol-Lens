<!-- The host's clock and what is held of it. The last word on both is the host's: the bar shows what it says, not what was clicked. -->
<script lang="ts">
    import { onDestroy } from 'svelte';
    import { gap, type Stage } from './live';
    let { stage, ask, readonly }: { stage: Stage; ask: (m: Record<string, unknown>) => void; readonly: boolean } = $props();
    let real = $state(Date.now()); const beat = setInterval(() => { real = Date.now(); }, 1000); onDestroy(() => { clearInterval(beat); });
    const now = $derived(stage.clock.now ? Date.parse(stage.clock.now) : real + stage.clock.ahead * 1000);
    const text = $derived(new Date(now).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));
    const next = $derived(stage.waiting.filter(w => Date.parse(w.dueAt) > now).sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0]);
    const on = (ms: number) => { ask({ what: 'time', ms }); };
</script>
<header class="bar">
    <div class="clock" class:runs={stage.clock.running}><b>{text}</b><small>{stage.clock.running ? 'time runs' : 'time stands still'}</small></div>
    {#if !readonly}
        <button onclick={() => { ask({ what: 'clock', run: !stage.clock.running }); }}>{stage.clock.running ? 'Stop time' : 'Let it run'}</button>
        <button onclick={() => { on(36e5); }}>+1 h</button><button onclick={() => { on(864e5); }}>+1 day</button>
        {#if next}<button onclick={() => { on(Date.parse(next.dueAt) - now); }} title={next.reaction}>To the next timer, {gap(Date.parse(next.dueAt) - now)}</button>{/if}
    {/if}
    <label class="held">Workers<select disabled={readonly} value={stage.work} onchange={e => { ask({ what: 'work', hold: e.currentTarget.value === 'held' }); }}><option value="held">wait for a click</option><option value="runs">run by themselves</option></select></label>
    <label>Lists<select disabled={readonly} value={stage.lists} onchange={e => { ask({ what: 'lists', hold: e.currentTarget.value === 'held' }); }}><option value="run">follow at once</option><option value="held">stand still</option></select></label>
    {#if stage.lists === 'held' && stage.behind && !readonly}<button onclick={() => { ask({ what: 'update-lists' }); }}>Update lists, {stage.behind} event{stage.behind === 1 ? '' : 's'} behind</button>{/if}
</header>
