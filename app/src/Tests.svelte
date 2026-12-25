<!-- The model's tests, played on the running product: pick one and watch it, or play them all. -->
<script lang="ts">
    import { spaced, type Graph } from './model';
    export interface Told { outcome: 'passed' | 'failed' | 'unplayable'; why?: string }
    let { g, results, done, play, all, close }: { g: Graph; results: Record<string, Told>; done: [number, number] | null; play: (context: string, test: string) => void; all: () => void; close: () => void } = $props();
    const mark = { passed: '✓', failed: '✗', unplayable: '–' }, words = { passed: 'passed', failed: 'failed', unplayable: 'not playable' };
    let q = $state(''), only = $state('');
    const count = (o: string) => Object.values(results).filter(r => r.outcome === o).length;
    const fits = (c: string, t: { name: string; docs: string[] }) => (!only || results[`${c}.${t.name}`]?.outcome === only) && (!q.trim() || `${t.name} ${spaced(t.name)} ${t.docs.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()));
</script>
<div class="testlist">
    <header><b>Tests of the model</b><button class="main" disabled={done !== null} onclick={all}>{done ? `${done[0]} of ${done[1]} played` : 'Play all'}</button><button onclick={close} aria-label="Close the tests">✕</button></header>
    <p>A test plays on the product itself, in a tenant of its own: the product’s data stays as it is.</p>
    <div class="pick"><input type="search" placeholder="Find a test" aria-label="Find a test" bind:value={q} />
        {#each ['passed', 'failed', 'unplayable'] as const as o (o)}{#if count(o)}<button class={o} aria-pressed={only === o} onclick={() => { only = only === o ? '' : o; }}>{count(o)} {words[o]}</button>{/if}{/each}</div>
    {#each g.p.model.contexts as c (c.name)}{@const l = c.tests.filter(t => fits(c.name, t))}{#if l.length}{#if g.p.model.contexts.length > 1}<h3>{c.name}</h3>{/if}
        <ul>{#each l as t (t.name)}{@const r = results[`${c.name}.${t.name}`]}<li><button disabled={done !== null} onclick={() => { play(c.name, t.name); }}><i class={r?.outcome ?? ''} aria-label={r ? words[r.outcome] : 'not played yet'}>{r ? mark[r.outcome] : '▸'}</i><span><b>{spaced(t.name)}</b><small>{r?.why ?? t.docs.join(' ')}</small></span></button></li>{/each}</ul>{/if}{/each}
</div>
