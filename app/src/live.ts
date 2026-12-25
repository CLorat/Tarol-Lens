// What a running product says (the browser's agent, the host's probe), read as steps of the model.
import { spaced, type Graph } from './model';
import { World, Time, type StandIns, type Value } from './interp';
export interface Msg { n: number; s: number; t: string; at: number | string; [k: string]: any }
export type StepKind = 'act' | 'ask' | 'command' | 'refused' | 'event' | 'fire' | 'react' | 'list' | 'read' | 'check' | 'odd';
export interface Step { key: string; when: number; s: number; kind: StepKind; ref?: string; title: string; sub?: string; values?: Record<string, string>; rule?: string; ms?: number; story: number; m: Msg; /** The change (its span's number) that recorded this event. */ of?: number; /** The step of the test that plays. */ i?: number }
/** A test of the model that plays on the product, as the player tells it. */
export interface Played { i: number; ok: boolean; how: string; why?: string; page?: { user: string; roles: string[]; aggregate: string; id?: string } }
export interface Playing { test: string; context: string; people: Record<string, string[]>; doing: number; steps: Played[]; outcome?: 'passed' | 'failed' | 'unplayable'; why?: string }
export interface Story { id: number; title: string; root?: string; cause?: number }
/** Work the host's outbox holds, as the probe tells it. */
export interface Waiting { id: string; reaction: string; type: string; stream: string; who: string; dueAt: string; timer: boolean; attempts: number; error: string | null; retryAt: string | null; asked: boolean; running: boolean; behind: boolean }
export interface Stage extends Msg { clock: { running: boolean; now: string | null; ahead: number }; work: 'held' | 'runs'; lists: 'held' | 'run'; behind: number; waiting: Waiting[]; others: number }
/** The two largest units of a time that goes by: 23 h 58 min. */
export const gap = (ms: number): string => { const m = Math.max(0, Math.round(ms / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), r = m % 60; return [d && `${d} d`, h && `${h} h`, !d && r && `${r} min`].filter(Boolean).join(' ') || 'less than a minute'; };
export const nameOf = (type: string) => type.split(/[.+]/).at(-1)!;
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
export const show = (v: unknown): string => v === null || v === undefined || v === '' ? '–' : typeof v === 'string' ? /^\d{4}-\d\d-\d\dT/.test(v) ? v.slice(0, 16).replace('T', ' ') : /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v) ? '…' + v.slice(-6) : v : Array.isArray(v) ? v.length ? v.map(show).join(', ') : '–' : typeof v === 'object' ? Object.values(v).map(show).join(' · ') : String(v);
const values = (o: Record<string, unknown> | null | undefined) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, show(v)]));

export class Reader {
    steps: Step[] = []; stories: Story[] = []; stages: Stage[] = []; problems: string[] = []; playing: Playing | undefined;
    private byName = new Map<string, string>(); private lists = new Map<string, string>(); private traces = new Map<string, number>(); private seenEvents = new Map<string, number>(); private acts = new Map<number, number>();
    private loose: Msg[] = []; private open: Story | undefined; private asked = new Map<string, Msg>(); private wrote = new Set<string>(); private clicked = new Map<string, number>(); private ran = new Set<string>();
    constructor(readonly g: Graph, readonly routes: [string, string, string][]) {
        for (const [id, i] of g.items) if (/^(cmd|list|view):/.test(id)) { this.byName.set(i.name, id); if (id.startsWith('list:')) this.lists.set(kebab(i.name), id); }
    }
    /** The model's name of a request, by the model's routes. */
    private route(method: string, path: string) {
        // a host may map the model's routes below a group: the longest end of the path that is one, with the fewest parameters
        const p = path.split('/').slice(1), parts = (r: string) => r.split('/').slice(1);
        const hit = this.routes.filter(([m, r]) => { const q = parts(r), off = p.length - q.length; return m === method && off >= 0 && q.every((x, i) => x.startsWith('{') || x === p[off + i]); }).sort((a, b) => parts(b[1]).length - parts(a[1]).length || a[1].split('{').length - b[1].split('{').length)[0];
        return hit && this.byName.get(hit[2]);
    }
    private story(title: string, x: Partial<Story> = {}) { const s: Story = { id: this.stories.length, title, ...x }; this.stories.push(s); return s; }
    private put(s: Omit<Step, 'key' | 's'>) { this.steps.push({ ...s, key: `${s.m.n}.${this.steps.length}`, s: s.m.s, ...(this.playing ? { i: this.playing.doing } : {}) }); }
    private eventId(type: string) { const [ctx, rest] = [type.slice(0, type.lastIndexOf('.', type.indexOf('+'))), type.slice(type.lastIndexOf('.', type.indexOf('+')) + 1)]; return `evt:${ctx}.${rest.replaceAll('+', '.')}`; }

    add(m: Msg) {
        if (m.t === 'act') {
            if (!this.open || this.open.root) this.open = this.story('');
            this.acts.set(m['act'], this.open.id);
            const what = m['what'] === 'fill' ? `types “${m['value']}”` : m['what'] === 'select' ? `chooses “${m['value']}”` : 'clicks';
            this.put({ when: +m.at, kind: 'act', title: m['what'] === 'fill' ? `${m['name']}: ${m['value']}` : m['name'], sub: `${what}${m['dialog'] ? ` in “${m['dialog']}”` : ''}`, story: this.open.id, m });
        } else if (m.t === 'test') this.test(m);
        else if (m.t === 'state') this.stages.push(m as Stage);
        else if (m.t === 'problem') this.problems.push(m['what']);
        else if (m.t === 'lens') this.lens(m);
        else if (m.t === 'refusal') { this.put({ when: +m.at, kind: 'odd', title: 'The host did not do that', sub: m['why'], story: this.story('Asked by the lens').id, m }); this.open = undefined; }
        else if (m.t === 'fire') {
            const from = this.steps[this.seenEvents.get(m['origin']) ?? -1], id = this.eventId(m['type']), again = m['how'] === 'again';
            const root = from && this.rootOf(from.story), s = this.story(again ? 'Delivered again' : 'As if', { ...(from ? { cause: from.story } : {}), ...(root ? { root } : {}) }); this.open = undefined;
            this.seenEvents.set(m['id'], this.steps.length);
            this.put({ when: +m.at, kind: 'fire', ref: id, title: nameOf(m['type']), sub: again ? 'the same event goes to its reactions a second time' : 'as if it had happened: it is not recorded, what follows is', values: values(m['data']), story: s.id, m });
        } else if (m.t === 'fired') {
            // what a fired event's reaction recorded is a change like any other and is there already; this says the rest
            const from = this.steps[this.seenEvents.get(m['id']) ?? -1], ref = this.byName.get(m['reaction'] ?? ''), story = from?.story ?? this.story('Fired').id, o = m['outcome'] as string;
            if (o === 'committed') return;
            this.put({ when: +m.at, kind: o === 'refused' || o === 'failed' ? 'refused' : o === 'nobody' ? 'odd' : 'react', ...(ref ? { ref } : {}), title: m['reaction'] ?? 'Nobody reacts to it', sub: o === 'replayed' ? 'knows this event already: nothing happens twice' : o === 'nothing' ? 'changes nothing' : o === 'nobody' ? 'no reaction asks for this event' : `${o}: ${m['why']}`, story, m });
        } else if (m.t === 'request') {
            const ref = this.route(m['method'], m['path']); this.asked.set(m['trace'], m);
            if (m['method'] === 'GET') return;
            const story = this.acts.get(m['act']) ?? (this.open ??= this.story('')).id, s = this.stories[story]!; this.traces.set(m['trace'], story);
            if (ref) { s.root ??= ref; s.title ||= this.g.items.get(ref)!.name; }
            const body = m['body']?.input && typeof m['body'].input === 'object' ? m['body'].input : m['body'];
            this.put({ when: +m.at, kind: 'ask', ...(ref ? { ref } : {}), title: `${m['method']} ${m['path'].replace(/[0-9a-f-]{30,}/g, '…')}`, sub: m['by'] ? `${m['by']} asks the host` : 'the page asks the host', values: values(body), story, m });
        } else if (m.t === 'response') {
            const q = this.asked.get(m['trace']), ref = this.route(m['method'], m['path']), story = this.traces.get(m['trace']) ?? this.acts.get(m['act']);
            if (story === undefined) return;
            if (m['status'] >= 400) {
                if (m['method'] === 'GET') { this.put({ when: +m.at, kind: 'odd', ...(ref ? { ref } : {}), title: `${m['status']} ${ref ? this.g.items.get(ref)!.name : m['path'].replace(/^\/api/, '').replace(/[0-9a-f-]{30,}/g, '…')}`, sub: m['code'] ?? 'the page could not read it', story, m }); return; }
                const c = ref && this.g.commands.get(ref), code = String(m['code'] ?? m['status']), name = code.split('.').at(-1)!;
                const guard = c && c.x.guards.find(x => x.error.name === name), err = c ? c.c.errors.find(e => e.name === name) : undefined;
                this.put({ when: +m.at, kind: 'refused', ...(ref ? { ref } : {}), title: err?.labels['en'] ?? code, sub: guard ? `refused by “${spaced(guard.name)}”` : `refused: ${code}`, ...(guard ? { rule: `g:${guard.name}` } : {}), story, m });
            } else if (m['method'] === 'GET' && this.wrote.size && ref && q) this.put({ when: +m.at, kind: 'read', ref, title: this.g.items.get(ref)!.name, sub: q['by'] ? `${q['by']} reads${m['rows'] !== undefined ? ` ${m['rows']} row${m['rows'] === 1 ? '' : 's'}` : ' it'}` : m['rows'] !== undefined ? `the page shows ${m['rows']} row${m['rows'] === 1 ? '' : 's'}` : 'the page shows it', ms: m['ms'], story, m });
        } else if (m.t === 'event') this.loose.push(m);
        else if (m.t === 'span' && m['tags']['tarol.change']) {
            const ref = this.byName.get(m['tags']['tarol.change']), mine = this.loose; this.loose = []; if (!ref) return;
            const cause = mine.map(e => this.seenEvents.get(e['causation'])).find(x => x !== undefined);
            const click = this.clicked.get(`${mine[0]?.['causation']} ${this.g.items.get(ref)!.name}`);
            let story = this.traces.get(m['trace']);
            if (story === undefined) {
                if (cause === undefined && !mine.length) return; // a reaction that changed nothing
                const from = cause === undefined ? undefined : this.steps[cause]!; story = from?.story ?? this.story(this.g.items.get(ref)!.name, { root: ref }).id;
                if (click !== undefined) story = click;
                else if (from && +m.at - from.when > 1500) story = this.story(this.g.items.get(ref)!.name, { cause: from.story, ...(this.stories[from.story]!.root ? { root: this.stories[from.story]!.root! } : {}) }).id;
            }
            const refused = m['tags']['tarol.outcome'] !== 'committed', why = cause !== undefined ? `${click !== undefined ? 'let go' : 'by itself'}, because of ${this.steps[cause]!.title}` : mine[0] ? `by ${String(mine[0]['who']).replace(/^User:/, '')}` : refused ? 'is refused' : 'changes nothing';
            // a reaction can start before the span of the change that caused it has closed: it still comes after every event of that change
            const causeOf = cause !== undefined ? this.steps[cause]!.of : undefined, when = Math.max(+m.at, ...this.steps.filter(x => x.kind === 'event' && causeOf !== undefined && x.of === causeOf).map(x => x.when + .005));
            if (cause !== undefined) this.ran.add(`${mine[0]!['causation']} ${this.g.items.get(ref)!.name}`);
            this.put({ when, kind: cause !== undefined ? 'react' : 'command', ref, title: this.g.items.get(ref)!.name, sub: why, ms: m['ms'], story, m });
            mine.forEach((e, i) => {
                const id = this.eventId(e['type']), ev = this.g.events.get(id); this.seenEvents.set(e['id'], this.steps.length);
                this.put({ of: m.n, when: when + m['ms'] + (i + 1) / 100, kind: 'event', ref: id, title: this.g.items.get(id)?.name ?? e['type'], sub: `${ev?.a.name ?? ''} …${e['stream'].slice(-6)}`, values: { ...values(e['data']), ...(ev?.e.to ? { '@to': ev.e.to } : {}) }, story: story!, m: e });
                this.wrote.add(e['stream']);
            });
        } else if (m.t === 'span' && m['tags']['tarol.reaction']) {
            const name = m['tags']['tarol.reaction'] as string, event = m['tags']['messaging.message.id'] as string, key = `${event} ${name}`, verdict = m['tags']['tarol.verdict']; if (this.ran.has(key) && verdict === 'Done') return;
            const ref = this.byName.get(name), from = this.steps[this.seenEvents.get(event) ?? -1], story = this.clicked.get(key) ?? this.story(name, from ? { cause: from.story } : {}).id, attempt = +m['tags']['tarol.attempt'];
            this.put({ when: +m.at + m['ms'], kind: verdict === 'Done' ? 'react' : 'refused', ...(ref ? { ref } : {}), title: name, sub: verdict === 'Done' ? `after ${from?.title ?? 'an event'}, changes nothing` : `${m['why'] ?? verdict}${verdict === 'Retry' ? `: attempt ${attempt} failed, it waits to be tried again` : ': given up'}`, ms: m['ms'], story, m });
        } else if (m.t === 'span' && m['tags']['tarol.projection'] && +m['tags']['tarol.rows'] > 0) {
            const ref = this.lists.get(m['tags']['tarol.projection']), last = this.steps.findLast(x => x.kind === 'event'); if (!ref || !last) return;
            this.put({ when: Math.max(+m.at + m['ms'], last.when + .5), kind: 'list', ref, title: this.g.items.get(ref)!.name, sub: `${m['tags']['tarol.rows']} row${m['tags']['tarol.rows'] === '1' ? '' : 's'} written`, ms: m['ms'], story: last.story, m });
        }
    }
    private test(m: Msg) {
        if (m['what'] === 'begin') { this.playing = { test: m['test'], context: m['context'], people: m['people'], doing: 0, steps: [] }; this.open = undefined; return; }
        const p = this.playing; if (!p) return;
        if (m['what'] === 'doing') { p.doing = m['i']; const s = this.stepsOf(p)[p.doing]; if (s?.kind === 'given' || s?.kind === 'when') this.open = this.story(''); }
        else if (m['what'] === 'end') { p.outcome = m['outcome']; if (m['why']) p.why = m['why']; }
        else if (m['what'] === 'step') {
            const d = m as unknown as Played, s = this.stepsOf(p)[d.i]!, story = this.steps.at(-1)?.story ?? this.story('').id; p.steps.push(d); // the picture stays where it is
            if (d.ok && (s.kind === 'given' || s.kind === 'when')) return; // its request, change and events are there already
            this.put({ when: +m.at, kind: d.ok ? 'check' : 'refused', title: this.g.stepText(`test:${p.context}.${p.test}`)[d.i] ?? s.kind, sub: (d.ok ? d.how : d.why!).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, x => '…' + x.slice(-6)), story, m });
        }
    }
    private stepsOf(p: Playing) { return this.g.p.model.contexts.find(c => c.name === p.context)!.tests.find(t => t.name === p.test)!.steps; }
    private rootOf(i: number): string | undefined { for (let s: Story | undefined = this.stories[i]; s; s = s.cause !== undefined ? this.stories[s.cause] : undefined) if (s.root) return s.root; return undefined; }
    /** What was done in the lens itself: it belongs to what happened, like a click in the product. */
    private lens(m: Msg) {
        const what = m['what'] as string, on = m['hold'] === true, act = (title: string, sub: string, x: Partial<Story> = {}) => { const s = this.story(title, x); this.put({ when: +m.at, kind: 'act', title, sub, story: s.id, m }); this.open = undefined; return s.id; };
        if (what === 'time') { const h = m['ms'] / 36e5; act(h === 1 ? 'An hour passes' : Number.isInteger(h) && h < 48 ? `${h} hours pass` : `${gap(m['ms'])} pass`, 'the clock is moved on'); }
        else if (what === 'run') {
            const from = this.steps[this.seenEvents.get(m['event']) ?? -1], root = from && this.rootOf(from.story);
            this.clicked.set(`${m['event']} ${m['reaction']}`, act(m['reaction'], `let go${from ? `: it waited since ${from.title}` : ''}`, { ...(from ? { cause: from.story } : {}), ...(root ? { root } : {}) }));
        } else if (what === 'run-all') act('Run what is due', 'and what follows from it, until nothing is due');
        else if (what === 'work') act(on ? 'Workers wait' : 'Workers run', on ? 'reactions and timers wait for a click' : 'reactions and timers run by themselves');
        else if (what === 'clock') act(m['run'] ? 'Time runs' : 'Time stands still', 'the host’s clock');
        else if (what === 'lists') act(on ? 'Lists stand still' : 'Lists follow', on ? 'pages show what the lists knew' : 'lists follow the events again');
        else if (what === 'update-lists') act('Lists catch up', 'with everything that was recorded');
        // again and as-if: the host tells what it fired
    }
}

// ---- the same steps in the model's interpreter: do product and model agree? ----
export interface Verdict { same: number; of: number; differs: string[] }
/** The values of an "as if" event that differ from the event it copies. */
const changed = (was: Record<string, unknown>, is: Record<string, unknown>) => Object.entries(is).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k]));
export function compare(g: Graph, steps: Step[], standIns: StandIns): Verdict {
    const w = new World(g.p.model, standIns), ids = new Map<string, string>(), out: Verdict = { same: 0, of: 0, differs: [] }; let who = 'someone';
    const time = (s: Step) => { const e = steps.find(x => x.of === s.m.n); return e ? Date.parse(String(e.m.at)) : s.m['now'] ? Date.parse(s.m['now']) : w.now; };
    const agree = (a: Value | undefined, b: unknown): boolean => a instanceof Time ? typeof b === 'string' && Math.abs(Date.parse(b) - a.ms) < 2000 : typeof b === 'string' && ids.has(b) ? ids.get(b) === a : Array.isArray(a) && Array.isArray(b) ? a.length === b.length : (a === null || a === undefined) ? b === null || b === undefined : typeof a === 'object' ? true : String(a) === String(b);
    for (const s of steps) {
        // a second delivery is the framework's promise, not the model's; a reaction the model doesn't name can't be compared
        if (s.kind !== 'command' && s.kind !== 'react' || !g.commands.has(s.ref ?? '') || s.m['how'] === 'again') continue;
        const { c, x } = g.commands.get(s.ref!)!, real = steps.filter(e => e.of === s.m.n), at = time(s); w.now = at;
        const ask = steps.findLast(a => a.kind === 'ask' && a.ref === s.ref && a.when <= s.when + 5), refusal = steps.find(a => a.kind === 'refused' && a.story === s.story && a.ref === s.ref);
        if (real[0] && s.kind === 'command') who = String(real[0].m['who']).replace(/^\w+:/, '');
        const fired = steps.find(f => f.kind === 'fire' && f.m['how'] === 'as-if' && f.m['id'] === (real[0]?.m['causation'] ?? s.m['id']));
        if (fired) { const origin = steps.find(e => e.kind === 'event' && e.m['id'] === fired.m['origin']), was = origin && w.facts.findLast(f => f.event === origin.title && f.stream === ids.get(origin.m['stream'])); if (was) w.asIf(was, Object.fromEntries(changed(origin.m['data'], fired.m['data']))as Record<string, Value>); }
        out.of += Math.max(1, real.length);
        try {
            const body = (ask?.m['body']?.input ?? ask?.m['body'] ?? {}) as Record<string, Value>, target = real[0] ? ids.get(real[0].m['stream']) : ids.get(/[0-9a-f-]{36}/.exec(ask?.m['path'] ?? '')?.[0] ?? '');
            const run = s.kind === 'react' ? w.next(x.name) : w.exec(c.name, x.name, Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === 'string' && ids.has(v) ? ids.get(v)! : v])), { user: who, ...(target ? { target } : {}) });
            if (refusal || !real.length) { if (run?.error && (!refusal || run.error.name === String(refusal.m['code']).split('.').at(-1))) out.same++; else if (!run?.facts.length && !refusal) out.same++; else out.differs.push(`${x.name}: the product refuses (${refusal?.m['code'] ?? 'nothing recorded'}), the model ${run?.error ? `says ${run.error.name}` : 'allows it'}`); continue; }
            if (run?.target) ids.set(real[0]!.m['stream'], run.target);
            for (const e of real) {
                const f = run?.facts.find(y => y.event === e.title); if (!f) { out.differs.push(`${x.name}: the model does not record ${e.title}${run?.error ? ` (${run.error.name})` : ''}`); continue; }
                const bad = Object.entries(e.m['data'] as Record<string, unknown>).filter(([k, v]) => !agree(f.data[k], v));
                if (bad.length) out.differs.push(`${e.title}: ${bad.map(([k, v]) => `${k} is ${show(v)}, the model says ${String(f.data[k] ?? '–')}`).join('; ')}`); else out.same++;
            }
        } catch (e) { out.differs.push(`${x.name}: ${(e as Error).message}`); }
    }
    return out;
}

// ---- what was done, as tests ----
const lit = (v: unknown, enums: Set<string>): string => typeof v === 'string' ? enums.has(v) ? v : JSON.stringify(v) : String(v);
/** A test of the model: the commands with what they were given, what was recorded, what followed. */
export function modelTest(g: Graph, steps: Step[], name = 'Recorded'): string {
    const out: string[] = [], bound = new Map<string, string>(), enums = new Set(g.p.model.contexts.flatMap(c => c.enums.flatMap(e => e.members.map(m => m.name)))); let who = 'someone', before = 0, first = 0, ran = false;
    // Tarol writes times to the minute: what counts is the time that went by, so a started minute counts whole and a few seconds count as none.
    const minute = (at: number) => { first ||= at; const gone = at - first; return new Date(Math.floor(first / 6e4) * 6e4 + (gone < 6e4 ? 0 : Math.ceil(gone / 6e4) * 6e4)).toISOString().slice(0, 16); };
    const of = (s: Step) => steps.filter(e => e.of === s.m.n), fired = new Set(steps.filter(s => s.kind === 'fire' && s.m['how'] === 'as-if').map(s => s.m['id']));
    const emits = (e: Step) => { const ev = g.events.get(e.ref!)!, d = Object.entries(e.m['data'] as Record<string, unknown>).filter(([, v]) => v !== null && !(typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)) && !Array.isArray(v) && typeof v !== 'object' && !(typeof v === 'string' && /^[0-9a-f]{8}-/.test(v) && !bound.has(v))); return `  then emits ${ev.entity ? ev.entity + '.' : ''}${e.title}${d.length ? ` { ${d.map(([k, v]) => `${k} <- ${typeof v === 'string' && bound.has(v) ? bound.get(v) : lit(v, enums)}`).join('  ')} }` : ''}`; };
    for (const s of steps) {
        if (s.kind === 'fire') { out.push(`  // Here ${s.title} ${s.m['how'] === 'again' ? 'was delivered a second time' : `was fired as if it had happened (${JSON.stringify(s.m['data'])})`}: the language can't say that yet.`); continue; }
        if (s.kind !== 'command' && s.kind !== 'react' || !g.commands.has(s.ref ?? '') || s.m.t === 'fired' || fired.has(of(s)[0]?.m['causation'])) continue;
        const { x, a } = g.commands.get(s.ref!)!, real = of(s), at = real[0] ? Date.parse(String(real[0].m.at)) : Date.parse(s.m['now'] ?? '') || before, skipped = before && at - before > 30 * 6e4;
        // one "then reactions" runs everything that is due, however many clicks it took
        if (s.kind === 'react') { if (skipped) { const h = Math.round((at - before) / 36e5); out.push(`  later ${h % 24 ? `${h} h` : `${h / 24} d`}`); } else if (!ran) out.push('  then reactions'); ran = true; real.slice(0, 2).forEach(e => out.push(emits(e))); before = at; continue; }
        ran = false;
        const ask = steps.findLast(q => q.kind === 'ask' && q.ref === s.ref && q.when <= s.when + 5), refusal = steps.find(q => q.kind === 'refused' && q.story === s.story), body = (ask?.m['body']?.input ?? ask?.m['body'] ?? {}) as Record<string, unknown>;
        if (real[0] && s.kind === 'command') who = String(real[0].m['who']).replace(/^\w+:/, '');
        const given = Object.entries(body).filter(([k, v]) => v !== null && x.inputs.some(i => i.name === k) && typeof v !== 'object'), stream = real[0]?.m['stream'] ?? /[0-9a-f-]{36}/.exec(ask?.m['path'] ?? '')?.[0];
        const binds = x.kind === 'create' && real.length ? a.name[0]!.toLowerCase() + a.name.slice(1) + (bound.size || '') : undefined, on = stream && bound.get(stream);
        out.push(`  ${refusal ? 'when' : 'given'} ${x.name}${given.length ? ` { ${given.map(([k, v]) => `${k} <- ${typeof v === 'string' && bound.has(v) ? bound.get(v) : lit(v, enums)}`).join('  ')} }` : ''}${on ? ` on ${on}` : ''} by ${/^[a-z]\w*$/i.test(who) ? who : JSON.stringify(who)} at ${minute(at)}${binds ? ` -> ${binds}` : ''}`);
        if (binds && stream) bound.set(stream, binds);
        if (refusal) out.push(`  then error ${String(refusal.m['code']).split('.').at(-1)}`); else real.filter(e => !/Due$/.test(e.title)).slice(0, 2).forEach(e => out.push(emits(e)));
        before = at;
    }
    return `/// Recorded from the running product.\ntest ${name} {\n${out.join('\n')}\n}\n`;
}
/** The same as a browser test: what the person did, and what the host has to have recorded by then. */
export function browserTest(steps: Step[], name = 'recorded'): string {
    const q = (s: unknown) => JSON.stringify(s), out: string[] = []; let acts: string[] = [], stale = false;
    const lens = (line: string) => { out.push(...acts, `  await lens.${line};`); acts = []; stale = true; };
    for (const s of steps) {
        const m = s.m;
        if (m.t === 'lens') { const w = m['what'] as string;
            lens(w === 'time' ? `later(${+(m['ms'] / 36e5).toFixed(4)})` : w === 'run' ? `run(${q(m['reaction'])})` : w === 'run-all' ? 'runAll()' : w === 'work' ? `holdWork(${m['hold']})` : w === 'clock' ? `runClock(${m['run']})` : w === 'lists' ? `holdLists(${m['hold']})` : 'updateLists()');
        } else if (s.kind === 'fire') { const was = steps.find(e => e.kind === 'event' && e.m['id'] === m['origin']); lens(m['how'] === 'again' ? `again(${q(s.title)})` : `asIf(${q(s.title)}, ${q(Object.fromEntries(changed(was?.m['data'] ?? {}, m['data'])))})`); }
        else if (m.t === 'fired') out.push(`  await lens.answered(${q(m['reaction'])}, ${q(m['outcome'])});`);
        else if (s.kind === 'act') {
            if (stale && !acts.length) { out.push('  await lens.reload(page); // a person comes back later'); stale = false; }
            const at = `${m['dialog'] ? `page.getByRole('dialog', { name: ${q(m['dialog'])} })` : 'page'}.getByRole(${q(m['role'])}, { name: ${q(m['name'])}, exact: true })`; acts.push(`  await ${at}.${m['what'] === 'fill' ? `fill(${q(m['value'])})` : m['what'] === 'select' ? `selectOption({ label: ${q(m['value'])} })` : 'click()'};`);
        } else if (s.kind === 'event') { out.push(...acts, `  await lens.recorded(${q(s.title)});`); acts = []; }
        else if (s.kind === 'refused' && m.t === 'response') { out.push(...acts, `  await lens.refused(${q(String(m['code']))});`); acts = []; }
    }
    return `import { test } from './lens';\n\ntest(${q(name)}, async ({ page, lens }) => {\n  await page.goto('/?as=ada:rider#/rentals');\n${out.join('\n')}\n});\n`;
}
