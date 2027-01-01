// What a running product says (the browser's agent, the host's probe), read as steps of the model.
import { nameFor, spaced, type Graph } from './model';
import { World, Time, NeedsCode, type Run, type StandIns, type Value } from './interp';
import { Formatted, emptyText, isText, marks, paragraphsOf, plainOf, problemAt, textJson, textProblem } from './texts';
import type { AggregateIR, CommandIR } from '../../../Tarol-Language/packages/language/src/ir.js';
export interface Msg { n: number; s: number; t: string; at: number | string; [k: string]: any }
export type StepKind = 'act' | 'ask' | 'command' | 'refused' | 'event' | 'fire' | 'react' | 'list' | 'read' | 'check' | 'call' | 'reply' | 'send' | 'odd';
export interface Step { key: string; when: number; s: number; kind: StepKind; ref?: string; title: string; sub?: string; values?: Record<string, string>; rule?: string; ms?: number; story: number; m: Msg; /** The change (its span's number) that recorded this event. */ of?: number; /** The step of the test that plays. */ i?: number;
    /** Whose line it stands on: a person's name, `~payments` for an outside system, or one of these. */ lane: string; /** A change the model doesn't name: its command that records the same. */ like?: string; /** A reaction that was let go by a click of its own. */ alone?: boolean }
export const product = '~the product', lens = '~the lens', page = '~the page';
/** A test of the model that plays on the product, as the player tells it. */
export interface Played { i: number; ok: boolean; how: string; why?: string; page?: { user: string; roles: string[]; aggregate: string; id?: string } }
export interface Playing { test: string; context: string; people: Record<string, string[]>; doing: number; steps: Played[]; outcome?: 'passed' | 'failed' | 'unplayable'; why?: string; /** When it was over: what came before is the test's, and what it named. */ over?: number; names?: Record<string, string> }
export interface Story { id: number; title: string; root?: string; cause?: number }
/** Work the host's outbox holds, as the probe tells it. */
export interface Waiting { id: string; reaction: string; type: string; stream: string; who: string; dueAt: string; timer: boolean; attempts: number; error: string | null; retryAt: string | null; asked: boolean; running: boolean; behind: boolean }
/** An outside system's pane, as the lens' server tells it. */
export interface System { name: string; always: string | null; calls: { n: number; what: string; method: string; path: string; body: unknown; answers: string[]; waits: boolean; answer?: string }[]; sent: { n: number; what: string; id: string; data: unknown; /** The call it is about. */ call?: number; answer?: string; ok?: boolean }[] }
export interface Stage extends Msg { clock: { running: boolean; now: string | null; ahead: number }; work: 'held' | 'runs'; lists: 'held' | 'run'; behind: number; waiting: Waiting[]; others: number }
/** The two largest units of a time that goes by: 23 h 58 min. */
export const gap = (ms: number): string => { const m = Math.max(0, Math.round(ms / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), r = m % 60; return [d && `${d} d`, h && `${h} h`, !d && r && `${r} min`].filter(Boolean).join(' ') || 'less than a minute'; };
export const nameOf = (type: string) => type.split(/[.+]/).at(-1)!;
/** effect:collect-payment → collect-payment: what goes out has its kind in front of its name. */
export const workName = (reaction: string) => reaction.replace(/^(effect|publish):/, '');
/** User:ada → ada, Service:webhook:payments → payments, System:Reactions.IssueInvoice (for ada) → IssueInvoice (for ada). */
export const actor = (who: unknown) => String(who).replace(/^(User|Service:webhook|System:Reactions|System):/, '').replace(/^Reactions\./, '');
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
export const show = (v: unknown): string => v === null || v === undefined || v === '' ? '–' : typeof v === 'string' ? /^\d{4}-\d\d-\d\dT/.test(v) ? v.slice(0, 16).replace('T', ' ') : /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v) ? '…' + v.slice(-6) : v : Array.isArray(v) ? v.length ? v.map(show).join(', ') : '–' : isText(v) ? plainOf(v) || '–' : typeof v === 'object' ? Object.values(v).map(show).join(' · ') : String(v);
const values = (o: Record<string, unknown> | null | undefined) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, show(v)]));

/** A change that ended, as the probe tells it. */
interface Decided { c: Step; loaded: Record<string, number>; events: Step[] }
export class Reader {
    steps: Step[] = []; stories: Story[] = []; stages: Stage[] = []; problems: string[] = []; systems: System[] = []; playing: Playing | undefined;
    private byName = new Map<string, string>(); private lists = new Map<string, string>(); private traces = new Map<string, number>(); private seenEvents = new Map<string, number>(); private acts = new Map<string, number>();
    /** Events whose change hasn't ended yet, and the changes that have: the probe says which one recorded an event, where it knows. */ private loose: Msg[] = []; private ended = new Map<string, Step | undefined>(); /** What each person is in the middle of; a test that plays has a line of its own. */ private open = new Map<string, Story>(); private calls = new Map<number, number>(); private asked = new Map<string, Msg>(); private wrote = new Set<string>(); private clicked = new Map<string, number>(); private ran = new Set<string>();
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
    private middle(who: string, again = false) { let s = this.open.get(who); if (!s || again && s.root) this.open.set(who, s = this.story('')); return s; }
    private put(s: Omit<Step, 'key' | 's'>) { this.steps.push({ ...s, key: `${s.m.n}.${this.steps.length}`, s: s.m.s, ...(this.playing ? { i: this.playing.doing } : {}) }); }
    /** The changes the probe knows more of: what each had loaded when it decided (a stream's version), what it recorded, and the answers that refused one, by their trace. */
    private decided: Decided[] = []; private refused = new Map<string, Step>();
    /**
     * Changes that ran at the same moment stand in the order in which they saw each other, whenever they began. Two people save one text: who
     * was refused comes second. So a change stands after every event it had loaded, and after who was refused, or had nothing to do, without its events.
     */
    private place(d: Decided, near: Decided[]) {
        const others = near.filter(x => x !== d), had = (x: Decided, e: Step) => x.loaded[e.m['stream']]! >= e.m['version'], hadNot = (x: Decided, e: Step) => x.loaded[e.m['stream']]! < e.m['version'];
        const when = Math.max(d.c.when, ...others.flatMap(x => x.events.filter(e => had(d, e)).map(e => e.when + .005)), ...others.filter(x => !x.events.length && d.events.some(e => hadNot(x, e))).map(x => x.c.when + .002)), moved = when > d.c.when;
        d.c.when = when; d.events.forEach((e, i) => { e.when = Math.max(e.when, when + (i + 1) / 100); }); const no = this.refused.get(d.c.m['trace']); if (no) no.when = Math.max(no.when, when + .01);
        return moved;
    }
    /** The spans come in whatever order the changes end: with each, those that ran beside it are placed again. */
    private placed(d: Decided) {
        this.decided.push(d); const end = (x: Decided) => +x.c.m.at + x.c.m['ms'], near = this.decided.filter(x => end(x) > +d.c.m.at - 5 && +x.c.m.at < end(d) + 5);
        for (let n = near.length; n && near.filter(x => this.place(x, near)).length; n--);
    }
    /** What a change recorded: after it, and after what it recorded before. */
    private recorded(c: Step, events: Msg[]) {
        const from = this.steps.length, before = this.steps.filter(x => x.of === c.m.n), first = Math.max(c.when, +c.m.at + c.m['ms'], ...before.map(x => x.when));
        events.forEach((e, i) => {
            const id = this.eventId(e['type']), ev = this.g.events.get(id); this.seenEvents.set(e['id'], this.steps.length);
            this.put({ of: c.m.n, when: first + (i + 1) / 100, kind: 'event', ref: id, title: this.g.items.get(id)?.name ?? e['type'], sub: `${ev?.a.name ?? ''} …${e['stream'].slice(-6)}`, values: { ...values(e['data']), ...(ev?.e.to ? { '@to': ev.e.to } : {}) }, story: c.story, lane: product, m: e });
            this.wrote.add(e['stream']);
        });
        const known = this.decided.findIndex(d => d.c === c), put = this.steps.slice(from); if (known >= 0) this.decided.splice(known, 1);
        if (c.m['loaded'] || put.length) this.placed({ c, loaded: c.m['loaded'] ?? {}, events: [...before, ...put] });
    }
    private eventId(type: string) { const [ctx, rest] = [type.slice(0, type.lastIndexOf('.', type.indexOf('+'))), type.slice(type.lastIndexOf('.', type.indexOf('+')) + 1)]; return `evt:${ctx}.${rest.replaceAll('+', '.')}`; }

    add(m: Msg) {
        if (m.t === 'act') {
            const who = m['by'] ?? page, open = this.middle(who, true); this.acts.set(`${who} ${m['act']}`, open.id);
            const what = m['what'] === 'fill' ? `types “${m['value']}”` : m['what'] === 'select' ? `chooses “${m['value']}”` : 'clicks';
            this.put({ when: +m.at, kind: 'act', title: m['what'] === 'fill' ? `${m['name']}: ${m['value']}` : m['name'], sub: `${m['by'] ? `${m['by']} ` : ''}${what}${m['dialog'] ? ` in “${m['dialog']}”` : ''}`, story: open.id, lane: who, m });
        } else if (m.t === 'test') this.test(m);
        else if (m.t === 'state') this.stages.push(m as Stage);
        else if (m.t === 'systems') this.systems = m['systems'];
        else if (m.t === 'call' || m.t === 'reply' || m.t === 'send' || m.t === 'sent') this.outside(m);
        else if (m.t === 'problem') this.problems.push(m['what']);
        else if (m.t === 'lens') this.lens(m);
        else if (m.t === 'refusal') { this.put({ when: +m.at, kind: 'odd', title: 'The host did not do that', sub: m['why'], story: this.story('Asked by the lens').id, lane: lens, m }); this.open.clear(); }
        else if (m.t === 'fire') {
            const from = this.steps[this.seenEvents.get(m['origin']) ?? -1], id = this.eventId(m['type']), again = m['how'] === 'again';
            const root = from && this.rootOf(from.story), s = this.story(again ? 'Delivered again' : 'As if', { ...(from ? { cause: from.story } : {}), ...(root ? { root } : {}) }); this.open.clear();
            this.seenEvents.set(m['id'], this.steps.length);
            this.put({ when: +m.at, kind: 'fire', ref: id, title: nameOf(m['type']), sub: again ? 'the same event goes to its reactions a second time' : 'as if it had happened: it is not recorded, what follows is', values: values(m['data']), story: s.id, lane: lens, m });
        } else if (m.t === 'fired') {
            // what a fired event's reaction recorded is a change like any other and is there already; this says the rest
            const from = this.steps[this.seenEvents.get(m['id']) ?? -1], ref = this.byName.get(m['reaction'] ?? ''), story = from?.story ?? this.story('Fired').id, o = m['outcome'] as string;
            if (o === 'committed') return;
            this.put({ when: +m.at, kind: o === 'refused' || o === 'failed' ? 'refused' : o === 'nobody' ? 'odd' : 'react', ...(ref ? { ref } : {}), title: m['reaction'] ?? 'Nobody reacts to it', sub: o === 'replayed' ? 'knows this event already: nothing happens twice' : o === 'nothing' ? 'changes nothing' : o === 'nobody' ? 'no reaction asks for this event' : `${o}: ${m['why']}`, story, lane: product, m });
        } else if (m.t === 'request') {
            const ref = this.route(m['method'], m['path']); this.asked.set(m['trace'], m);
            if (m['method'] === 'GET') return;
            const who = m['by'] ?? page, story = this.acts.get(`${who} ${m['act']}`) ?? this.middle(m['act'] === undefined ? '~test' : who).id, s = this.stories[story]!; this.traces.set(m['trace'], story);
            if (ref) { s.root ??= ref; s.title ||= this.g.items.get(ref)!.name; }
            const body = m['body']?.input && typeof m['body'].input === 'object' ? m['body'].input : m['body'];
            this.put({ when: +m.at, kind: 'ask', ...(ref ? { ref } : {}), title: `${m['method']} ${m['path'].replace(/[0-9a-f-]{30,}/g, '…')}`, sub: m['by'] ? `${m['by']} asks the host` : 'the page asks the host', values: values(body), story, lane: who, m });
        } else if (m.t === 'response') {
            const q = this.asked.get(m['trace']), ref = this.route(m['method'], m['path']), who = m['by'] ?? q?.['by'] ?? page, story = this.traces.get(m['trace']) ?? this.acts.get(`${who} ${m['act']}`);
            if (story === undefined) return;
            if (m['status'] >= 400) {
                if (m['method'] === 'GET') { this.put({ when: +m.at, kind: 'odd', ...(ref ? { ref } : {}), title: `${m['status']} ${ref ? this.g.items.get(ref)!.name : m['path'].replace(/^\/api/, '').replace(/[0-9a-f-]{30,}/g, '…')}`, sub: m['code'] ?? 'the page could not read it', story, lane: who, m }); return; }
                const c = ref && this.g.commands.get(ref), code = String(m['code'] ?? m['status']), name = code.split('.').at(-1)!;
                const guard = c && c.x.guards.find(x => x.error.name === name), err = c ? c.c.errors.find(e => e.name === name) : undefined;
                const at = problemAt(m['detail']?.errors, q?.['body']?.input ?? q?.['body']);
                this.put({ when: Math.max(+m.at, ...this.decided.filter(d => d.c.m['trace'] === m['trace']).map(d => d.c.when + .01)), kind: 'refused', ...(ref ? { ref } : {}), title: err?.labels['en'] ?? textProblem(code) ?? code, sub: at ? `refused: ${code} in ${at.input}${at.part ? `, at “${at.part.length > 60 ? `${at.part.slice(0, 60)}…` : at.part}”` : ''}` : guard ? `refused by “${spaced(guard.name)}”` : `refused: ${code}`, ...(at ? { rule: `x:${at.input}` } : guard ? { rule: `g:${guard.name}` } : {}), story, lane: product, m }); this.refused.set(m['trace'], this.steps.at(-1)!);
            } else if (m['method'] === 'GET' && this.wrote.size && ref && q) this.put({ when: +m.at, kind: 'read', ref, title: this.g.items.get(ref)!.name, sub: q['by'] ? `${q['by']} reads${m['rows'] !== undefined ? ` ${m['rows']} row${m['rows'] === 1 ? '' : 's'}` : ' it'}` : m['rows'] !== undefined ? `the page shows ${m['rows']} row${m['rows'] === 1 ? '' : 's'}` : 'the page shows it', ms: m['ms'], story, lane: who, m });
        } else if (m.t === 'event') {
            // later than its change, when the feed kept it back for too long: it still is that one's
            const c = this.ended.get(m['change']); if (!c) { this.loose.push(this.ended.has(m['change']) ? { ...m, change: null } : m); return; }
            if (!this.steps.some(x => x.of === c.m.n)) c.sub = `${c.ref ? '' : 'written by hand, '}by ${actor(m['who'])}`; this.recorded(c, [m]);
        } else if (m.t === 'span' && m['tags']['tarol.change']) {
            const change = m['tags']['tarol.change'] as string, ref = this.byName.get(change), mine = this.loose.filter(e => !e['change'] || e['change'] === m['span']); this.loose = this.loose.filter(e => !mine.includes(e)); this.ended.set(m['span'], undefined);
            // written by hand: the model doesn't name it, but maybe one of its commands records the same
            const like = ref ? undefined : mine.length ? this.g.records(mine.map(e => this.eventId(e['type']))) : undefined, named = ref ? this.g.items.get(ref)!.name : change;
            const cause = mine.map(e => this.seenEvents.get(e['causation'])).find(x => x !== undefined);
            const click = this.clicked.get(`${mine[0]?.['causation']} ${named}`), root = ref ?? like;
            let story = this.traces.get(m['trace']);
            if (story === undefined) {
                if (cause === undefined && !mine.length) return; // a reaction that changed nothing
                const from = cause === undefined ? undefined : this.steps[cause]!; story = from?.story ?? this.story(named, root ? { root } : {}).id;
                if (click !== undefined) story = click;
                else if (from && +m.at - from.when > 1500) story = this.story(named, { cause: from.story, ...(this.stories[from.story]!.root ? { root: this.stories[from.story]!.root! } : {}) }).id;
            }
            else if (root) this.stories[story]!.root ??= root;
            const outcome = m['tags']['tarol.outcome'] as string, refused = !['committed', 'replayed'].includes(outcome), why = cause !== undefined ? `${click !== undefined ? 'let go' : 'by itself'}, because of ${this.steps[cause]!.title}` : mine[0] ? `${ref ? '' : 'written by hand, '}by ${actor(mine[0]['who'])}` : refused ? 'is refused' : outcome === 'replayed' ? 'knows this message already: nothing happens twice' : 'changes nothing';
            // a reaction can start before the span of the change that caused it has closed: it still comes after every event of that change
            const causeOf = cause !== undefined ? this.steps[cause]!.of : undefined, when = Math.max(+m.at, ...this.steps.filter(x => x.kind === 'event' && causeOf !== undefined && x.of === causeOf).map(x => x.when + .005));
            if (mine[0]?.['causation']) this.ran.add(`${mine[0]['causation']} ${named}`);
            this.put({ when, kind: cause !== undefined ? 'react' : 'command', ...(ref ? { ref } : {}), ...(like ? { like } : {}), ...(click !== undefined ? { alone: true } : {}), title: named, sub: why, ms: m['ms'], story, lane: product, m });
            const c = this.steps.at(-1)!; this.ended.set(m['span'], c); this.recorded(c, mine);
        } else if (m.t === 'span' && m['tags']['tarol.reaction']) {
            const name = m['tags']['tarol.reaction'] as string, event = m['tags']['messaging.message.id'] as string, key = `${event} ${name}`, verdict = m['tags']['tarol.verdict']; if (this.ran.has(key) && verdict === 'Done') return;
            // a call that was answered has been shown: only what went wrong with it is still to say
            const out = name !== workName(name); if (out && verdict === 'Done' && this.steps.some(s => s.m.t === 'call' && s.m['trace'] === m['trace'])) return;
            const ref = this.byName.get(name), from = this.steps[this.seenEvents.get(event) ?? -1], story = this.clicked.get(key) ?? this.story(workName(name), from ? { cause: from.story } : {}).id, attempt = +m['tags']['tarol.attempt'];
            this.put({ when: +m.at + m['ms'], kind: verdict === 'Done' ? 'react' : 'refused', ...(ref ? { ref } : {}), title: workName(name), sub: verdict === 'Done' ? `after ${from?.title ?? 'an event'}, ${out ? 'done' : 'changes nothing'}` : `${m['why'] ?? verdict}${verdict === 'Retry' ? `: attempt ${attempt} failed, it waits to be tried again` : ': given up'}`, ms: m['ms'], story, lane: product, m });
        } else if (m.t === 'span' && m['tags']['tarol.projection'] && +m['tags']['tarol.rows'] > 0) {
            const ref = this.lists.get(m['tags']['tarol.projection']), last = this.steps.findLast(x => x.kind === 'event'); if (!ref || !last) return;
            this.put({ when: Math.max(+m.at + m['ms'], last.when + .5), kind: 'list', ref, title: this.g.items.get(ref)!.name, sub: `${m['tags']['tarol.rows']} row${m['tags']['tarol.rows'] === '1' ? '' : 's'} written`, ms: m['ms'], story: last.story, lane: product, m });
        }
    }
    private test(m: Msg) {
        if (m['what'] === 'begin') { this.playing = { test: m['test'], context: m['context'], people: m['people'], doing: 0, steps: [] }; this.open.clear(); return; }
        const p = this.playing; if (!p) return;
        if (m['what'] === 'doing') { p.doing = m['i']; const s = this.stepsOf(p)[p.doing]; if (s?.kind === 'given' || s?.kind === 'when') this.open.set('~test', this.story('')); }
        else if (m['what'] === 'end') { p.outcome = m['outcome']; if (m['why']) p.why = m['why']; p.over = m.n; p.names = m['names']; }
        else if (m['what'] === 'step') {
            const d = m as unknown as Played, s = this.stepsOf(p)[d.i]!, story = this.steps.at(-1)?.story ?? this.story('').id; p.steps.push(d); // the picture stays where it is
            if (d.ok && (s.kind === 'given' || s.kind === 'when')) return; // its request, change and events are there already
            this.put({ when: +m.at, kind: d.ok ? 'check' : 'refused', title: this.g.stepText(`test:${p.context}.${p.test}`)[d.i] ?? s.kind, sub: (d.ok ? d.how : d.why!).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, x => '…' + x.slice(-6)), story, lane: lens, m });
        }
    }
    private stepsOf(p: Playing) { return this.g.p.model.contexts.find(c => c.name === p.context)!.tests.find(t => t.name === p.test)!.steps; }
    /** Between the product and the systems outside: what it asks them, what they answer, what they send. */
    private outside(m: Msg) {
        const n = m['call'] as number | undefined, title = m['title'] as string, lane = `~${m['system']}`, when = +m.at;
        if (m.t === 'call') {
            const from = this.steps[this.seenEvents.get(m['event']) ?? -1], story = this.clicked.get(`${m['event']} ${m['reaction']}`) ?? this.traces.get(m['trace']) ?? this.story(title, from ? { cause: from.story } : {}).id; this.calls.set(n!, story);
            this.put({ when, kind: 'call', title: m['what'], sub: `${title} is asked${from ? `, because of ${from.title}` : ''}`, values: values(m['body']), story, lane, ref: `sys:${m['system']}`, m });
        } else if (m.t === 'reply') this.put({ when, kind: !m['status'] || m['status'] >= 400 ? 'odd' : 'reply', title: m['answer'], sub: m['why'] ?? `${title} answers${m['status'] ? ` ${m['status']}` : ' nothing: the line is cut'}`, story: this.calls.get(n!) ?? this.story(title).id, lane, ref: `sys:${m['system']}`, m });
        else if (m.t === 'send') {
            const cause = n === undefined ? undefined : this.calls.get(n), s = this.story(title, cause === undefined ? {} : { cause }); this.traces.set(m['trace'], s.id);
            this.put({ when, kind: 'send', title: m['what'], sub: `${title} tells the product${m['again'] ? ' the same once more' : ''}`, values: values(m['data']), story: s.id, lane, ref: `sys:${m['system']}`, m });
        // what a message that was taken did is a change, and there already
        } else if (m['status'] !== 200) this.put({ when, kind: m['status'] === 202 ? 'odd' : 'refused', title: m['status'] === 202 ? 'Not read' : `Not taken: ${m['status'] || 'no answer'}`, sub: `the product ${m['status'] === 202 ? m['code'] : `answers ${m['code'] || m['status']}`}`, story: this.traces.get(m['trace']) ?? this.story(title).id, lane: product, m });
    }
    private rootOf(i: number): string | undefined { for (let s: Story | undefined = this.stories[i]; s; s = s.cause !== undefined ? this.stories[s.cause] : undefined) if (s.root) return s.root; return undefined; }
    /** What was done in the lens itself: it belongs to what happened, like a click in the product. */
    private lens(m: Msg) {
        const what = m['what'] as string, on = m['hold'] === true, act = (title: string, sub: string, x: Partial<Story> = {}) => { const s = this.story(title, x); this.put({ when: +m.at, kind: 'act', title, sub, story: s.id, lane: lens, m }); this.open.clear(); return s.id; };
        if (what === 'time') { const h = m['ms'] / 36e5; act(h === 1 ? 'An hour passes' : Number.isInteger(h) && h < 48 ? `${h} hours pass` : `${gap(m['ms'])} pass`, 'the clock is moved on'); }
        else if (what === 'run') {
            const from = this.steps[this.seenEvents.get(m['event']) ?? -1], root = from && this.rootOf(from.story);
            this.clicked.set(`${m['event']} ${m['reaction']}`, act(workName(m['reaction']), `let go${from ? `: it waited since ${from.title}` : ''}`, { ...(from ? { cause: from.story } : {}), ...(root ? { root } : {}) }));
        } else if (what === 'run-all') act('Run what is due', 'and what follows from it, until nothing is due');
        else if (what === 'work') act(on ? 'Workers wait' : 'Workers run', on ? 'reactions and timers wait for a click' : 'reactions and timers run by themselves');
        else if (what === 'clock') act(m['run'] ? 'Time runs' : 'Time stands still', 'the host’s clock');
        else if (what === 'lists') act(on ? 'Lists stand still' : 'Lists follow', on ? 'pages show what the lists knew' : 'lists follow the events again');
        else if (what === 'update-lists') act('Lists catch up', 'with everything that was recorded');
        // again and as-if: the host tells what it fired
    }
}

// ---- the same steps in the model's interpreter: do product and model agree? ----
/** `left`: what could not be compared, and why. The model starts from nothing: it can't know what was there before the lens looked, nor what C# decides. */
export interface Verdict { same: number; of: number; differs: string[]; left: string[] }
/** The request a change answers: of the same trace, else the last one of its command before it. */
const askOf = (steps: Step[], s: Step) => steps.find(a => a.kind === 'ask' && a.ref === s.ref && a.m['trace'] && a.m['trace'] === s.m['trace']) ?? steps.findLast(a => a.kind === 'ask' && a.ref === s.ref && a.when <= s.when + 5);
/** The values of an "as if" event that differ from the event it copies. */
const changed = (was: Record<string, unknown>, is: Record<string, unknown>) => Object.entries(is).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k]));
export function compare(g: Graph, steps: Step[], standIns: StandIns, people: Record<string, string[]> = {}): Verdict {
    const w = new World(g.p.model, standIns), ids = new Map<string, string>(), out: Verdict = { same: 0, of: 0, differs: [], left: [] }; let who = 'someone';
    /** The changes that were left out: what follows from them can't be compared either. */ const lost = new Set<number>();
    const time = (s: Step) => { const e = steps.find(x => x.of === s.m.n); return e ? Date.parse(String(e.m.at)) : s.m['now'] ? Date.parse(s.m['now']) : w.now; };
    const agree = (a: Value | undefined, b: unknown): boolean => a instanceof Formatted ? isText(b) && textJson(b) === a.json : a instanceof Time ? typeof b === 'string' && Math.abs(Date.parse(b) - a.ms) < 2000 : typeof b === 'string' && ids.has(b) ? ids.get(b) === a : Array.isArray(a) && Array.isArray(b) ? a.length === b.length : (a === null || a === undefined) ? b === null || b === undefined : typeof a === 'object' ? true : String(a) === String(b);
    for (const s of steps) {
        if (s.like && (s.kind === 'command' || s.kind === 'react')) {
            // written by hand: the model does what records the same, so that what comes after it can still be compared
            const { c, x } = g.commands.get(s.like)!, first = steps.find(e => e.of === s.m.n)!, target = ids.get(first.m['stream']); w.now = time(s); w.taken = true;
            try { const r = w.exec(c.name, x.name, Object.fromEntries(Object.entries(first.m['data'] as Record<string, Value>).filter(([k]) => x.inputs.some(i => i.name === k)).map(([k, v]) => [k, typeof v === 'string' && ids.has(v) ? ids.get(v)! : v])), target ? { target } : {}); if (r.target && !r.error) ids.set(first.m['stream'], r.target); } catch { /* then the model can't follow it */ }
            continue;
        }
        // a second delivery is the framework's promise, not the model's; a reaction the model doesn't name can't be compared
        if (s.kind !== 'command' && s.kind !== 'react' || !g.commands.has(s.ref ?? '') || s.m['how'] === 'again') continue;
        const { c, x, a } = g.commands.get(s.ref!)!, real = steps.filter(e => e.of === s.m.n), at = time(s); w.now = at;
        const ask = askOf(steps, s), refusal = steps.find(a => a.kind === 'refused' && a.story === s.story && a.ref === s.ref && a.m['trace'] === s.m['trace']);
        if (s.kind === 'command') who = real[0] ? actor(real[0].m['who']) : ask?.m['by'] ?? who;
        const claims = s.kind === 'command' ? people[who] : undefined, code = String(refusal?.m['code'] ?? '');
        // whether somebody may is asked of the model only when it is known who they are
        if (refusal && !claims && (code.startsWith('Auth.') || c.roles.some(r => r.grants.some(q => q.error?.name === code.split('.').at(-1) && q.targets.some(t => t.name === x.name))))) continue;
        const fired = steps.find(f => f.kind === 'fire' && f.m['how'] === 'as-if' && f.m['id'] === (real[0]?.m['causation'] ?? s.m['id']));
        // a reaction to an event that nobody saw here, or to one the model could not follow
        const from = (real[0]?.m['causation'] ?? s.m['tags']?.['messaging.message.id'] ?? s.m['id']) as string | undefined, cause = steps.find(e => (e.kind === 'event' || e.kind === 'fire') && e.m['id'] === from), reacts = s.kind === 'react' || /^System:Reactions/.test(String(real[0]?.m['who'] ?? ''));
        const leave = (why: string) => { out.left.push(`${x.name}: ${why}`); lost.add(s.m.n); };
        if (reacts && !cause) { leave('it follows from something that happened before'); continue; }
        if (reacts && cause?.of !== undefined && lost.has(cause.of)) { leave(`it follows from ${cause.title}, which was not compared`); continue; }
        if (fired) { const origin = steps.find(e => e.kind === 'event' && e.m['id'] === fired.m['origin']), was = origin && w.facts.findLast(f => f.event === origin.title && f.stream === ids.get(origin.m['stream'])); if (was) w.asIf(was, Object.fromEntries(changed(origin.m['data'], fired.m['data']))as Record<string, Value>); }
        let same = 0; const differs: string[] = [];
        // a test has a world of its own; anywhere else something may have been there before
        const unseen = (run: Run | undefined): string | undefined => {
            const first = real[0]?.m, began = first && steps.some(e => e.kind === 'event' && e.m['stream'] === first['stream'] && e.m['version'] === 1); if (first && !began) return `its ${a.name} was there before`;
            if (first && first['version'] > 1 && !ids.has(first['stream'])) return `its ${a.name} began in a change that was not compared`;
            const gone = s.i === undefined ? run?.missing[0] : undefined; if (!gone) return undefined;
            return steps.some(e => e.kind === 'event' && e.m['version'] === 1 && g.events.get(e.ref ?? '')?.a.name === gone) ? `its ${gone} was there before, or began in a change that was not compared` : `its ${gone} was there before`;
        };
        try {
            w.taken = real.length > 0 && !refusal; // what the product recorded it has checked: what a text may hold, and what it leads to
            const body = (ask?.m['body']?.input ?? ask?.m['body'] ?? {}) as Record<string, Value>, target = real[0] ? ids.get(real[0].m['stream']) : ids.get(/[0-9a-f-]{36}/.exec(ask?.m['path'] ?? '')?.[0] ?? '');
            const run = s.kind === 'react' ? w.next(x.name) : w.exec(c.name, x.name, Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === 'string' && ids.has(v) ? ids.get(v)! : v])), { user: who, ...(target ? { target } : {}), ...(claims ? { claims } : {}) });
            if (refusal || !real.length) { if (run?.error && (!refusal || run.error.name.split('.').at(-1) === code.split('.').at(-1))) same++; else if (!run?.facts.length && !refusal) same++; else differs.push(`${x.name}: the product refuses (${refusal?.m['code'] ?? 'nothing recorded'}), the model ${run?.error ? `says ${run.error.name}` : 'allows it'}`); }
            else if (run?.target) ids.set(real[0]!.m['stream'], run.target);
            for (const e of refusal ? [] : real) {
                const f = run?.facts.find(y => y.event === e.title); if (!f) { differs.push(`${x.name}: the model does not record ${e.title}${run?.error ? ` (${run.error.name})` : ''}`); continue; }
                const bad = Object.entries(e.m['data'] as Record<string, unknown>).filter(([k, v]) => !agree(f.data[k], v));
                if (bad.length) differs.push(`${e.title}: ${bad.map(([k, v]) => `${k} is ${show(v)}, the model says ${String(f.data[k] ?? '–')}`).join('; ')}`); else same++;
            }
            const before = differs.length ? unseen(run) : undefined, key = refusal && !run?.error && s.i === undefined && a.unique.find(u => u.error.name === code.split('.').at(-1));
            if (before) { leave(before); continue; }
            if (key && differs.length) { leave(`its ${key.fields.join(', ')} may be taken since before`); continue; }
        } catch (e) { if (e instanceof NeedsCode) { leave(e.message); continue; } differs.push(`${x.name}: ${(e as Error).message}`); }
        out.of += Math.max(1, real.length); out.same += same; out.differs.push(...differs);
    }
    return out;
}

// ---- what was done, as tests ----
const lit = (v: unknown, enums: Set<string>): string => typeof v === 'string' ? enums.has(v) ? v : JSON.stringify(v) : String(v);
/** A test of the model: the commands with what they were given, what was recorded, what followed. */
export function modelTest(g: Graph, steps: Step[], people: Record<string, string[]> = {}, name = 'Recorded', after?: Playing): string {
    const out: string[] = [], bound = new Map<string, string>(), taken = { has: (n: string) => [...bound.values()].includes(n) }, enums = new Set(g.p.model.contexts.flatMap(c => c.enums.flatMap(e => e.members.map(m => m.name)))); const named = new Set<string>(); let who = 'someone', before = 0, first = 0, ran = false, alone = '';
    // Tarol writes times to the minute: what counts is the time that went by, so a started minute counts whole and a few seconds count as none.
    const minute = (at: number) => { first ||= at; const gone = at - first; return new Date(Math.floor(first / 6e4) * 6e4 + (gone < 6e4 ? 0 : Math.ceil(gone / 6e4) * 6e4)).toISOString().slice(0, 16); };
    const of = (s: Step) => steps.filter(e => e.of === s.m.n), fired = new Set(steps.filter(s => s.kind === 'fire' && s.m['how'] === 'as-if').map(s => s.m['id']));
    /** The marks of every text that was recorded; that of an empty one is always the same. */
    const texts = new Set(steps.filter(s => s.kind === 'event').flatMap(s => Object.values(s.m['data'] as Record<string, unknown>).filter(isText).map(t => new Formatted(t).mark))); texts.delete(emptyText.mark);
    const emits = (e: Step) => { const ev = g.events.get(e.ref!)!, d = Object.entries(e.m['data'] as Record<string, unknown>).filter(([, v]) => v !== null && !(typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)) && !Array.isArray(v) && typeof v !== 'object' && !(typeof v === 'string' && (/^[0-9a-f]{8}-/.test(v) && !bound.has(v) || texts.has(v)))); return `  then emits ${ev.entity ? ev.entity + '.' : ''}${e.title}${d.length ? ` { ${d.map(([k, v]) => `${k} <- ${typeof v === 'string' && bound.has(v) ? bound.get(v) : lit(v, enums)}`).join('  ')} }` : ''}`; };
    /** What happened and became a comment: the streams it changed, its events, and its aggregates. Whoever saw any of it does something else in the test, so that is a comment too. */
    const lost = { streams: new Set<string>(), events: new Set<string>(), types: new Set<string>() };
    const lose = (real: Step[]) => { for (const e of real) { lost.streams.add(e.m['stream']); lost.events.add(e.m['id']); const t = g.events.get(e.ref ?? '')?.a.name; if (t) lost.types.add(t); } };
    const follows = (x: CommandIR, a: AggregateIR, s: Step | undefined, ask: Step | undefined, real: Step[]) => lost.streams.size > 0 && (
        [...real.map(e => e.m['stream'] as string), ...Object.keys((s?.m['loaded'] ?? {}) as object), ...JSON.stringify([ask?.m['path'], ask?.m['body']]).match(/[0-9a-f]{8}-[0-9a-f-]{27}/g) ?? []].some(i => lost.streams.has(i))
        || real.some(e => lost.events.has(e.m['causation'])) || a.unique.length > 0 && lost.types.has(a.name) || !!x.count || !!x.loads);
    const unknown = (a: AggregateIR) => `${/^[AEIOU]/.test(a.name) ? 'an' : 'a'} ${a.name} that no step of this test created`;
    const step = (x: CommandIR, a: AggregateIR, s: Step | undefined, ask: Step | undefined, real: Step[], refusal: Step | undefined, at: number) => {
        const body = (ask?.m['body']?.input ?? ask?.m['body'] ?? {}) as Record<string, unknown>; who = real[0] ? actor(real[0].m['who']) : ask?.m['by'] ?? who;
        const given = Object.entries(body).filter(([k, v]) => v !== null && x.inputs.some(i => i.name === k) && (typeof v !== 'object' || isText(v))), stream = real[0]?.m['stream'] ?? /[0-9a-f-]{36}/.exec(ask?.m['path'] ?? '')?.[0];
        const binds = x.kind === 'create' && real.length ? nameFor(a.name, taken) : undefined, on = stream && bound.get(stream);
        if (x.kind === 'change' && stream && !on && !a.perTenant) { out.push(`  // Here ${who} ran ${x.name} on ${unknown(a)}${refusal ? `, refused with ${refusal.m['code']}` : ''}: the language can't name it yet.`); lose(real); return; }
        const code = String(refusal?.m['code'] ?? ''), name = code.split('.').at(-1)!, started = marks(x, a), here = (why: string) => { out.push(`  // Here ${who} ran ${x.name}${on ? ` on ${on}` : ''}${refusal ? `, refused with ${code}` : ''}: ${why}`); lose(real); };
        if (follows(x, a, s, ask, real)) { here(`it follows from what is only a comment above, so this test can't do it.`); return; }
        // the mark of a text is made from the ids of its parts, which are new ones whenever a test runs
        if (given.some(([k, v]) => started.has(k) && texts.has(String(v)) && !x.guards.some(q => refusal && q.error.name === name && marks({ ...x, guards: [q] }, a).has(k)))) { here(`it goes on from a text that was there, and the language can't name the mark of one yet.${real.length ? ' What follows from it is left out too.' : ''}`); return; }
        const more = given.flatMap(([k, v]) => isText(v) && (paragraphsOf(v)?.length ?? 2) > 1 ? [k] : []);
        if (more.length && /^(Text|File)\./.test(code)) { here(`it was about what ${more.join(', ')} held, and a test gives a formatted text as words.`); return; }
        for (const k of more) out.push(`  // ${k} had more than one plain paragraph: a test gives a formatted text as words, so here it is one paragraph.`);
        named.add(who); out.push(`  ${refusal ? 'when' : 'given'} ${x.name}${given.length ? ` { ${given.map(([k, v]) => `${k} <- ${typeof v === 'string' && bound.has(v) ? bound.get(v) : isText(v) ? JSON.stringify(plainOf(v)) : lit(v, enums)}`).join('  ')} }` : ''}${on ? ` on ${on}` : ''} by ${/^[a-z]\w*$/i.test(who) ? who : JSON.stringify(who)} at ${minute(at)}${binds ? ` -> ${binds}` : ''}`);
        if (binds && stream) bound.set(stream, binds);
        if (refusal) out.push(`  then error ${g.p.model.contexts.some(c => c.errors.some(e => e.name === name)) ? name : JSON.stringify(code)}`); else out.push(...real.filter(e => !/Due$/.test(e.title)).slice(0, 2).map(emits));
    };
    /** What a reaction recorded. What it created gets a name if somebody goes on with it. */
    const follow = (s: Step, real: Step[]) => real.flatMap((e, i) => {
        const stream = e.m['stream'] as string, on = !bound.has(stream) && !g.events.get(e.ref!)?.a.perTenant && steps.slice(steps.indexOf(s) + 1).some(q => (q.kind === 'command' || q.kind === 'react' && !q.ref) && of(q).some(y => y.m['stream'] === stream) || q.kind === 'ask' && JSON.stringify([q.m['path'], q.m['body']]).includes(stream));
        if (i > 1 && !on) return []; const line = emits(e), name = on ? nameFor(g.events.get(e.ref!)!.a.name, taken) : ''; if (on) bound.set(stream, name); return [line + (on ? ` -> ${name}` : '')];
    });
    // a test was played and somebody went on by hand: the new one starts from it
    const own = after?.outcome === 'passed' ? steps.filter(s => s.m.n > after.over!) : steps, base = own.length && own.length < steps.length && contextOf(g, own) === after!.context ? steps.filter(s => !own.includes(s)) : [];
    if (base.length) { out.push(`  from ${after!.test}`); for (const [n, id] of Object.entries(after!.names ?? {})) bound.set(id, n); before = Math.max(0, ...base.filter(s => s.kind === 'event').map(s => Date.parse(String(s.m.at)))); }
    for (const s of base.length ? own : steps) {
        // refused before the change was looked at: whoever asked may not
        if (s.kind === 'ask' && g.commands.has(s.ref ?? '')) { const no = steps.find(q => q.kind === 'refused' && q.m['trace'] === s.m['trace']), { x, a } = g.commands.get(s.ref!)!; if (no && !steps.some(q => q.kind === 'command' && q.m['trace'] === s.m['trace'])) { alone = ''; ran = false; step(x, a, undefined, s, [], no, before || +s.m.at); } continue; }
        if (s.kind === 'fire') { out.push(`  // Here ${s.title} ${s.m['how'] === 'again' ? 'was delivered a second time' : `was fired as if it had happened (${JSON.stringify(Object.fromEntries(Object.entries(s.m['data'] as Record<string, unknown>).map(([k, v]) => [k, isText(v) ? plainOf(v) : v])))})`}: the language can't say that yet.`); continue; }
        if (s.kind === 'call') { const a = steps.find(r => r.m.t === 'reply' && r.m['call'] === s.m['call']); out.push(`  // Here ${s.m['title']} was asked “${s.title}”${a ? ` and answered “${a.title}”` : ''}: the language can't say that yet.`); continue; }
        if (s.kind === 'send') { out.push(`  // Here ${s.m['title']} sent “${s.title}”${s.m['again'] ? ' once more' : ''}: the language can't say that yet.`); continue; }
        // written by hand: the model has no name for it, but maybe a command that records the same
        if ((s.kind === 'command' || s.kind === 'react') && !s.ref && of(s).length) {
            const real = of(s), at = Date.parse(String(real[0]!.m.at)), on = bound.get(real[0]!.m['stream']), { x: like, a } = (s.like ? g.commands.get(s.like) : undefined) ?? {}; ran = false; alone = ''; before = at;
            out.push(`  // ${s.title} is written by hand${like ? `; ${like.name} records the same${on || like.kind === 'create' ? '' : `, on ${unknown(a!)}`}` : `, and the model has nothing that records ${real.map(e => e.title).join(', ')}`}.`);
            if (like && on && !follows(like, a!, s, undefined, real)) out.push(`  given ${like.name} on ${on} at ${minute(at)}`, ...real.slice(0, 2).map(emits)); else lose(real); continue;
        }
        if (s.kind !== 'command' && s.kind !== 'react' || !g.commands.has(s.ref ?? '') || s.m.t === 'fired') continue;
        if (fired.has(of(s)[0]?.m['causation'])) { lose(of(s)); continue; }
        const { x, a } = g.commands.get(s.ref!)!, real = of(s), at = real[0] ? Date.parse(String(real[0].m.at)) : Date.parse(s.m['now'] ?? '') || before, skipped = before && at - before > 30 * 6e4;
        if (s.kind === 'react' && follows(x, a, s, undefined, real)) { if (real.length) { out.push(`  // Here ${x.name} ran by itself and recorded ${real.map(e => e.title).join(', ')}: it follows from what is only a comment above, so this test can't do it.`); lose(real); } continue; }
        // one "then reactions" runs everything that is due, however many clicks it took; a click on one alone is "then runs"
        if (s.kind === 'react' && s.alone && !skipped) { if (alone !== x.name) out.push(`  then runs ${x.name}`); alone = x.name; ran = false; out.push(...follow(s, real)); before = at; continue; }
        alone = '';
        if (s.kind === 'react') { if (skipped) { const h = Math.round((at - before) / 36e5); out.push(`  later ${h % 24 ? `${h} h` : `${h / 24} d`}`); } else if (!ran) out.push('  then reactions'); ran = true; out.push(...follow(s, real)); before = at; continue; }
        ran = false; step(x, a, s, askOf(steps, s), real, steps.find(q => q.kind === 'refused' && q.story === s.story && q.m['trace'] === s.m['trace']), at); before = at;
    }
    // where the model names the people of its tests, everybody has to be one of them
    const roles = g.p.model.contexts.flatMap(c => c.roles), theirs = new Set(g.p.model.contexts.flatMap(c => c.people.map(p => p.name)));
    const persons = theirs.size ? [...named].filter(n => !theirs.has(n) && n !== 'system').map(n => { const r = [...new Set((people[n] ?? []).map(k => roles.find(x => x.claim === k)?.name).filter(x => x !== undefined))]; return r.length ? `person ${n}: ${r.join(', ')}` : `// The lens doesn't know the roles of ${n}: declare who it is, person ${n}: …`; }) : [];
    return `${persons.map(p => `${p}\n`).join('')}${persons.length ? '\n' : ''}/// Recorded from the running product.\ntest ${name} {\n${out.join('\n')}\n}\n`;
}
/** The context a recorded test belongs to: that of the first command it runs. */
export const contextOf = (g: Graph, steps: Step[]) => steps.map(s => g.commands.get(s.ref ?? '')?.c.name).find(c => c !== undefined) ?? g.p.model.contexts[0]!.name;
/** The same as a browser test: what everybody did, and what the host has to have recorded by then. */
export function browserTest(steps: Step[], name = 'recorded'): string {
    const q = (s: unknown) => JSON.stringify(s), out: string[] = [], acts: string[] = [], alone = !steps.some(s => s.kind === 'act' && s.m['by']);
    /** Everybody's page, by its name in the test; `stale`: something happened since they last looked. */
    const pages = new Map<string, string>(), stale = new Set<string>(), calls = new Map<number, [system: string, nth: number]>(), all = () => { for (const p of pages.keys()) stale.add(p); };
    if (alone) pages.set(page, 'page');
    const add = (line: string) => { out.push(...acts.splice(0), `  await ${line};`); }, lens = (line: string) => { add(`lens.${line}`); all(); };
    const pageOf = (who: string, size?: [number, number]) => { let p = pages.get(who); if (!p) { const plain = who.replace(/\W+/g, '_'); p = /^[a-z_]\w*$/i.test(plain) && !['lens', 'test', 'page', ...pages.values()].includes(plain) ? plain : `page${pages.size + 1}`; pages.set(who, p); out.push(...acts.splice(0), `  const ${p} = await lens.as(${q(who)}${size ? `, ${wide(size)}` : ''});`); if (size) sizes.set(who, size[0]); } return p; };
    // a narrow page may show a menu where a wide one shows links: everybody's page is as wide as it was
    const sizes = new Map<string, number>(), wide = ([width, height]: [number, number]) => `{ width: ${width}, height: ${height} }`, typed = new Set<string>();
    for (const s of steps) {
        const m = s.m;
        if (m.t === 'lens') { const w = m['what'] as string;
            lens(w === 'time' ? `later(${+(m['ms'] / 36e5).toFixed(4)})` : w === 'run' ? `run(${q(m['reaction'])})` : w === 'run-all' ? 'runAll()' : w === 'work' ? `holdWork(${m['hold']})` : w === 'clock' ? `runClock(${m['run']})` : w === 'lists' ? `holdLists(${m['hold']})` : 'updateLists()');
        } else if (s.kind === 'fire') { const was = steps.find(e => e.kind === 'event' && e.m['id'] === m['origin']); lens(m['how'] === 'again' ? `again(${q(s.title)})` : `asIf(${q(s.title)}, ${q(Object.fromEntries(changed(was?.m['data'] ?? {}, m['data'])))})`); }
        else if (m.t === 'fired') out.push(`  await lens.answered(${q(m['reaction'])}, ${q(m['outcome'])});`);
        else if (m.t === 'call') { calls.set(m['call'], [m['system'], [...calls.values()].filter(([x]) => x === m['system']).length + 1]); add(`lens.asked(${q(m['system'])}, ${q(m['what'])})`); }
        else if (m.t === 'reply') { if (m['status'] !== 404) lens(m['status'] ? `answer(${q(m['system'])}, ${q(m['answer'])})` : m['answer'] === 'hangs up' ? `hangUp(${q(m['system'])})` : `gaveUp(${q(m['system'])})`); }
        else if (m.t === 'send') {
            const about = calls.get(m['call'])?.[1], last = [...calls.values()].filter(([x]) => x === m['system']).length;
            lens(m['again'] ? `sendAgain(${q(m['system'])})` : `send(${q(m['system'])}, ${q(m['what'])}${about && about !== last ? `, ${about}` : ''})`);
        } else if (m.t === 'sent') add(`lens.told(${q(m['system'])}, ${m['status']})`);
        else if (s.kind === 'act') {
            const who = alone ? page : m['by'] ?? page, size = m['size'] as [number, number] | undefined, fresh = !pages.has(who), p = pageOf(who, size); if (fresh) stale.delete(who);
            if (!alone && size && sizes.get(who) !== size[0]) { out.push(...acts.splice(0), `  await ${p}.setViewportSize(${wide(size)});`); sizes.set(who, size[0]); }
            // in a table the same name may stand in many rows: the right one shows what was typed before
            if (m['what'] === 'fill') typed.add(String(m['value'])); const row = [...typed].find(v => v.length > 1 && String(m['row'] ?? '').includes(v));
            // a page read again has lost its open dialog
            if (!m['dialog'] && stale.delete(who)) out.push(...acts.splice(0), `  await lens.reload(${p});${alone ? ' // a person comes back later' : ''}`);
            if (m['value'] === '(a file)') { acts.push(`  // Here somebody chose a file${m['name'] ? ` for ${q(m['name'])}` : ''}${m['dialog'] ? ` in ${q(m['dialog'])}` : ''}: the lens doesn't keep it. Choose one with setInputFiles.`); continue; }
            if (m['rich']) acts.push(`  // ${m['rich'] === 'plain' ? 'An editor for formatted text: only its words are typed here.' : 'What was typed had looks (headings, lists, pictures): only its words are typed here.'}`);
            const at = `${m['dialog'] ? `${p}.getByRole('dialog', { name: ${q(m['dialog'])} })` : p}${row ? `.getByRole('row').filter({ hasText: ${q(row)} })` : ''}.getByRole(${q(m['role'])}, { name: ${q(m['name'])}, exact: true })`; acts.push(`  await ${at}.${m['what'] === 'fill' ? `fill(${q(m['value'])})` : m['what'] === 'select' ? `selectOption({ label: ${q(m['value'])} })` : 'click()'};`);
        } else if (s.kind === 'event') { add(`lens.recorded(${q(s.title)})`); for (const x of pages.keys()) if (x !== steps.findLast(a => a.kind === 'act' && a.when < s.when)?.lane) stale.add(x); }
        else if (s.kind === 'refused' && m.t === 'response') add(`lens.refused(${q(String(m['code']))})`);
    }
    return `import { test } from './lens';\n\ntest(${q(name)}, async ({ ${alone ? 'page, ' : ''}lens }) => {\n${alone ? "  await page.goto('/?as=ada:rider#/rentals');\n" : ''}${[...out, ...acts].join('\n')}\n});\n`;
}
