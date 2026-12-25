<!-- The text of the test that plays: which step the picture shows, and what each came to. -->
<script lang="ts">
    import { spaced, type Graph } from './model';
    import type { Playing } from './live';
    let { g, t, at, over, held, next, again, back }: { g: Graph; t: Playing; at: number; over: boolean; held: boolean; next: () => void; again: () => void; back: () => void } = $props();
    const lines = $derived(g.stepText(`test:${t.context}.${t.test}`)), of = (i: number) => i < at || over ? t.steps.find(s => s.i === i) : undefined;
    let list: HTMLElement | undefined = $state(); $effect(() => { const e = list?.children[at] as HTMLElement | undefined; if (e && list) list.scrollTo({ top: e.offsetTop - list.clientHeight / 2, behavior: 'smooth' }); });
</script>
<div class="playing" class:failed={over && t.outcome === 'failed'}>
    <header><b>{spaced(t.test)}</b>{#if over}<em class={t.outcome}>{t.outcome === 'passed' ? 'passed' : t.outcome === 'failed' ? 'failed' : 'not playable'}</em>{:else if held}<button onclick={next}>Next step</button>{/if}{#if over}<button onclick={again}>Play again</button>{/if}<button onclick={back}>Back to the product</button></header>
    <ol bind:this={list}>{#each lines as l, i (i)}{@const s = of(i)}<li class:now={i === at && !over} class:ok={s?.ok} class:no={s && !s.ok} class:todo={i > at} title={s?.how}><i>{s ? s.ok ? '✓' : t.outcome === 'unplayable' ? '–' : '✗' : ''}</i><code>{l}</code>{#if s?.why}<small>{s.why}</small>{/if}</li>{/each}</ol>
    {#if over && t.outcome === 'passed'}<p>The product is where the test left it: go on by hand if you like.</p>{/if}
</div>
