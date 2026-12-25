<!-- The running product beside its model: each click followed through command, rules, events, reactions and lists, slowed down enough to see. -->
<script lang="ts">
    import { onDestroy } from 'svelte';
    import Canvas from '../Canvas.svelte';
    import NodeCard from '../NodeCard.svelte';
    import type { Graph } from '../model';
    import { flowPicture, type Card, type Picture } from '../scenes';
    import { Reader, compare, modelTest, browserTest, type Msg, type Stage, type Step } from '../live';
    import StageBar from '../StageBar.svelte';
    import Tray from '../Tray.svelte';
    import Fire from '../Fire.svelte';
    import { standIns } from '../standins';
    let { g, go }: { g: Graph; go: (id: string) => void } = $props();
    interface Recording { size: [number, number]; frames: [number, string][]; log: Msg[] }
    let mode: 'asking' | 'live' | 'recorded' | 'none' = $state('asking'), rec: Recording | null = $state.raw(null), url = $state('');
    // svelte-ignore state_referenced_locally
    const blank = () => new Reader(g, g.p.routes ?? []);
    let reader = blank(), all: Step[] = $state.raw([]), shown = $state(0), playing = $state(true), speed = $state(1), tab: 'model' | 'browser' | null = $state(null), canvas: Canvas | undefined = $state(), stories = $state.raw(reader.stories), stages: Stage[] = $state.raw([]), problems: string[] = $state.raw([]), firing: Msg | null = $state.raw(null), refused = $state('');
    const refresh = () => { all = [...reader.steps].sort((a, b) => a.when - b.when); stories = [...reader.stories]; stages = [...reader.stages]; problems = [...new Set(reader.problems)]; };
    let es: EventSource | undefined, timer: ReturnType<typeof setTimeout>;
    void (async () => {
        try { const r = await fetch('/log'); if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error('no lens server');
            url = `http://127.0.0.1:${Number(location.port) + 1}/?as=ada:rider#/rentals`; es = new EventSource('/stream'); es.onmessage = e => { reader.add(JSON.parse(e.data as string) as Msg); refresh(); }; mode = 'live';
        } catch { try { const r = await fetch(`data/${g.p.key}-run.json`); if (!r.ok) throw new Error(); rec = await r.json() as Recording; for (const m of rec.log) reader.add(m); refresh(); mode = 'recorded'; } catch { mode = 'none'; } }
    })();
    // the product takes milliseconds; the picture takes its time, and hurries when it falls behind
    const pace: Record<string, number> = { act: 620, ask: 520, command: 950, refused: 1900, event: 850, fire: 1500, react: 1150, list: 380, read: 420, odd: 420 };
    const settled = (s: Step) => mode === 'recorded' || Date.now() - s.s > 350;
    const tick = () => { let wait = 120; const next = all[shown]; if (playing && next && settled(next)) { shown++; wait = pace[next.kind]! / speed / (mode === 'live' ? Math.max(1, (all.length - shown) / 9) : 1); } timer = setTimeout(tick, wait); }; tick();
    onDestroy(() => { clearTimeout(timer); es?.close(); });
    const now = $derived(all[shown - 1]), story = $derived(now ? stories[now.story] : undefined);
    const rootOf = (i: number): string | undefined => { for (let s = stories[i]; s; s = s.cause !== undefined ? stories[s.cause] : undefined) if (s.root) return s.root; return undefined; };
    // a story shows its command's flow; before the first command the one before stays
    const root = $derived.by(() => { for (let i = now?.story ?? -1; i >= 0; i--) { const r = rootOf(i); if (r && all.some((s, n) => n < shown && s.story === i && s.kind !== 'act')) return r; } return undefined; });
    const picture: Picture | null = $derived(root ? flowPicture(g, root, { data: true, reads: true, checks: true }) : null);
    const mine = $derived.by(() => { const on = new Set<number>(); for (let s = story; s; s = s.cause !== undefined ? stories[s.cause] : undefined) on.add(s.id); return all.slice(0, shown).filter(s => on.has(s.story) && s.ref); });
    interface Lit { values: Record<string, string>; rule?: string; refused?: boolean; ok?: boolean; odd?: boolean }
    const lit = $derived.by(() => { const m = new Map<string, Lit>();
        for (const s of mine) { const l = m.get(s.ref!) ?? { values: {} }; m.set(s.ref!, l);
            if (s.kind === 'ask') for (const [k, v] of Object.entries(s.values ?? {})) l.values[`i:${k}`] = v;
            if (s.kind === 'event') Object.assign(l.values, s.values);
            if ((s.kind === 'command' && s.m['tags']['tarol.outcome'] === 'committed') || s.kind === 'react') { l.ok = true; }
            if (s.kind === 'refused') { l.refused = true; l.ok = false; if (s.rule) l.rule = s.rule; }
            if (s.kind === 'odd') l.odd = true;
            if (s.kind === 'ask') for (const r of g.runners(s.ref!)) m.set(r.role, m.get(r.role) ?? { values: {} });
            if (s.kind === 'read') { const i = g.items.get(s.ref!)!; for (const x of g.screensOf(i.name, i.ctx)) m.set(x, { values: {} }); } }
        return m; });
    const dress = (c: Card): Card => { const l = lit.get(c.id); if (!l) return c; return { ...c, rows: c.rows.map(r => r.id in l.values ? { ...r, note: l.values[r.id]!, tone: 'real' as const } : r.tone === 'rule' ? { ...r, tone: l.rule === r.id ? 'broken' as const : l.ok ? 'held' as const : r.tone } : r) }; };
    $effect(() => { void picture; const c = canvas, at = mine.at(-1), from = at && (at.kind === 'list' || at.kind === 'read' ? mine.findLast(s => s.kind === 'event') : at.kind === 'event' ? mine.findLast(s => s.kind === 'command' || s.kind === 'react') : at.kind === 'react' ? mine.findLast(s => s.kind === 'event') : undefined), held = rest && at?.kind !== 'react' && at?.kind !== 'fire' ? [...waits].filter(id => mine.some(s => s.kind === 'event' && asOf?.waiting.some(w => w.id === s.m['id'] && g.items.get(id)!.name === w.reaction))) : [],
        // at rest, the picture goes to what waits and to the event it waits for
        last = held.length ? [held[0], mine.findLast(s => s.kind === 'event' && asOf?.waiting.some(w => w.id === s.m['id']))?.ref].filter(x => x !== undefined) : [at?.ref, from?.ref].filter(x => x !== undefined); if (c && last.length) setTimeout(() => { c.show(last); }, 30); });
    const frame = $derived.by(() => { if (!rec) return null; const next = all[shown], t = next ? next.s : Infinity; let f = rec.frames[0]?.[1] ?? null; for (const [s, d] of rec.frames) if (s <= t + 30) f = d; return f; });
    const verdict = $derived(shown === all.length && all.length ? compare(g, all, standIns) : null);
    const code = $derived(tab === 'model' ? modelTest(g, all.slice(0, shown)) : tab === 'browser' ? browserTest(all.slice(0, shown)) : '');
    let copied = $state(false); const copy = () => { void navigator.clipboard.writeText(code).then(() => { copied = true; setTimeout(() => { copied = false; }, 1500); }); };
    let strip: HTMLElement | undefined = $state(); $effect(() => { void shown; const e = strip?.querySelector('.now'); if (e && strip) strip.scrollTo({ left: (e as HTMLElement).offsetLeft - strip.clientWidth / 2, behavior: 'smooth' }); });
    // the tray keeps step with the picture; the clock and the switches show how it is
    const asOf = $derived.by(() => { const next = all[shown]; return (next ? stages.findLast(x => x.s < next.s) : undefined) ?? (next ? stages[0] : stages.at(-1)); }), current = $derived(mode === 'live' ? stages.at(-1) : asOf);
    const ask = (m: Record<string, unknown>) => { refused = ''; playing = true; void fetch('/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) }).then(r => r.json()).then((a: { ok: boolean; why?: string }) => { refused = a.ok ? '' : a.why ?? 'The host did not do that.'; }, () => { refused = 'The lens server does not answer.'; }); };
    const rest = $derived(!all[shown] || (all[shown]!.kind === 'act' && all[shown]!.story !== now?.story));
    const waits = $derived.by(() => { const names = new Set(asOf?.waiting.map(w => w.reaction)); return new Set([...g.commands.keys()].filter(id => names.has(g.items.get(id)!.name))); });
    const event = $derived(mode === 'live' && now && (now.kind === 'event') ? now.m : null);
    const clear = () => { reader = blank(); shown = 0; tab = null; firing = null; refused = ''; refresh(); if (mode === 'live') void fetch('/log', { method: 'DELETE' }); };
</script>
{#if mode === 'none'}<p class="empty">Nothing runs here, and there is no recording of {g.p.title}. Start the stage with ./run.sh.</p>
{:else}<div class="live">
    <section class="product">{#if mode === 'live'}<iframe src={url} title="The running product"></iframe>{:else if frame}<img src={frame} alt="The product at this step" />{/if}</section>
    <section class="behind">
        {#if current}<StageBar stage={current} {ask} readonly={mode !== 'live'} />{/if}
        {#each problems as p (p)}<p class="note">{p}</p>{/each}
        {#if refused}<p class="note no" role="alert">{refused}<button onclick={() => { refused = ''; }} aria-label="Close">✕</button></p>{/if}
        <div class="scene">
            {#if picture}<Canvas bind:this={canvas} {picture} onpick={c => { if (c?.ref) go(c.ref); }} glow={new Set(lit.keys())} hot={now?.ref ?? null} readable={0.5}>{#snippet node(c, far)}<NodeCard c={dress(c)} {far} mark={lit.get(c.id)?.refused ? 'refused' : lit.get(c.id)?.ok ? 'ok' : waits.has(c.id) ? 'waits' : undefined} />{/snippet}</Canvas>
            {:else}<p class="empty">Use the product on the left. What it does shows here.</p>{/if}
            {#if now}{#key now.key}<div class="say {now.kind}"><b>{now.title}</b><span>{now.sub}</span>{#if now.ms}<time>{now.ms < 10 ? now.ms.toFixed(1) : Math.round(now.ms)} ms</time>{/if}
                {#if event && (!playing || shown === all.length)}<span class="fires"><button onclick={() => { ask({ what: 'again', event: event['id'] }); }}>Deliver again</button><button onclick={() => { firing = event; tab = null; }}>As if …</button></span>{/if}</div>{/key}{/if}
            {#if tab}<div class="made"><header><b>{tab === 'model' ? 'As a test of the model' : 'As a browser test'}</b><button onclick={copy}>{copied ? 'Copied' : 'Copy'}</button><button onclick={() => { tab = null; }} aria-label="Close">✕</button></header><pre>{code}</pre></div>{/if}
            {#if firing}{#key firing['id']}<Fire event={firing} title={String(firing['type']).split(/[.+]/).at(-1)!} {ask} close={() => { firing = null; }} />{/key}{/if}
        </div>
        {#if asOf}<Tray stage={asOf} {ask} readonly={mode !== 'live'} />{/if}
    </section>
    <footer>
        <div class="ctl"><button class="go" onclick={() => { if (!playing || shown < all.length) playing = !playing; else { shown = 0; playing = true; } }} aria-label={playing && shown < all.length ? 'Pause' : 'Play'}><svg viewBox="0 0 20 20" width="18" height="18">{#if playing && shown < all.length}<rect x="4" y="3" width="4" height="14" /><rect x="12" y="3" width="4" height="14" />{:else}<path d="M5 3l12 7-12 7z" />{/if}</svg></button>
            <select aria-label="Speed" bind:value={speed}><option value={0.5}>½×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option></select>
            {#if mode === 'live'}<button onclick={clear}>Clear</button>{:else}<span class="tag">Recording of a real run</span>{/if}
            <button class:on={tab === 'model'} disabled={!shown} onclick={() => { tab = tab === 'model' ? null : 'model'; }}>Model test</button><button class:on={tab === 'browser'} disabled={!shown} onclick={() => { tab = tab === 'browser' ? null : 'browser'; }}>Browser test</button>
            {#if verdict?.of}<span class="agree" class:no={verdict.differs.length} title={verdict.differs.join('\n')}>{verdict.differs.length ? verdict.differs[0] : `Product and model agree: ${verdict.same} of ${verdict.of}`}</span>{/if}</div>
        <ol bind:this={strip}>{#each all as s, i (s.key)}{#if i === 0 || all[i - 1]!.story !== s.story}<li class="sep">{stories[s.story]!.title || 'Looking around'}</li>{/if}<li class={s.kind} class:now={i === shown - 1} class:todo={i >= shown}><button onclick={() => { shown = i + 1; playing = false; }} title={s.sub}><i></i><b>{s.title}</b><small>{s.sub}</small></button></li>{/each}</ol>
    </footer>
</div>{/if}
