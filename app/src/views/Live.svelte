<!-- The running product beside its model: each click followed through command, rules, events, reactions and lists, slowed down enough to see. -->
<script lang="ts">
    import { onDestroy } from 'svelte';
    import Canvas from '../Canvas.svelte';
    import NodeCard from '../NodeCard.svelte';
    import type { Graph } from '../model';
    import { flowPicture, type Card, type Picture } from '../scenes';
    import { Reader, compare, modelTest, browserTest, type Msg, type Played, type Playing as PlayingTest, type Stage, type Step } from '../live';
    import StageBar from '../StageBar.svelte';
    import Tray from '../Tray.svelte';
    import Fire from '../Fire.svelte';
    import Tests, { type Told } from '../Tests.svelte';
    import Playing from '../Playing.svelte';
    import { standIns } from '../standins';
    let { g, go }: { g: Graph; go: (id: string) => void } = $props();
    interface Recording { size: [number, number]; frames: [number, string][]; log: Msg[] }
    let mode: 'asking' | 'live' | 'recorded' | 'none' = $state('asking'), rec: Recording | null = $state.raw(null);
    // svelte-ignore state_referenced_locally
    const blank = () => new Reader(g, g.p.routes ?? []);
    let reader = blank(), all: Step[] = $state.raw([]), shown = $state(0), playing = $state(true), speed = $state(1), tab: 'model' | 'browser' | null = $state(null), canvas: Canvas | undefined = $state(), stories = $state.raw(reader.stories), stages: Stage[] = $state.raw([]), problems: string[] = $state.raw([]), firing: Msg | null = $state.raw(null), refused = $state('');
    const refresh = () => { all = [...reader.steps].sort((a, b) => a.when - b.when); stories = [...reader.stories]; stages = [...reader.stages]; problems = [...new Set(reader.problems)]; };
    let es: EventSource | undefined, timer: ReturnType<typeof setTimeout>;
    void (async () => {
        if (g.p.live) { es = new EventSource('/stream'); es.onmessage = e => { hear(JSON.parse(e.data as string) as Msg); }; mode = 'live'; }
        else { try { const r = await fetch(`data/${g.p.key}-run.json`); if (!r.ok) throw new Error(); rec = await r.json() as Recording; for (const m of rec.log) reader.add(m); refresh(); mode = 'recorded'; } catch { mode = 'none'; } }
    })();
    // ---- a test of the model plays on the product: the next step is played when the picture has shown the one before ----
    let t: PlayingTest | undefined = $state.raw(undefined), listed = $state(false), results: Record<string, Told> = $state({}), done: [number, number] | null = $state(null), asking = false;
    /** Nothing has happened yet, but how the host is stays known. */
    const fresh = () => { const is = reader.stages.at(-1); reader = blank(); if (is) reader.add(is); shown = 0; };
    const hear = (m: Msg) => {
        if (m.t === 'result') { results[`${m['context']}.${m['test']}`] = { outcome: m['outcome'], ...(m['why'] ? { why: m['why'] } : {}) }; done = m['done'] === m['of'] ? null : [m['done'], m['of']]; return; }
        // a test has a world of its own, and so has its story here
        if (m.t === 'test' && m['what'] === 'begin') { fresh(); tab = null; firing = null; }
        reader.add(m); t = reader.playing && { ...reader.playing, steps: [...reader.playing.steps] }; refresh();
        if (t?.outcome) results[`${t.context}.${t.test}`] = { outcome: t.outcome, ...(t.why ? { why: t.why } : {}) };
    };
    const tell = async (path: string, body: object = {}) => { asking = true; refused = ''; try { const a = await (await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as { ok: boolean; why?: string }; refused = a.ok ? '' : a.why ?? 'The lens did not do that.'; return a.ok; } catch { refused = 'The lens server does not answer.'; return false; } finally { asking = false; } };
    const play = (context: string, test: string) => { listed = false; playing = true; void tell('/play', { context, test }); };
    const back = () => { void tell('/play/end').then(() => { fresh(); t = undefined; page = undefined; refresh(); }); };
    const next = () => { if (!asking) void tell('/play/step'); };
    const goes = $derived(shown < all.length || t !== undefined && !t.outcome);
    const caught = $derived(shown === all.length), at = $derived(t ? caught ? t.steps.length && !t.outcome ? t.steps.length : t.doing : now?.i ?? 0 : 0);
    // the product's page follows the picture: after a step it is the page of whoever did it
    const seen = $derived(t?.steps.findLast(s => s.page && (caught || s.i < at)));
    let page: Played['page'] = $state.raw(undefined);
    $effect(() => { if (seen) page = seen.page; });
    const base = `http://127.0.0.1:${Number(location.port) + 1}`;
    const address = $derived.by(() => { const p = g.p.page; if (!p) return ''; if (!t) return base + p.open; const x = page ?? { user: Object.keys(t.people)[0] ?? 'someone', roles: Object.values(t.people)[0] ?? [], aggregate: '' }; return base + (p.as ?? '/#{screen}').replace('{user}', encodeURIComponent(x.user)).replace('{roles}', x.roles.map(encodeURIComponent).join(',')).replace('{screen}', (x.aggregate && g.pageOf(t.context, x.aggregate, x.id)) || '/'); });
    // the product takes milliseconds; the picture takes its time, and hurries when it falls behind
    const pace: Record<string, number> = { act: 620, ask: 520, command: 950, refused: 1900, event: 850, fire: 1500, react: 1150, list: 380, read: 420, check: 700, odd: 420 };
    const settled = (s: Step) => mode === 'recorded' || Date.now() - s.s > 350;
    let last = 0; const tick = () => { let wait = 120; const next = all[shown]; if (playing && next && settled(next)) { shown++; last = Date.now(); wait = pace[next.kind]! / speed / (mode === 'live' ? Math.max(1, (all.length - shown) / 9) : 1); } else if (playing && !next && t && !t.outcome && !asking && Date.now() - last > 600 / speed) { last = Date.now(); void tell('/play/step'); } timer = setTimeout(tick, wait); }; tick();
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
    const clear = () => { fresh(); tab = null; firing = null; refused = ''; refresh(); if (mode === 'live') void fetch('/log', { method: 'DELETE' }); };
</script>
{#if mode === 'none'}<p class="empty">{g.p.title} doesn’t run here. Start it beside its model with <code>tarol-lens live</code>.</p>
{:else}<div class="live">
    <section class="product">
        {#if mode === 'live' && g.p.model.contexts.some(c => c.tests.length)}{#if t}<Playing {g} {t} {at} over={!!t.outcome && caught} held={!playing} {next} again={() => { play(t!.context, t!.test); }} {back} />{:else if listed}<Tests {g} {results} {done} {play} all={() => { done = [0, g.p.model.contexts.reduce((n, c) => n + c.tests.length, 0)]; void tell('/play/all').then(() => { done = null; }); }} close={() => { listed = false; }} />{:else}<div class="offer"><button onclick={() => { listed = true; }}>Play a test of the model</button></div>{/if}{/if}
        {#if mode === 'live' && !g.p.page}<p class="empty">This product has no page in its tarol-lens.json: play its tests, or use its API.</p>
        {:else if mode === 'live'}{#key `${address} ${seen?.i ?? ''}`}<iframe src={address} title="The running product"></iframe>{/key}{:else if frame}<img src={frame} alt="The product at this step" />{/if}</section>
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
        <div class="ctl"><button class="go" onclick={() => { if (!playing || goes) playing = !playing; else { shown = 0; playing = true; } }} aria-label={playing && goes ? 'Pause' : 'Play'}><svg viewBox="0 0 20 20" width="18" height="18">{#if playing && goes}<rect x="4" y="3" width="4" height="14" /><rect x="12" y="3" width="4" height="14" />{:else}<path d="M5 3l12 7-12 7z" />{/if}</svg></button>
            <select aria-label="Speed" bind:value={speed}><option value={0.5}>½×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option></select>
            {#if mode === 'live'}<button onclick={clear}>Clear</button>{:else}<span class="tag">Recording of a real run</span>{/if}
            <button class:on={tab === 'model'} disabled={!shown} onclick={() => { tab = tab === 'model' ? null : 'model'; }}>Model test</button><button class:on={tab === 'browser'} disabled={!shown} onclick={() => { tab = tab === 'browser' ? null : 'browser'; }}>Browser test</button>
            {#if verdict?.of}<span class="agree" class:no={verdict.differs.length} title={verdict.differs.join('\n')}>{verdict.differs.length ? verdict.differs[0] : `Product and model agree: ${verdict.same} of ${verdict.of}`}</span>{/if}</div>
        <ol bind:this={strip}>{#each all as s, i (s.key)}{#if i === 0 || all[i - 1]!.story !== s.story}<li class="sep">{stories[s.story]!.title || 'Looking around'}</li>{/if}<li class={s.kind} class:now={i === shown - 1} class:todo={i >= shown}><button onclick={() => { shown = i + 1; playing = false; }} title={s.sub}><i></i><b>{s.title}</b><small>{s.sub}</small></button></li>{/each}</ol>
    </footer>
</div>{/if}
