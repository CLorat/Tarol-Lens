<!-- What happened, in its order: one line when one person acts, one for each when several do. -->
<script lang="ts">
    import { lens, page, product, type Step, type Story } from './live';
    let { all, stories, shown, names, pick }: { all: Step[]; stories: Story[]; shown: number; /** People and outside systems, in the order of their lines. */ names: [lane: string, title: string][]; pick: (i: number) => void } = $props();
    let strip: HTMLElement | undefined = $state(); $effect(() => { void shown; const e = strip?.querySelector('.now'); if (e && strip) strip.scrollTo({ left: (e as HTMLElement).offsetLeft - strip.clientWidth / 2, top: (e as HTMLElement).offsetTop - strip.clientHeight / 2, behavior: 'smooth' }); });
    const order: [string, string][] = $derived([...names, [page, 'The page'], [lens, 'Lens'], [product, 'Product']]);
    const seen = $derived(new Set(all.map(s => s.lane))), lanes = $derived([...order.filter(([l]) => seen.has(l)), ...[...seen].filter(l => !order.some(([x]) => x === l)).map((l): [string, string] => [l, l.replace(/^~/, '')])]);
    const many = $derived(lanes.filter(([l]) => l !== lens && l !== product).length > 1), row = $derived(new Map(lanes.map(([l], i) => [l, i + 2])));
    /** Where a story begins, and how many of its steps follow each other. */
    const heads = $derived(new Map(all.flatMap((s, i) => { if (i && all[i - 1]!.story === s.story) return []; let n = 1; while (all[i + n]?.story === s.story) n++; return [[i, n] as const]; })));
</script>
<ol bind:this={strip} class:lanes={many} aria-label="What happened">
    {#if many}{#each lanes as [l, title], i (l)}<li class="lane" class:who={!l.startsWith('~')} style:grid-area="{i + 2}/1">{title}</li>{/each}{/if}
    {#each all as s, i (s.key)}{#if heads.has(i)}<li class="sep" style:grid-area={many ? `1/${i + 2}/auto/span ${heads.get(i)}` : null}>{stories[s.story]!.title || 'Looking around'}</li>{/if}<li class={s.kind} class:now={i === shown - 1} class:todo={i >= shown} style:grid-area={many ? `${row.get(s.lane)}/${i + 2}` : null}><button onclick={() => { pick(i + 1); }} title={many ? `${s.title}\n${s.sub ?? ''}` : s.sub}><i></i><b>{s.title}</b><small>{s.sub}</small></button></li>{/each}
</ol>
