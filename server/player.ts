// Plays a test of the model on the running product: every command goes through the product's own API as somebody with the roles for
// it, time and workers do what the test says, and what the test expects is asked of the product. What the product can't be made to do
// from outside is said, not skipped: the test is then "not playable".
import { randomBytes } from 'node:crypto';
import { routeOf, type AggregateIR, type CommandIR, type ContextIR, type GrantIR, type ListConditionIR, type LiteralIR, type ModelIR, type TestIR, type TestStepIR, type TestValueIR, type TypeIR } from '../../Tarol-Language/packages/language/src/ir.ts';
import { eventId, nameFor } from '../app/src/model.ts';
import { onStage } from '../app/src/people.ts';
import { isPlace, isPlan, placeWords, planWords } from '../app/src/plans.ts';
import { isText, isTextType, ofParagraphs, plainOf } from '../app/src/texts.ts';
import { Stage, type Message, type Person } from './stage.ts';

export type Outcome = 'passed' | 'failed' | 'unplayable';
/** A step that was played. `how`: what the product was asked, or how an expectation was looked up. */
export interface Played { i: number; ok: boolean; how: string; why?: string; /** Where the product shows what it did: whose page, of which aggregate. */ page?: { user: string; roles: string[]; aggregate: string; id?: string } }
export interface Result { test: string; context: string; outcome: Outcome; why?: string; step?: number; ms: number; steps: Played[] }

class Unplayable extends Error {}
class Failed extends Error {}
const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1), id = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;
const utc = (t: string) => new Date(t + (t.length === 10 ? 'T00:00:00Z' : /Z$/.test(t) ? '' : t.length === 16 ? ':00Z' : 'Z')).toISOString();
const name = (m: Message) => String(m['type']).split(/[.+]/).at(-1)!;
/** How .NET writes a time span: 1.02:00:00. */
const span = (ms: number) => { const p = (n: number) => String(n).padStart(2, '0'), a = Math.abs(ms), d = Math.floor(a / 864e5), rest = a % 1000; return `${ms < 0 ? '-' : ''}${d ? `${d}.` : ''}${p(Math.floor(a / 36e5) % 24)}:${p(Math.floor(a / 6e4) % 60)}:${p(Math.floor(a / 1e3) % 60)}${rest ? `.${String(rest).padStart(3, '0')}` : ''}`; };
const literal = (l: LiteralIR): unknown => { switch (l.kind) { case 'int': case 'decimal': return Number(l.value); case 'duration': return span(l.ms); case 'datetime': return utc(l.value); case 'date': return l.value.slice(0, 10); case 'null': return null; default: return l.value; } };
const spanMs = (s: string) => { const m = /^(-)?(?:(\d+)\.)?(\d\d):(\d\d):(\d\d)(?:\.(\d+))?$/.exec(s); return m ? (m[1] ? -1 : 1) * ((((+(m[2] ?? 0) * 24 + +m[3]!) * 60 + +m[4]!) * 60 + +m[5]!) * 1000 + +(m[6] ?? '0').padEnd(3, '0').slice(0, 3)) : undefined; };
/** Whether the product's JSON says what the test expects; times are compared as moments, a missing value is null. */
export function agrees(got: unknown, want: unknown): boolean {
    got ??= null; want ??= null;
    if (got === want) return true;
    if (Array.isArray(got) && Array.isArray(want)) { const w = want; return got.length === w.length && got.every((x, i) => agrees(x, w[i])); }
    if (typeof got === 'string' && typeof want === 'string') {
        if (/^\d{4}-\d\d-\d\d/.test(got) && /^\d{4}-\d\d-\d\d/.test(want)) return Date.parse(got) === Date.parse(want);
        const a = spanMs(got), b = spanMs(want); return a !== undefined && a === b;
    }
    // a value object with one member is written as the member
    return typeof got === 'number' && typeof want === 'string' && String(got) === want;
}
export const show = (v: unknown) => v === null || v === undefined ? 'nothing' : typeof v === 'string' ? v : isText(v) ? `“${plainOf(v)}”` : isPlan(v) ? planWords(v) : isPlace(v) ? placeWords(v) : JSON.stringify(v);
/** A test gives a formatted text as its words: one paragraph, with an id nobody knows, as the .NET test makes it. */
const asText = (v: unknown) => typeof v === 'string' ? ofParagraphs([v], undefined, () => randomBytes(4).toString('hex')) : v ?? null;

/**
 * The person each name of the test is on the product: with the roles the model declares for them, otherwise the fewest that may do what
 * the test has them do.
 */
export function cast(c: ContextIR, t: TestIR): Map<string, string[]> {
    const does = new Map<string, Set<string>>(), declared = new Map<string, string[]>();
    for (const s of t.steps) if ((s.kind === 'given' || s.kind === 'when') && !c.commands.find(x => x.name === s.command)?.internal) { const u = s.user ?? 'someone', { claims } = s; does.set(u, (does.get(u) ?? new Set()).add(s.command)); if (claims) declared.set(u, claims); }
    const may = (cmd: string) => c.roles.flatMap(r => { const g = r.grants.filter(x => x.action === 'execute' && x.targets.some(y => y.kind === 'command' && y.name === cmd)); return g.length ? [{ claim: r.claim, free: g.some(x => !x.condition) }] : []; });
    return new Map([...does].map(([who, commands]) => {
        const known = declared.get(who); if (known) return [who, known];
        const roles = new Set<string>(), left = [...commands].map(may).filter(m => m.length);
        for (const m of left.sort((a, b) => a.length - b.length)) if (!m.some(r => roles.has(r.claim))) roles.add((m.find(r => r.free) ?? m[0]!).claim);
        return [who, [...roles]];
    }));
}

export class Play {
    readonly people: Map<string, string[]>; readonly tenant = Stage.tenant(); readonly steps: Played[] = [];
    readonly c: ContextIR; private i = 0; private began = 0; private started = performance.now(); private over: { outcome: Outcome; why?: string; step?: number } | undefined;
    /** Test names → the product's ids, and which aggregate an id is. */
    private bound = new Map<string, string>(); private latest = new Map<string, string>(); private kind = new Map<string, string>();
    private since: Message[] = []; private last: { error?: string; target?: string; own?: string } | undefined; private seen = 0; private position = ''; private acts: Person | undefined;
    constructor(private readonly stage: Stage, private readonly url: string, private readonly model: ModelIR, context: string, readonly test: TestIR) {
        const c = model.contexts.find(x => x.name === context); if (!c) throw new Error(`no context ${context}`); this.c = c; this.people = cast(c, test);
    }
    /** What an event is of: its aggregate first, an entity in the middle. */
    private path(m: Message) { const t = String(m['type']); return eventId(this.model.contexts, t).slice(4 + t.lastIndexOf('.', t.indexOf('+')) + 1).split('.'); }
    private aggregate(m: Message) { return this.path(m)[0]!; }
    get next(): TestStepIR | undefined { return this.over ? undefined : this.test.steps[this.i]; }
    get result(): Result { return { test: this.test.name, context: this.c.name, ms: Math.round(performance.now() - this.started), steps: this.steps, ...(this.over ?? { outcome: 'passed' as const }) }; }

    /** Opens the test's own world: a tenant where nothing has happened, at the test's own time, with the workers held. */
    async begin() {
        const first = this.test.steps.find(s => 'time' in s && s.time) as { time?: string } | undefined, at = first?.time ? utc(first.time) : this.stage.state?.['clock']?.now ?? new Date().toISOString();
        this.stage.say({ t: 'test', what: 'begin', at: Date.now(), test: this.test.name, context: this.c.name, tenant: this.tenant, people: Object.fromEntries(this.people), steps: this.test.steps.length });
        this.began = this.stage.log.at(-1)!.n; this.seen = this.began; this.stage.playing = true; this.stage.seat(onStage(this.people), this.tenant);
        await this.does({ what: 'lists', hold: false }); await this.does({ what: 'story', tenant: this.tenant, at });
        if (this.c.tenancy === 'global') this.end('unplayable', `${this.c.name} has no tenants, so its tests would see each other's data.`);
    }
    /** The product goes back to its own time and work. */
    async leave() { this.stage.playing = false; this.stage.seat([]); await this.stage.ask({ what: 'end-story' }); }

    /** Plays one step; undefined when the test is over. */
    async step(): Promise<Played | undefined> {
        const s = this.next; if (!s) return undefined; const i = this.i++; let p: Played; this.stage.say({ t: 'test', what: 'doing', at: Date.now(), i });
        try { p = { i, ok: true, how: await this.play(s) }; if (this.i === this.test.steps.length) this.end('passed'); }
        catch (e) {
            if (!(e instanceof Failed) && !(e instanceof Unplayable)) throw e;
            p = { i, ok: false, how: s.kind, why: e.message }; this.end(e instanceof Failed ? 'failed' : 'unplayable', e.message, i);
        }
        if ((s.kind === 'given' || s.kind === 'when') && this.acts) p.page = { user: this.acts.user, roles: this.acts.roles, aggregate: this.c.commands.find(x => x.name === s.command)!.aggregate, ...(this.last?.target && !this.last.error ? { id: this.last.target } : {}) };
        this.steps.push(p); this.stage.say({ t: 'test', what: 'step', at: Date.now(), ...p }); if (this.over) this.stage.say({ t: 'test', what: 'end', at: Date.now(), ...this.over, names: Object.fromEntries(this.bound) });
        return p;
    }
    async all() { await this.begin(); while (await this.step()) { /* next */ } await this.leave(); return this.result; }
    private end(outcome: Outcome, why?: string, step?: number) { this.stage.playing = false; this.over = { outcome, ...(why ? { why } : {}), ...(step !== undefined ? { step } : {}) }; }

    // ---- what a step does ----
    private async play(s: TestStepIR): Promise<string> {
        switch (s.kind) {
            case 'given': case 'when': return this.run(s);
            case 'ok': if (this.last?.error) throw new Failed(`it was refused: ${this.last.error}`); return 'the answer';
            case 'error': { const want = s.code ?? s.error!.name, got = this.last?.error; if (!got) throw new Failed(`${want} expected, the product allowed it`); if (got !== want && got.split('.').at(-1) !== want) throw new Failed(`${want} expected, the product says ${got}`); return `the answer: ${got}`; }
            case 'nothing': if (this.last?.error) throw new Failed(`it was refused: ${this.last.error}`); if (this.since.length) throw new Failed(`it recorded ${this.since.map(name).join(', ')}`); return 'the recorded events';
            case 'emits': return this.emits(s);
            case 'state': return this.state(s);
            case 'later': await this.does({ what: 'time', ms: s.ms }); return this.drain();
            case 'reactions': return this.drain();
            case 'waits': return this.waits(s.command);
            case 'runs': return this.runs(s.command);
            case 'finding': return this.finding(s);
            case 'list': return this.list(s);
            case 'upcast': case 'reads': throw new Unplayable('an event as an older version stored it: the product has no way to store one today, only the .NET test does');
        }
    }
    private async does(m: Record<string, unknown>) { const a = await this.stage.ask(m); if (!a.ok) throw new Failed(`the host did not do “${String(m['what'])}”: ${a.why}`); }
    /** The events recorded in this test's tenant since the last look. Any answer of the probe comes after all of them. */
    private async recorded() {
        await this.does({ what: 'sync' });
        const l = this.stage.log.filter(m => m.n > this.seen && m.t === 'event' && m['tenant'] === this.tenant); this.seen = this.stage.log.at(-1)?.n ?? this.seen;
        for (const e of l) { this.kind.set(e['stream'], this.aggregate(e)); this.position = e['position']; }
        return l;
    }
    private waiting() { return ((this.stage.state?.['waiting'] ?? []) as { id: string; reaction: string; stream: string; dueAt: string; error: string | null }[]); }
    /** What of this name is due, each stream in its order. */
    private due(reaction: string) { const now = Date.parse(this.stage.state!['clock'].now); return this.waiting().filter(w => w.reaction === reaction && Date.parse(w.dueAt) <= now); }

    private value(v: { literal?: LiteralIR; binding?: string; items?: { literal?: LiteralIR; binding?: string }[] }): unknown { return v.items ? v.items.map(x => this.value(x)) : v.literal ? literal(v.literal) : this.bound.get(v.binding!) ?? v.binding!; }
    /** The body: every input the test gives; one it leaves out is null, which the product reads as "none". */
    private body(x: CommandIR, values: TestValueIR[]) {
        const given = new Map(values.map(v => [v.field, this.value(v)])), isPhoto = (t: TypeIR) => t.kind === 'builtin' && t.name === 'Photo';
        if (x.inputs.some(f => isPhoto(f.type) && given.get(f.name))) throw new Unplayable('it gives a photo, and a test of the model has no file');
        return { photo: x.inputs.some(f => isPhoto(f.type)), values: Object.fromEntries(x.inputs.filter(f => !isPhoto(f.type) && (given.has(f.name) || f.type.optional)).map(f => [f.name, isTextType(f.type) ? asText(given.get(f.name)) : given.get(f.name) ?? null])) as Record<string, unknown> };
    }

    private async run(s: Extract<TestStepIR, { kind: 'given' | 'when' }>): Promise<string> {
        const x = this.c.commands.find(y => y.name === s.command)!, target = s.target ? this.bound.get(s.target) : this.latest.get(x.aggregate), who = s.user ?? 'someone';
        if (s.time) await this.does({ what: 'at', at: utc(s.time) });
        // a rule that counts a list's rows means the list as it is by then; on the product a list follows a moment later
        if (x.count || x.loads || x.inCode || x.does) await this.does({ what: 'lists-follow' });
        await this.recorded();
        let how: string;
        if (x.internal) how = await this.letGo(x, target, s.values);
        else {
            const roles = this.people.get(who) ?? []; if (!roles.length && !s.claims) throw new Unplayable(`no role of the model may ${x.name}, so nobody can on the product`);
            const [verb, path] = this.at(routeOf.command(this.c, x)), b = this.body(x, s.values), p = { user: who, roles, tenant: this.tenant };
            this.acts = p;
            const url = path.replace(/\{(\w+)\}/g, (_, n: string) => { const v = n === lower(x.aggregate) ? target : b.values[n]; if (typeof v !== 'string') throw new Failed(`${x.name} needs a ${n}, and the test has none yet`); delete b.values[n]; return encodeURIComponent(v); });
            const a = await this.http(p, verb, url, b.values, b.photo);
            this.since = await this.recorded();
            const mine = this.since.find(e => this.aggregate(e) === x.aggregate) ?? this.since[0];
            this.last = { ...(a.error ? { error: a.error } : {}), ...(mine ? { target: mine['stream'], own: this.aggregate(mine) } : target ? { target } : {}) };
            how = `${verb} ${path} as ${who} (${roles.join(', ')}): ${a.status}${a.error ? ` ${a.error}` : ''}`;
        }
        if (this.last?.error && s.kind === 'given') throw new Failed(`${x.name} was refused: ${this.last.error}`);
        if (this.last?.target && !this.last.error) { this.latest.set(x.aggregate, this.last.target); if (s.bind || x.kind === 'create') this.bound.set(s.bind ?? nameFor(x.aggregate, this.bound), this.last.target); }
        return how;
    }
    /** A command only the product itself runs: the test gives it at a time, the lens lets the waiting reaction or timer go. */
    private async letGo(x: CommandIR, target: string | undefined, values: TestValueIR[]): Promise<string> {
        const all = this.waiting().filter(w => w.reaction === x.name), w = all.find(y => y.stream === target) ?? (all.length === 1 ? all[0] : undefined), now = Date.parse(this.stage.state!['clock'].now);
        if (!w) throw new Unplayable(x.reactsTo ? `only the product itself runs ${x.name}, after ${x.reactsTo.event}, and it doesn't wait here` : `only the product itself runs ${x.name}`);
        if (Date.parse(w.dueAt) > now) throw new Unplayable(`the product runs ${x.name} when it is due, at ${w.dueAt.slice(0, 16).replace('T', ' ')}, and not before`);
        if (values.length) throw new Unplayable(`only the product itself runs ${x.name}, with values of its own instead of the test's`);
        await this.does({ what: 'run', event: w.id, reaction: x.name });
        const error = await this.quiet(y => y.id === w.id && y.reaction === x.name);
        this.since = await this.recorded(); this.last = { ...(error ? { error } : {}), target: w.stream, own: x.aggregate };
        return `the waiting ${x.name} was let go`;
    }
    /** Waits until none of this work waits any more; the reason it was refused or failed for, if it was. */
    private async quiet(of: (w: { id: string; reaction: string }) => boolean): Promise<string | undefined> {
        const from = this.seen;
        for (let i = 0; i < 400; i++) {
            await this.does({ what: 'sync' }); const w = this.waiting().find(of); if (w?.error) return w.error; if (!w) break; await new Promise(r => setTimeout(r, 15));
        }
        const bad = this.stage.log.find(m => m.n > from && m.t === 'span' && m['tags']?.['tarol.reaction'] && m['tags']['tarol.verdict'] !== 'Done');
        return bad && `${bad['tags']['tarol.reaction']}: ${bad['why'] ?? bad['tags']['tarol.verdict']}`;
    }
    private async drain(): Promise<string> {
        await this.recorded(); const from = this.seen; await this.does({ what: 'run-all', patient: true });
        this.since = await this.recorded(); this.last = undefined;
        const w = this.waiting().find(y => y.error), bad = this.stage.log.find(m => m.n > from && m.t === 'span' && m['tags']?.['tarol.reaction'] && m['tags']['tarol.verdict'] !== 'Done');
        if (w ?? bad) throw new Failed(`the reaction ${w ? `${w.reaction} failed: ${w.error}` : `${bad!['tags']['tarol.reaction']} was given up: ${bad!['why'] ?? bad!['tags']['tarol.verdict']}`}`);
        return this.since.length ? `what was due ran and recorded ${this.since.map(name).join(', ')}` : 'nothing was due, or it changed nothing';
    }

    /** `then waits IssueInvoice`: it is due and nobody has run it. */
    private async waits(reaction: string): Promise<string> {
        await this.recorded(); if (this.due(reaction).length) return 'the waiting work';
        const later = this.waiting().find(w => w.reaction === reaction), others = [...new Set(this.waiting().map(w => w.reaction))];
        throw new Failed(later ? `${reaction} is due at ${later.dueAt.slice(0, 16).replace('T', ' ')}, and not before` : `${reaction} does not wait; ${others.length ? `${others.join(', ')} do${others.length > 1 ? '' : 'es'}` : 'nothing does'}`);
    }
    /** `then runs IssueInvoice`: what of it is due runs, and nothing else; what that causes waits. */
    private async runs(reaction: string): Promise<string> {
        await this.waits(reaction); const all = this.due(reaction);
        for (const w of all) {
            await this.does({ what: 'run', event: w.id, reaction }); const error = await this.quiet(y => y.id === w.id && y.reaction === reaction);
            if (error) throw new Failed(`the reaction ${reaction} failed: ${error}`);
        }
        this.since = await this.recorded(); this.last = undefined;
        return `${reaction} was let go${all.length > 1 ? ` ${all.length} times` : ''}, and ${this.since.length ? `recorded ${this.since.map(name).join(', ')}` : 'changed nothing'}`;
    }

    // ---- what a step expects ----
    private emits(s: Extract<TestStepIR, { kind: 'emits' }>): string {
        if (this.last?.error) throw new Failed(`it was refused: ${this.last.error}`);
        const found = this.since.filter(m => name(m) === s.event && (s.entity ? this.path(m).at(-2) === s.entity : !this.last?.own || this.aggregate(m) === this.last.own));
        if (found.length !== 1) throw new Failed(`${found.length ? `${found.length} ${s.event}, one expected` : `no ${s.event}`}; recorded: ${this.since.map(name).join(', ') || 'nothing'}`);
        for (const v of s.values) { const got = found[0]!['data'][v.field], want = this.value(v); if (!agrees(got, want)) throw new Failed(`${s.event}.${v.field} is ${show(got)}, the test expects ${show(want)}`); }
        // what a reaction created has a name from here on
        const stream = found[0]!['stream'] as string; if (s.bind) { this.bound.set(s.bind, stream); this.latest.set(this.aggregate(found[0]!), stream); }
        return 'the recorded events';
    }
    private async state(s: Extract<TestStepIR, { kind: 'state' }>): Promise<string> {
        const target = s.target ? this.bound.get(s.target) : this.last?.target; if (!target) throw new Failed(this.last?.error ? `it was refused: ${this.last.error}` : 'nothing to look at');
        const a = this.kind.get(target)!, view = this.c.views.find(v => v.aggregate === a && (v.fields.includes('state') || v.fields.includes('all')) && /\{\w+\}$/.test(routeOf.view(this.c, v)));
        if (view) for (const p of this.readers(view.name, view.aggregate, view.restricted)) {
            const r = await this.http(p, 'GET', this.at(routeOf.view(this.c, view))[1].replace(/\{\w+\}$/, target));
            if (r.status === 200 && r.json?.state !== undefined) { if (r.json.state !== s.state) throw new Failed(`the state is ${r.json.state}, the test expects ${s.state}`); return `${view.name}, read by ${p.user}`; }
        }
        // nobody can look at it: what the recorded events say
        const of = this.c.aggregates.find(x => x.name === a)!, to = this.stage.log.filter(m => m.t === 'event' && m['tenant'] === this.tenant && m['stream'] === target).map(m => this.path(m).length === 2 ? of.events.find(e => e.name === name(m))?.to : undefined).filter(x => x !== undefined).at(-1);
        if (to !== s.state) throw new Failed(`the state is ${to ?? 'unknown'} by its events, the test expects ${s.state}`);
        return 'the recorded events (no view shows this state)';
    }
    /** Who can read something: the people of the test whose roles allow it, else somebody with a role that allows it without a condition. */
    private readers(what: string, aggregate: string, restricted = false): Person[] {
        const may = (g: GrantIR) => g.action === 'read' && g.targets.some(t => t.name === what && t.kind !== 'aggregate' || t.kind === 'aggregate' && t.name === aggregate && !restricted);
        const roles = this.c.roles.filter(r => r.grants.some(may)), free = roles.find(r => r.grants.some(g => may(g) && !g.condition)), out: Person[] = [];
        if (free) out.push({ user: [...this.people].find(([, r]) => r.includes(free.claim))?.[0] ?? lower(free.name), roles: [free.claim], tenant: this.tenant });
        for (const [user, has] of this.people) { const r = roles.filter(x => has.includes(x.claim)); if (r.length && !out.some(p => p.user === user)) out.push({ user, roles: r.map(x => x.claim), tenant: this.tenant }); }
        return out;
    }
    private async rows(path: string, who: Person[], query: URLSearchParams): Promise<Record<string, unknown>[]> {
        const out = new Map<string, Record<string, unknown>>(); let after: string | null = null, allowed = false, refusal = '';
        for (const p of who) do {
            const q = new URLSearchParams(query); q.set('limit', '200'); if (after) q.set('after', after);
            let r = await this.http(p, 'GET', `${path}?${q}`); for (let i = 0; r.stale && i < 3; i++) r = await this.http(p, 'GET', `${path}?${q}`);
            if (r.stale) throw new Failed('the list had not caught up after 8 seconds');
            if (r.status !== 200) { refusal = `${r.status} ${r.error ?? ''}`.trim(); after = null; break; }
            allowed = true; after = r.json.next ?? null; for (const x of r.json.items as Record<string, unknown>[]) out.set(`${x['id']} ${x['code'] ?? ''}`, x);
        } while (after);
        if (!allowed) throw new Failed(`nobody could read ${path}: ${refusal || 'no role may'}`);
        return [...out.values()];
    }
    private async list(s: Extract<TestStepIR, { kind: 'list' }>): Promise<string> {
        const l = this.c.lists.find(x => x.name === s.list); if (!l) throw new Unplayable(`${s.list} is a list of another context`);
        let who = this.readers(l.name, l.aggregate); if (!who.length) throw new Unplayable(`no role of this test may read ${l.name}`);
        // a list that shows each caller their own rows is read by everybody, any other by one who sees all of it
        if (l.forCaller) { const claims = new Set(this.c.roles.filter(r => r.grants.some(g => g.action === 'read' && g.targets.some(t => t.name === l.name || t.kind === 'aggregate' && t.name === l.aggregate))).map(r => r.claim)); who = [...this.names()].map(user => ({ user, roles: [...claims], tenant: this.tenant })); } else who = who.slice(0, 1);
        const query = new URLSearchParams(), rest: ListConditionIR[] = [];
        for (const x of s.conditions) { const v = this.value(x); if (x.op === '==' && v !== null && l.filters.includes(x.column)) query.append(x.column, String(v)); else rest.push(x); }
        const ops: Record<string, (a: any, b: any) => boolean> = { '==': (a, b) => Array.isArray(a) ? a.some(y => agrees(y, b)) : agrees(a, b), '>=': (a, b) => a !== null && this.order(a, b) >= 0, '<=': (a, b) => a !== null && this.order(a, b) <= 0, '>': (a, b) => a !== null && this.order(a, b) > 0, '<': (a, b) => a !== null && this.order(a, b) < 0 };
        const rows = (await this.rows(this.at(routeOf.list(this.c, l))[1], who, query)).filter(r => (!s.target || r['id'] === this.bound.get(s.target)) && rest.every(x => ops[x.op]!(r[x.column] ?? null, this.value(x))));
        const how = `${l.name}${query.size ? `?${query}` : ''}, read by ${who.map(p => p.user).join(', ')}`;
        if (s.count !== undefined && !s.row) { if (rows.length !== s.count) throw new Failed(`${l.name} has ${rows.length} such rows, the test expects ${s.count}`); return how; }
        if (rows.length !== 1) throw new Failed(`${l.name} has ${rows.length} such rows, the test expects one`);
        for (const v of s.values) {
            const rolled = l.columns.find(x => x.name === v.field)?.rollup, sorted = (x: unknown) => rolled && Array.isArray(x) ? [...x].sort() : x, got = rows[0]![v.field], want = this.value(v);
            if (!agrees(sorted(got), sorted(want))) throw new Failed(`${l.name}.${v.field} is ${show(got)}, the test expects ${show(want)}`);
        }
        return how;
    }
    /** Everybody the test names, also as a value (an assignee). */
    private names() { const n = new Set([...this.people.keys()]); for (const s of this.test.steps) if ('user' in s && s.user) n.add(s.user); for (const s of this.test.steps) if (s.kind === 'given' || s.kind === 'when') for (const v of s.values) for (const x of v.items ?? [v]) if (x.literal?.kind === 'string' && this.isUser(s.command, v.field)) n.add(x.literal.value); return n; }
    private isUser(command: string, field: string) { const t = this.c.commands.find(x => x.name === command)?.inputs.find(f => f.name === field)?.type, e = t?.kind === 'list' ? t.element : t; return e?.kind === 'builtin' && e.name === 'User'; }
    private order(a: unknown, b: unknown): number { const rank = (v: unknown) => { for (const e of this.c.enums) { const i = e.members.findIndex(m => m.name === v); if (i >= 0) return i; } return undefined; }, x = rank(a), y = rank(b); return x !== undefined && y !== undefined ? x - y : typeof a === 'string' && typeof b === 'string' ? (spanMs(a) ?? Date.parse(a)) - (spanMs(b) ?? Date.parse(b)) : Number(a) - Number(b); }
    private async finding(s: Extract<TestStepIR, { kind: 'finding' }>): Promise<string> {
        const f = this.c.findings.find(x => x.code === s.code)!, target = s.target ? this.bound.get(s.target)! : this.latest.get(f.aggregate)!, who = this.readers(f.aggregate, f.aggregate); if (!who.length) throw new Unplayable(`no role of this test may read ${f.aggregate}`);
        const at = this.stage.host!.findings?.split(' ')[1], now = this.stage.state!['clock'].now as string; if (!at) throw new Unplayable('the host doesn\'t map the findings (MapTarolFindings)');
        if (s.time) await this.does({ what: 'at', at: utc(s.time) });
        const rows = await this.rows(at, who.slice(0, 1), new URLSearchParams({ code: s.code, id: target })); if (s.time) await this.does({ what: 'at', at: now });
        if (rows.length > 0 === s.no) throw new Failed(`${s.no ? 'the product has the' : 'the product has no'} finding ${s.code}`);
        return `the findings, read by ${who[0]!.user}`;
    }

    // ---- the product's API ----
    /** Where the host put a route of the model: as the model says, or below a group. */
    private at(route: string): [verb: string, path: string] {
        const plain = (r: string) => r.replace(/\{[^}]*\}/g, '{}').replace(/\/$/, ''), [verb, path] = route.split(' ') as [string, string], all = this.stage.host!.routes.map(r => r.split(' ') as [string, string]).filter(r => r[0] === verb), w = plain(path);
        const hit = all.find(r => plain(r[1]) === w) ?? all.filter(r => plain(r[1]).endsWith(w)).sort((a, b) => a[1].length - b[1].length)[0]; if (!hit) throw new Unplayable(`the host doesn't map ${route}`);
        return [verb, plain(hit[1]).slice(0, plain(hit[1]).length - w.length) + path];
    }
    private async http(p: Person, method: string, path: string, body?: Record<string, unknown>, form = false) {
        const trace = randomBytes(16).toString('hex'), headers: Record<string, string> = { ...this.stage.signIn(p), traceparent: `00-${trace}-${randomBytes(8).toString('hex')}-01` }; let sent: BodyInit | undefined;
        if (method === 'GET') { if (this.position) headers['tarol-read-after'] = this.position; }
        else if (form) { const f = new FormData(); f.set('input', new Blob([JSON.stringify(body ?? {})], { type: 'application/json' })); sent = f; }
        else { headers['content-type'] = 'application/json'; sent = JSON.stringify(body ?? {}); }
        const [route] = path.split('?'); this.stage.say({ t: 'request', at: Date.now(), by: p.user, method, path: route, trace, body: body ?? null });
        const began = performance.now(), r = await fetch(`${this.url}${path}`, { method, headers, ...(sent !== undefined ? { body: sent } : {}), redirect: 'manual' });
        const text = await r.text(); let json: any; try { json = text ? JSON.parse(text) : undefined; } catch { /* not JSON */ }
        const error = r.status >= 400 ? String(json?.code ?? Object.values(json?.errors ?? {}).flat()[0] ?? r.status) : undefined;
        this.stage.say({ t: 'response', at: Date.now(), method, path: route, trace, status: r.status, ms: Math.round(performance.now() - began), rows: json?.items?.length, code: error, detail: error ? json : undefined });
        return { status: r.status, json, stale: r.headers.get('tarol-stale') === 'true', ...(error ? { error } : {}) };
    }
}
/** Every test of the model, or those named. */
export const testsOf = (model: ModelIR, names: string[] = []) => model.contexts.flatMap(c => c.tests.filter(t => !names.length || names.includes(t.name) || names.includes(`${c.name}.${t.name}`)).map(t => ({ context: c.name, test: t })));
export type { AggregateIR };
