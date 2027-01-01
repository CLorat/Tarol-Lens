<!-- The running product beside its model: each click followed through command, rules, events, reactions and lists, slowed down enough to see. -->
<script lang="ts">
    import { flushSync, onDestroy, type Snippet } from 'svelte';
    import { SplitPane, Undock } from '@clorat/tarol-design';
    import Canvas from '../Canvas.svelte';
    import NodeCard from '../NodeCard.svelte';
    import { eventId, type Graph } from '../model';
    import { flowPicture, type Card, type Picture } from '../scenes';
    import { domain, onStage, type OnStage } from '../people';
    import Lanes from '../Lanes.svelte';
    import Outside from '../Outside.svelte';
    import { Reader, compare, contextOf, modelTest, browserTest, placesSeen, type Msg, type System, type Played, type Playing as PlayingTest, type Stage, type Step } from '../live';
    import StageBar from '../StageBar.svelte';
    import Tray from '../Tray.svelte';
    import Fire from '../Fire.svelte';
    import Tests, { type Told } from '../Tests.svelte';
    import Playing from '../Playing.svelte';
    import Scenario from '../Scenario.svelte';
    import { standIns } from '../standins';
    import { isTextType } from '../texts';
    import { keep, kept } from '../kept';
    import Out from '../Out.svelte';
    import { PeopleWindows } from '../windows.svelte';
    /** `details`: what was picked, shown beside the picture when that is in its own window. `away`: what is in a window of its own; while something is, the stage must stay. */
    let { g, go, details, away = $bindable([]) }: { g: Graph; go: (id: string) => void; details: Snippet; away?: string[] } = $props();
    interface Recording { size: [number, number]; frames: [number, string][]; log: Msg[] }
    let mode: 'asking' | 'live' | 'recorded' | 'none' = $state('asking'), rec: Recording | null = $state.raw(null);
    // svelte-ignore state_referenced_locally
    const blank = () => new Reader(g, g.p.routes ?? []);
    let reader = blank(), all: Step[] = $state.raw([]), shown = $state(0), playing = $state(true), speed = $state(1), tab: 'model' | 'browser' | null = $state(null), canvas: Canvas | undefined = $state(), stories = $state.raw(reader.stories), stages: Stage[] = $state.raw([]), problems: string[] = $state.raw([]), firing: Msg | null = $state.raw(null), refused = $state(''), outside: System[] = $state.raw([]);
    const refresh = () => { all = [...reader.steps].sort((a, b) => a.when - b.when); stories = [...reader.stories]; stages = [...reader.stages]; problems = [...new Set(reader.problems)]; outside = reader.systems; };
    let es: EventSource | undefined, timer: ReturnType<typeof setTimeout>;
    void (async () => {
        if (g.p.live) { es = new EventSource('/stream'); es.onmessage = e => { hear(JSON.parse(e.data as string) as Msg); }; mode = 'live'; }
        else { try { const r = await fetch(`data/${g.p.key}-run.json`); if (!r.ok) throw new Error(); rec = await r.json() as Recording; for (const m of rec.log) reader.add(m); refresh(); mode = 'recorded'; } catch { mode = 'none'; } }
    })();
    // ---- a test of the model plays on the product: the next step is played when the picture has shown the one before ----
    let t: PlayingTest | undefined = $state.raw(undefined), listed = $state(false), results: Record<string, Told> = $state({}), done: [number, number] | null = $state(null), asking = false;
    /** Nothing has happened yet, but how the host is stays known. */
    const fresh = () => { const is = reader.stages.at(-1), { systems } = reader; reader = blank(); reader.systems = systems; if (is) reader.add(is); shown = 0; };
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
    $effect(() => { if (seen) { page = seen.page; look = undefined; } });
    // ---- the left side: everybody's page at an address of its own, so that each stays signed in, and the systems outside ----
    // svelte-ignore state_referenced_locally
    const people = g.p.people ?? [], systems = g.p.systems ?? [], cast = $derived(t ? onStage(Object.entries(t.people)) : people);
    /** A person's page by their part of the address, a system as ~name. `look`: whom the hand chose while a test plays, until its next step. */
    let open: string[] = $state([people[0]?.host ?? '']), front = $state(people[0]?.host ?? ''), side = $state(false), again: Record<string, number> = $state({}), look: string | undefined = $state();
    const waitsAt = (system: string) => outside.find(s => s.name === system)?.calls.filter(c => c.waits).length ?? 0;
    const show = (key: string) => { if (isOut(key)) { bring(key); return; } if (t) { look = key; return; } if (!open.includes(key)) open = [...open, key]; front = key; };
    const close = (key: string) => { open = open.filter(k => k !== key); if (front === key) front = open.at(-1)!; };
    const beside = () => { side = !side; if (side && here.length < 2) { const other = [...people.map(p => p.host), ...systems.map(s => `~${s.name}`)].find(k => !open.includes(k)); if (other) open = [...open, other]; } };
    const address = (who: OnStage | undefined, screen = '/') => { const p = g.p.page!; return `http://${who ? `${who.host}.${domain}` : '127.0.0.1'}:${Number(location.port) + 1}${who && (p.as || t) ? (p.as ?? '/#{screen}').replace('{user}', encodeURIComponent(who.name)).replace('{roles}', who.roles.map(encodeURIComponent).join(',')).replace('{screen}', screen) : p.open}`; };
    // ---- windows of their own: a person's page is opened there, a part of the lens is drawn there ----
    const where = (key: string, at?: string) => { const p = people.find(x => x.host === key); if (!g.p.page || !p && key) return undefined; if (!at) return address(p); return p && g.p.page.as ? address(p, at.includes('#/') ? at.slice(at.indexOf('#') + 1) : at) : new URL(address(p)).origin + at; };
    const pages = new PeopleWindows(where), parts: Record<string, { show(): void } | undefined> = {}, out: Record<string, boolean> = $state({ picture: false, waiting: false, timeline: false, ...Object.fromEntries(systems.map(s => [`~${s.name}`, false])) });
    onDestroy(() => { pages.stop(); });
    const isOut = (key: string) => pages.open.has(key) || !!out[key], outs = $derived([...pages.open.keys(), ...Object.keys(out).filter(k => out[k])]), here = $derived(open.filter(k => !isOut(k))), lead = $derived(here.includes(front) ? front : here.at(-1));
    const titleOf = (key: string) => ({ picture: 'Picture', waiting: 'Waiting', timeline: 'Timeline' })[key] ?? (key.startsWith('~') ? systems.find(s => s.name === key.slice(1))?.title : people.find(p => p.host === key)?.name) ?? 'The product';
    const blocked = () => { refused = 'The browser opened no window. It often allows one for each click: click again, or allow pop-ups for this page.'; };
    const undock = (key: string) => {
        refused = ''; if (key in out) { if (key.startsWith('~') && !open.includes(key)) open = [...open, key]; out[key] = true; flushSync(); } else { const r = document.querySelector(`iframe[name^="lens-pane:${key}:"]`)?.getBoundingClientRect(); if (!pages.show(key, Math.min(900, Math.max(420, Math.round(r?.width ?? 0))), Math.max(600, Math.round(r?.height ?? 0)))) blocked(); }
    };
    const bring = (key: string) => { if (pages.open.has(key)) pages.show(key); else parts[key]?.show(); };
    const dock = (key: string) => { if (key in out) out[key] = false; else pages.close(key); if (key.startsWith('~') || !(key in out)) { if (!open.includes(key)) open = [...open, key]; front = key; } };
    // which were out is remembered: after a reload one click opens them again, or as many of them as the browser allows for one
    // svelte-ignore state_referenced_locally
    const memory = `tarol-lens-windows-${g.p.key}`; let before = $state.raw(kept<string[]>(memory, []).filter(k => k in out || people.some(p => p.host === k))), leaving = false;
    const was = $derived(before.filter(k => !isOut(k)));
    // once it is open again, however that came about, it is no longer one of those from before
    $effect(() => { const all = [...outs, ...was]; if (!leaving) keep(memory, all); if (was.length < before.length) before = was; }); $effect(() => { away = outs; });
    const leave = (e: PageTransitionEvent) => { leaving = e.type === 'pagehide'; };
    // the main window gives its space to what is still in it
    const left = $derived(mode !== 'live' || t !== undefined || listed || here.length > 0), right = $derived(!out['picture'] || !out['waiting'] || tab !== null);
    let room = $state(1600), space = $state(900), sizes: Record<string, number> = $state({ one: 42, two: 62, narrow: 70, low: 45, picture: 75, above: 70, ...kept<Record<string, number>>('tarol-lens-sizes', {}) });
    const low = $derived(room < 1000), split = $derived(low ? 'low' : out['picture'] && !tab ? 'narrow' : side && !t && here.length > 1 ? 'two' : 'one'), inner = $derived(space < 560 ? 'above' : 'picture'), resized = () => { keep('tarol-lens-sizes', sizes); };
    const onPage = $derived(t && !look?.startsWith('~') ? cast.find(p => p.host === look) ?? cast.find(p => p.name === page?.user) ?? cast[0] : undefined), theirs = $derived(t && g.p.page ? address(onPage ?? cast.find(p => p.name === page?.user) ?? cast[0], (page?.aggregate && g.pageOf(t.context, page.aggregate, page.id)) || '/') : '');
    /** Whose roles the lens knows: it signs them in with these. */
    const roles = $derived(Object.fromEntries((t || g.p.page?.as?.includes('{roles}') ? cast : []).map(p => [p.name, p.roles]))), names = $derived([...cast.map((p): [string, string] => [p.name, p.name]), ...systems.map((s): [string, string] => [`~${s.name}`, s.title])]);
    // the product takes milliseconds; the picture takes its time, and hurries when it falls behind
    const pace: Record<string, number> = { act: 620, ask: 520, command: 950, refused: 1900, event: 850, fire: 1500, react: 1150, list: 380, read: 420, check: 700, call: 1300, reply: 950, send: 1300, odd: 420 };
    const settled = (s: Step) => mode === 'recorded' || Date.now() - s.s > 350;
    let last = 0; const tick = () => { let wait = 120; const next = all[shown]; if (playing && next && settled(next)) { shown++; last = Date.now(); wait = pace[next.kind]! / speed / (mode === 'live' ? Math.max(1, (all.length - shown) / 9) : 1); } else if (playing && !next && t && !t.outcome && !asking && Date.now() - last > 600 / speed) { last = Date.now(); void tell('/play/step'); } timer = setTimeout(tick, wait); }; tick();
    onDestroy(() => { clearTimeout(timer); es?.close(); });
    const now = $derived(all[shown - 1]), story = $derived(now ? stories[now.story] : undefined);
    const rootOf = (i: number): string | undefined => { for (let s = stories[i]; s; s = s.cause !== undefined ? stories[s.cause] : undefined) if (s.root) return s.root; return undefined; };
    // a story shows its command's flow; before the first command the one before stays
    const root = $derived.by(() => { for (let i = now?.story ?? -1; i >= 0; i--) { const r = rootOf(i); if (r && all.some((s, n) => n < shown && s.story === i && s.kind !== 'act')) return r; } return undefined; });
    // the systems outside stand in the picture where they were seen at work; as text, so that it is drawn anew only when that changes
    const work = $derived(JSON.stringify([...new Map(all.flatMap(s => {
        const after = s.kind === 'call' ? all.find(e => e.kind === 'event' && e.m['id'] === s.m['event'])?.ref : undefined, did = s.kind === 'send' ? all.find(c => c.kind === 'command' && c.story === s.story) : undefined, before = did?.ref ?? did?.like;
        return after || before ? [[`${after ?? before} ${s.title}`, { system: s.m['system'], title: s.m['title'], what: s.title, ...(after ? { after } : { before }) }] as const] : [];
    })).values()]));
    const picture: Picture | null = $derived(root ? flowPicture(g, root, { data: true, reads: true, checks: true, outside: JSON.parse(work) }) : null);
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
    $effect(() => { void picture; const c = canvas, at = mine.at(-1), from = at && (at.kind === 'list' || at.kind === 'read' || at.kind === 'call' || at.kind === 'reply' ? mine.findLast(s => s.kind === 'event') : at.kind === 'event' ? mine.findLast(s => s.kind === 'command' || s.kind === 'react') : at.kind === 'react' ? mine.findLast(s => s.kind === 'event') : undefined), held = rest && at?.kind !== 'react' && at?.kind !== 'fire' ? [...waits].filter(id => mine.some(s => s.kind === 'event' && asOf?.waiting.some(w => w.id === s.m['id'] && g.items.get(id)!.name === w.reaction))) : [],
        // at rest, the picture goes to what waits and to the event it waits for
        last = held.length ? [held[0], mine.findLast(s => s.kind === 'event' && asOf?.waiting.some(w => w.id === s.m['id']))?.ref].filter(x => x !== undefined) : [at?.ref, from?.ref].filter(x => x !== undefined); if (c && last.length) setTimeout(() => { c.show(last); }, 30); });
    const frame = $derived.by(() => { if (!rec) return null; const next = all[shown], t = next ? next.s : Infinity; let f = rec.frames[0]?.[1] ?? null; for (const [s, d] of rec.frames) if (s <= t + 30) f = d; return f; });
    const verdict = $derived(shown === all.length && all.length ? compare(g, all, standIns, roles) : null);
    const code = $derived(tab === 'browser' ? browserTest(all.slice(0, shown)) : '');
    let copied = $state(false); const copy = () => { void navigator.clipboard.writeText(code).then(() => { copied = true; setTimeout(() => { copied = false; }, 1500); }); };
    // the tray keeps step with the picture; the clock and the switches show how it is
    const asOf = $derived.by(() => { const next = all[shown]; return (next ? stages.findLast(x => x.s < next.s) : undefined) ?? (next ? stages[0] : stages.at(-1)); }), current = $derived(mode === 'live' ? stages.at(-1) : asOf);
    const ask = (m: Record<string, unknown>) => { refused = ''; playing = true; void fetch('/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) }).then(r => r.json()).then((a: { ok: boolean; why?: string }) => { refused = a.ok ? '' : a.why ?? 'The host did not do that.'; }, () => { refused = 'The lens server does not answer.'; }); };
    const rest = $derived(!all[shown] || (all[shown]!.kind === 'act' && all[shown]!.story !== now?.story));
    const waits = $derived.by(() => { const names = new Set(asOf?.waiting.map(w => w.reaction)); return new Set([...g.commands.keys()].filter(id => names.has(g.items.get(id)!.name))); });
    const event = $derived(mode === 'live' && now && (now.kind === 'event') ? now.m : null);
    const clear = () => { fresh(); tab = null; firing = null; refused = ''; refresh(); if (mode === 'live') void fetch('/log', { method: 'DELETE' }); };
</script>
<svelte:window onpagehidecapture={leave} onpageshow={leave} />
{#snippet nothing()}{/snippet}
{#snippet windows()}<nav class="windows" aria-label="In windows of their own">
    {#if outs.length}<b>In windows of their own</b>{#each outs as k (k)}<span><button onclick={() => { bring(k); }} title="Show this window">{titleOf(k)}</button><button onclick={() => { dock(k); }} aria-label="Bring back: {titleOf(k)}" title="Close the window and show it here again">✕</button></span>{/each}{/if}
    {#if was.length}<button class="again" title={was.map(titleOf).join(', ')} onclick={() => { for (const k of was) undock(k); }}>Open my {was.length === 1 ? 'window' : `${was.length} windows`} again</button><button onclick={() => { before = []; }}>Forget {was.length === 1 ? 'it' : 'them'}</button>{/if}
</nav>{/snippet}
{#snippet stage()}<nav class="cast" aria-label="On the stage">
    {#if g.p.page}{#each cast as p (p.host)}{@const away = !t && isOut(p.host)}<button class:away aria-pressed={t ? onPage?.host === p.host : side ? here.includes(p.host) : lead === p.host} title="{p.roles.join(', ')}{away ? ', in a window of their own' : ''}" onclick={() => { show(p.host); }}>{p.name}</button>{/each}{/if}
    {#each systems as s (s.name)}{@const n = waitsAt(s.name)}{@const k = `~${s.name}`}<button class="sys" class:away={isOut(k)} aria-pressed={t ? look === k && !isOut(k) : side ? here.includes(k) : lead === k} title={isOut(k) ? 'In a window of its own' : undefined} onclick={() => { show(k); }}>{s.title}{#if n}<span aria-label="{n} waiting">{n}</span>{/if}</button>{/each}
    <i></i>
    {#if !t}{#if cast.length + systems.length > 1}<button aria-pressed={side} onclick={beside}>Side by side</button>{/if}{#if !side && lead !== undefined && (g.p.page || lead.startsWith('~'))}<Out of={titleOf(lead)} text="Own window" onclick={() => { undock(lead); }} />{/if}{#if g.p.page && lead !== undefined && !lead.startsWith('~')}<button onclick={() => { again[lead] = (again[lead] ?? 0) + 1; }}>Reload</button>{/if}{#if !listed && g.p.model.contexts.some(c => c.tests.length)}<button onclick={() => { listed = true; }}>Play a test of the model</button>{/if}{/if}
</nav>{/snippet}
{#snippet host()}<div class="host">
    {#if current}<StageBar stage={current} {ask} readonly={mode !== 'live'} />{/if}
    {#each problems as p (p)}<p class="note">{p}</p>{/each}
    {#if refused}<p class="note no" role="alert">{refused}<button onclick={() => { refused = ''; }} aria-label="Close">✕</button></p>{/if}
</div>{/snippet}
{#snippet product()}<section class="product">
    {#if mode === 'live' && t}<Playing {g} {t} {at} over={!!t.outcome && caught} held={!playing} {next} again={() => { play(t!.context, t!.test); }} {back} />{:else if listed}<Tests {g} {results} {done} {play} all={() => { done = [0, g.p.model.contexts.reduce((n, c) => n + c.tests.length, 0)]; void tell('/play/all').then(() => { done = null; }); }} close={() => { listed = false; }} />{/if}
    {#if mode === 'live' && left}{@render stage()}{/if}
    {#if mode === 'live'}<div class="panes" class:side={side && !t}>
        {#if t && g.p.page}<div class="pane" class:off={look?.startsWith('~') && !isOut(look)}>{#key `${theirs} ${seen?.i ?? ''}`}<iframe src={theirs} title="The running product"></iframe>{/key}</div>
        {:else if !t}{#each here.filter(k => !k.startsWith('~')) as k (k)}{@const p = people.find(x => x.host === k)}<div class="pane" class:off={!side && lead !== k}>
            {#if side && p}<header><b>{p.name}</b><small>{p.roles.join(', ')}</small><Out of={p.name} onclick={() => { undock(k); }} />{#if here.length > 1}<button onclick={() => { close(k); }} aria-label="Close {p.name}">✕</button>{/if}</header>{/if}
            {#if g.p.page}{#key again[k]}<iframe src={pages.here(k)} name="lens-pane:{k}:{location.origin}" title={p ? `The running product, ${p.name}` : 'The running product'}></iframe>{/key}{:else}<p class="empty">This product has no page in its tarol-lens.json: play its tests, or use its API.</p>{/if}</div>{/each}{/if}
        {#each systems.filter(s => open.includes(`~${s.name}`) || look === `~${s.name}`) as s (s.name)}{@const k = `~${s.name}`}<div class="pane" class:off={isOut(k) || (t ? look !== k : !side && lead !== k)}>
            {#if side && !t}<header><b>{s.title}</b><small>outside the product</small><Out of={s.title} onclick={() => { undock(k); }} />{#if here.length > 1}<button onclick={() => { close(k); }} aria-label="Close {s.title}">✕</button>{/if}</header>{/if}
            <Undock title="{s.title} · Tarol Lens" width={480} height={760} bind:this={parts[k]} bind:undocked={out[k]} away={nothing} onblocked={blocked}>{#snippet children(alone)}<div class="piece" class:live={alone}><Outside system={s} state={outside.find(x => x.name === s.name)} tell={(path, body) => { playing = true; void tell(path, body); }} /></div>{/snippet}</Undock></div>{/each}
    </div>{:else if frame}<img src={frame} alt="The product at this step" />{/if}</section>{/snippet}
{#snippet scene(alone: boolean)}<div class="piece" class:live={alone}><div class="scene">
    {#snippet more()}{#if !alone}<Out of="Picture" onclick={() => { undock('picture'); }} />{/if}{/snippet}
    {#if picture}<Canvas bind:this={canvas} {picture} {more} onpick={c => { if (c?.kind === 'sys') show(`~${c.id.slice(4)}`); else if (c?.ref) go(c.ref); }} glow={new Set(lit.keys())} hot={now?.ref ?? null} readable={0.5}>{#snippet node(c, far)}<NodeCard c={dress(c)} {far} mark={lit.get(c.id)?.refused ? 'refused' : lit.get(c.id)?.ok ? 'ok' : waits.has(c.id) ? 'waits' : undefined} />{/snippet}</Canvas>
    {:else}<p class="empty">Use the product{left && !alone ? ' on the left' : ''}. What it does shows here.</p>{#if !alone}<div class="tools">{@render more()}</div>{/if}{/if}
    {#if now}{#key now.key}<div class="say {now.kind}"><b>{now.title}</b><span>{now.sub}</span>{#if now.ms}<time>{now.ms < 10 ? now.ms.toFixed(1) : Math.round(now.ms)} ms</time>{/if}
        {#if event && (!playing || shown === all.length)}<span class="fires"><button onclick={() => { ask({ what: 'again', event: event['id'] }); }}>Deliver again</button><button onclick={() => { firing = event; if (!alone) tab = null; }}>As if …</button></span>{/if}
        {#if mode === 'live' && now.kind === 'call' && outside.some(s => s.calls.some(c => c.waits && c.n === now.m['call']))}<span class="fires"><button onclick={() => { show(`~${now.m['system']}`); }}>Answer it</button></span>{/if}</div>{/key}{/if}
    {#if firing}{#key firing['id']}<Fire event={firing} title={String(firing['type']).split(/[.+]/).at(-1)!} texts={Object.fromEntries(g.events.get(eventId(g.p.model.contexts, firing['type']))?.e.fields.filter(f => isTextType(f.type)).map(f => [f.name, f.type.optional === true]) ?? [])} places={placesSeen(g, all, firing)} {ask} close={() => { firing = null; }} />{/key}{/if}
</div>{#if alone}{@render details()}{/if}</div>{/snippet}
{#if mode === 'none'}<p class="empty">{g.p.title} doesn’t run here. Start it beside its model with <code>tarol-lens live</code>.</p>
{:else}<div class="live whole">
    {#if (outs.length || was.length) && (left || right)}{@render windows()}{/if}
    {#if mode === 'live' && !left}{@render stage()}{/if}
    {#if !right}{@render host()}{/if}
    <div class="middle" bind:clientWidth={room}>
        {#if !left && !right}{@render windows()}{/if}
        <div class="split" hidden={!left && !right}><SplitPane label="Size of the product" direction={low ? 'column' : 'row'} stackBelow={0} min={15} max={85} bind:size={() => sizes[split]!, v => { sizes[split] = v; }} only={!left ? 'end' : !right ? 'start' : undefined} onresized={resized} start={product}>
            {#snippet end()}<section class="behind">{#if right}{@render host()}{/if}<div class="split" bind:clientWidth={space}><SplitPane label="Size of the picture" direction={inner === 'above' ? 'column' : 'row'} stackBelow={0} min={20} max={90} bind:size={() => sizes[inner]!, v => { sizes[inner] = v; }} only={out['picture'] && !tab ? 'end' : out['waiting'] || !asOf ? 'start' : undefined} onresized={resized}>
                {#snippet start()}<div class="easel" class:text={out['picture']}>
                    <Undock title="Picture · Tarol Lens" width={1400} height={900} bind:this={parts['picture']} bind:undocked={out['picture']} away={nothing} onblocked={blocked}>{#snippet children(alone)}{@render scene(alone)}{/snippet}</Undock>
                    {#if tab === 'model'}<Scenario {g} context={contextOf(g, all.slice(0, shown))} made={name => modelTest(g, all.slice(0, shown), roles, name, mode === 'live' ? t : undefined)} live={mode === 'live'} {play} close={() => { tab = null; }} />
                    {:else if tab}<div class="made"><header><b>As a browser test</b><button onclick={copy}>{copied ? 'Copied' : 'Copy'}</button><button onclick={() => { tab = null; }} aria-label="Close">✕</button></header><pre>{code}</pre></div>{/if}
                </div>{/snippet}
                {#snippet end()}<Undock title="Waiting · Tarol Lens" width={340} height={720} bind:this={parts['waiting']} bind:undocked={out['waiting']} away={nothing} onblocked={blocked}>{#snippet children(alone)}<div class="piece" class:live={alone}>{#if asOf}<Tray stage={asOf} {ask} readonly={mode !== 'live'} undock={alone ? undefined : () => { undock('waiting'); }} />{/if}</div>{/snippet}</Undock>{/snippet}
            </SplitPane></div></section>{/snippet}
        </SplitPane></div>
    </div>
    <footer>
        <div class="ctl"><button class="go" onclick={() => { if (!playing || goes) playing = !playing; else { shown = 0; playing = true; } }} aria-label={playing && goes ? 'Pause' : 'Play'}><svg viewBox="0 0 20 20" width="18" height="18">{#if playing && goes}<rect x="4" y="3" width="4" height="14" /><rect x="12" y="3" width="4" height="14" />{:else}<path d="M5 3l12 7-12 7z" />{/if}</svg></button>
            <select aria-label="Speed" bind:value={speed}><option value={0.5}>½×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option></select>
            {#if mode === 'live'}<button onclick={clear}>Clear</button>{:else}<span class="tag">Recording of a real run</span>{/if}
            <button class:on={tab === 'model'} disabled={!shown} onclick={() => { tab = tab === 'model' ? null : 'model'; }}>Model test</button><button class:on={tab === 'browser'} disabled={!shown} onclick={() => { tab = tab === 'browser' ? null : 'browser'; }}>Browser test</button>{#if !out['timeline']}<Out of="Timeline" text="Timeline" onclick={() => { undock('timeline'); }} />{/if}
            {#if verdict?.told.length}<span class="left" title={verdict.told.join('\n')}>Only the product says: {verdict.told[0]}{verdict.told.length > 1 ? ' …' : ''}</span>{/if}
            {#if verdict?.left.length}<span class="left" title={verdict.left.join('\n')}>{verdict.left.length} change{verdict.left.length > 1 ? 's' : ''} not compared. {verdict.left[0]}{verdict.left.length > 1 ? ' …' : ''}</span>{/if}
                {#if verdict?.of}<span class="agree" class:no={verdict.differs.length} title={verdict.differs.join('\n')}>{verdict.differs.length ? verdict.differs[0] : `Product and model agree: ${verdict.same} of ${verdict.of}`}</span>{/if}</div>
        <Undock title="Timeline · Tarol Lens" width={1500} height={340} bind:this={parts['timeline']} bind:undocked={out['timeline']} away={nothing} onblocked={blocked}>{#snippet children(alone)}<div class="piece line" class:live={alone}><Lanes {all} {stories} {shown} {names} pick={i => { shown = i; playing = false; }} /></div>{/snippet}</Undock>
    </footer>
</div>{/if}
