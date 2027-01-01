<!-- Where something is on a plan: whose, on which sheet, and where on it. The lens has no picture of a sheet, only how high it is. -->
<script lang="ts">
    import { across, depthOf, type Offer, type RawPlace } from './plans';
    let { value = $bindable(), offers, none, was = null }: { value: RawPlace | null; offers: Offer[]; /** What an absent place is called where it may be absent. */ none?: string | undefined; /** A place whose sheet isn't among them: it may stay. */ was?: RawPlace | null } = $props();
    const all = $derived(offers.flatMap(o => o.sheets.map(s => ({ key: `${o.of} ${s.id}`, o, s })))), key = $derived(value ? `${value.of} ${value.sheet}` : ''), sheet = $derived(all.find(x => x.key === key)?.s), deep = $derived(sheet ? depthOf(sheet.picture) : across);
    const pick = (k: string) => { const x = all.find(y => y.key === k); value = !x ? k && was ? was : null : { of: x.o.of, ...(x.o.kind ? { kind: x.o.kind } : {}), sheet: x.s.id, x: across / 2, y: Math.round(depthOf(x.s.picture) / 2) }; };
    const move = (at: 'x' | 'y', percent: number) => { if (value) value = { ...value, [at]: Math.round(percent / 100 * (at === 'x' ? across : deep)) }; };
    const click = (e: MouseEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); if (e.detail) { move('x', (e.clientX - r.left) / r.width * 100); move('y', (e.clientY - r.top) / r.height * 100); } };
    const percent = (n: number, of: number) => Math.round(n * 1000 / of) / 10;
</script>
<span class="spot">
    <select aria-label="On which sheet" value={key} onchange={e => { pick(e.currentTarget.value); }}>{#if none !== undefined || !value}<option value="">{none ?? 'choose a sheet'}</option>{/if}{#if was && !all.some(x => x.key === `${was.of} ${was.sheet}`)}<option value="{was.of} {was.sheet}">where it was</option>{/if}{#each offers as o, i (i)}<optgroup label={o.label}>{#each o.sheets as s (s.id)}<option value="{o.of} {s.id}">{s.name}</option>{/each}</optgroup>{/each}</select>
    {#if value && sheet}<button type="button" class="sheet" style="aspect-ratio:{across}/{deep}" aria-label="Place on {sheet.name}" onclick={click}><i style="left:{value.x / across * 100}%;top:{value.y / deep * 100}%"></i></button>
        <span class="at"><span><input type="number" min="0" max="100" step="0.1" aria-label="% from the left" value={percent(value.x, across)} oninput={e => { move('x', +e.currentTarget.value); }} /> % from the left</span><span><input type="number" min="0" max="100" step="0.1" aria-label="% from the top" value={percent(value.y, deep)} oninput={e => { move('y', +e.currentTarget.value); }} /> % from the top</span></span>{/if}
</span>
