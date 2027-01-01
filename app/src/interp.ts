// Runs a Tarol model without generating or compiling anything: commands, guards, events, reactions, timers, uniqueness,
// lists with their rollups, findings and the model's own tests, read from the IR. A prototype: what is written in C#
// (rules "implemented in code", loads, does) has no body here and stops the step, unless a stand-in is given.
import { nameFor } from './model';
import { Formatted, checkText, emptyText, isText, isTextType, ofParagraphs, textWrites } from './texts';
import { Place, Plan, checkPlace, checkPlan, existing, isPlace, isPlaceType, isPlan, isPlanType, planWrites, thingWords, type Checked, type PlanOf, type RawSheet, type Size } from './plans';
import { nextUpcast, readField, storedEvent } from '../../../Tarol-Language/packages/language/src/ir.js';
import type { AggregateIR, CommandIR, ContextIR, EntityIR, ErrorRef, EventIR, ExprIR, ForEachIR, ListIR, LiteralIR, ModelIR, PlaceThingIR, ReadIR, RollupIR, RoleIR, TestIR, TypeIR } from '../../../Tarol-Language/packages/language/src/ir.js';

export class Time { constructor(readonly ms: number) {} toString() { return new Date(this.ms).toISOString().slice(0, 16).replace('T', ' '); } }
export class Day { constructor(readonly day: number) {} toString() { return new Date(this.day * 864e5).toISOString().slice(0, 10); } }
export class Span { constructor(readonly ms: number) {} toString() { return spanText(this.ms); } }
export function spanText(ms: number): string {
    if (ms === 0) return '0';
    const sign = ms < 0 ? '−' : ''; let r = Math.abs(ms); const out: string[] = [];
    for (const [u, n] of [['d', 864e5], ['h', 36e5], ['min', 6e4], ['s', 1e3], ['ms', 1]] as const) { const c = Math.floor(r / n); if (c) out.push(`${c} ${u}`); r -= c * n; }
    return sign + out.slice(0, 2).join(' ');
}
export type Value = null | string | number | boolean | Time | Day | Span | Formatted | Plan | Place | Value[] | { [k: string]: Value };
type Rec = { [k: string]: Value };

export interface Instance { id: string; ctx: string; type: string; state: string | null; fields: Rec; version: number }
export interface Fact { seq: number; at: number; ctx: string; aggregate: string; entity?: string; event: string; stream: string; /** The entity it is about, by its id. */ item?: string; data: Rec; by: string; cause?: number; from?: string | null; to?: string | null }
export interface Check { kind: 'required' | 'frozen' | 'skip' | 'transition' | 'let' | 'guard' | 'text' | 'plan' | 'place' | 'when' | 'unique' | 'invariant' | 'access'; name: string; ok: boolean; expr?: ExprIR; note?: string; value?: Value; error?: string }
export interface Run {
    ctx: string; command: string; user: string; at: number; input: Rec; target?: string; created?: string;
    checks: Check[]; facts: Fact[]; error?: { name: string; code: string }; skipped?: boolean; causedBy?: Fact; pending: Pending[];
    /** The aggregates it asked for that are not in this world. */ missing: string[];
}
export interface Pending { at: number; ctx: string; command: string; input: Rec; target?: string; cause: Fact; timed: boolean }
export class NeedsCode extends Error {}
class Refused extends Error { constructor(readonly code: string, readonly errorName: string) { super(code); } }

export type StandIns = Record<string, (...args: Value[]) => Value>;
const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);
/** What the product stores as one piece of JSON: equal when it is. */
const isJson = (v: Value): v is Formatted | Plan | Place => v instanceof Formatted || v instanceof Plan || v instanceof Place;
const isRec = (v: Value): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Time) && !(v instanceof Day) && !(v instanceof Span) && !isJson(v);
/** A formatted text as the product's JSON has it, or words, as the model's value. */
const asText = (v: Value): Value => isText(v) ? new Formatted(v) : typeof v === 'string' ? new Formatted(ofParagraphs([v])) : v;
/** The same by the shape of the JSON, where no type says what it is. */
const byShape = (v: Value): Value => isText(v) ? new Formatted(v) : isPlan(v) ? new Plan(v) : isPlace(v) ? new Place(v) : v;
const asInput = (t: TypeIR, v: Value): Value => isTextType(t) ? asText(v) : isPlanType(t) && isPlan(v) || isPlaceType(t) && isPlace(v) ? byShape(v) : v;
const num = (v: Value): number => v instanceof Time || v instanceof Span ? v.ms : v instanceof Day ? v.day : typeof v === 'number' ? v : NaN;
export function same(a: Value | undefined, b: Value | undefined): boolean {
    a ??= null; b ??= null;
    if (a === b) return true;
    if (a === null || b === null) return false;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
    if (a instanceof Time && b instanceof Time || a instanceof Span && b instanceof Span) return a.ms === b.ms;
    if (a instanceof Day && b instanceof Day) return a.day === b.day;
    if (isJson(a) && isJson(b)) return a.constructor === b.constructor && a.json === b.json;
    if (isRec(a) && isRec(b)) { const k = new Set([...Object.keys(a), ...Object.keys(b)]); return [...k].every(x => same((a as Rec)[x], (b as Rec)[x])); }
    return false;
}
const parseTime = (t: string) => Date.parse(t + (t.length === 10 ? 'T00:00:00Z' : /Z$/.test(t) ? '' : t.length === 16 ? ':00Z' : 'Z'));
const round = (n: number) => Math.round(n * 1e9) / 1e9;

export function literal(l: LiteralIR): Value {
    switch (l.kind) {
        case 'int': case 'decimal': return Number(l.value);
        case 'duration': return new Span(l.ms);
        case 'string': case 'bool': return l.value;
        case 'null': return null;
        case 'date': return new Day(parseTime(l.value) / 864e5);
        case 'datetime': return new Time(parseTime(l.value));
    }
}
function initialOf(t: TypeIR): Value {
    if (t.kind === 'list') return [];
    if (t.optional) return null;
    if (isTextType(t)) return emptyText;
    if (t.kind === 'builtin' || t.kind === 'value') {
        const b = t.kind === 'builtin' ? t.name : t.base;
        if (b === 'Int' || b === 'Long' || b === 'Decimal') return 0;
        if (b === 'Bool') return false;
        if (b === 'Duration') return new Span(0);
    }
    return null;
}

interface Scope { ctx: ContextIR; names: Map<string, Value>; self?: Instance; entity?: { of: EntityIR; item: Rec }; reads?: Map<string, Instance | null>; row?: Rec; now: number; user: string; outer?: Scope }

export class World {
    instances = new Map<string, Instance>();
    facts: Fact[] = [];
    pending: Pending[] = [];
    now = parseTime('2026-01-05T09:00');
    /** The product recorded the texts, plans and places of what runs next: whether they may be saved is answered. */
    taken = false;
    /** How large the pictures are that were uploaded, by their id: on the product it stands in the file. */
    pictures = new Map<string, Size>();
    private count = new Map<string, number>();
    constructor(readonly model: ModelIR, readonly standIns: StandIns = {}) {}

    ctx(name: string): ContextIR { const c = this.model.contexts.find(x => x.name === name); if (!c) throw new Error(`no context ${name}`); return c; }
    agg(ctx: string, name: string): AggregateIR { const a = this.ctx(ctx).aggregates.find(x => x.name === name); if (!a) throw new Error(`no aggregate ${ctx}.${name}`); return a; }
    command(ctx: string, name: string): CommandIR { const a = this.ctx(ctx).commands.find(x => x.name === name); if (!a) throw new Error(`no command ${ctx}.${name}`); return a; }
    of(ctx: string, type: string): Instance[] { return [...this.instances.values()].filter(i => i.ctx === ctx && i.type === type); }

    snapshot() { return { i: [...this.instances].map(([k, v]) => [k, { ...v, fields: { ...v.fields } }] as const), f: this.facts.length, p: [...this.pending], n: this.now, c: [...this.count] }; }
    restore(s: ReturnType<World['snapshot']>) { this.instances = new Map(s.i.map(([k, v]) => [k, { ...v, fields: { ...v.fields } }])); this.facts = this.facts.slice(0, s.f); this.pending = [...s.p]; this.now = s.n; this.count = new Map(s.c); }

    /** The sheet a place is on, as far as one is here: a name for it. */
    sheetOf(p: Place): RawSheet | undefined {
        for (const i of this.instances.values()) for (const v of Object.values(i.fields)) if (v instanceof Plan) { const s = v.raw.sheets.find(x => x.id === p.raw.sheet); if (s) return s; }
        return undefined;
    }

    // ---- expressions ----
    private member(v: Value, name: string, s: Scope): Value {
        if (v === null || v === undefined) return null;
        if (typeof v === 'string') { const i = this.instances.get(v); if (i) return name === 'id' ? i.id : this.read(i, name, s); return name; }
        if (isRec(v)) {
            if (name in v) return v[name]!;
            const rec = typeof v['$type'] === 'string' ? s.ctx.records.find(r => r.name === v['$type']) : s.ctx.records.find(r => r.derived.some(d => d.name === name) && r.fields.every(f => f.type.optional || f.name in v));
            const d = rec?.derived.find(x => x.name === name);
            if (d) return this.eval(d.value, { ...s, names: new Map(Object.entries(v)), self: undefined });
        }
        return null;
    }
    read(i: Instance, name: string, s?: Scope): Value {
        if (name === 'state') return i.state;
        if (name === 'id') return i.id;
        if (name in i.fields) return i.fields[name]!;
        const c = this.ctx(i.ctx), a = this.agg(i.ctx, i.type), d = a.derived.find(x => x.name === name);
        if (d) return this.eval(d.value, { ctx: c, names: new Map(), self: i, now: s?.now ?? this.now, user: s?.user ?? '' });
        return null;
    }
    private has(i: Instance, name: string) { const a = this.agg(i.ctx, i.type); return name === 'state' && a.states.length > 0 || name in i.fields || a.fields.some(f => f.name === name) || a.derived.some(d => d.name === name) || a.entities.some(e => e.collection === name); }
    private path(head: string, segments: string[], s: Scope): Value {
        for (let o: Scope | undefined = s; o; o = o.outer) {
            let v: Value | undefined;
            if (o.names.has(head)) v = o.names.get(head)!;
            else if (o.row && head in o.row) v = o.row[head]!;
            else if (head === 'now') v = new Time(s.now);
            else if (head === 'today') v = new Day(Math.floor(s.now / 864e5));
            else if (head === 'currentUser') v = s.user;
            else if (head === 'this' && o.self) v = o.self.id;
            else if (o.reads?.has(head)) {
                const r = o.reads.get(head)!;
                if (segments.length === 0) return r?.id ?? null;
                const m = s.ctx.aggregates.concat(...this.model.contexts.map(c => c.aggregates)).find(a => a.name === head);
                if (m?.states.some(x => x.name === segments[0]) && !m.fields.some(f => f.name === segments[0])) return segments[0]!;
                if (!r) return null;
                return segments.slice(1).reduce((x, n) => this.member(x, n, s), this.read(r, segments[0]!, s));
            }
            else if (o.entity && head in o.entity.item) v = o.entity.item[head]!;
            else if (o.self && this.has(o.self, head)) v = this.read(o.self, head, s);
            if (v !== undefined) return segments.reduce((x, n) => this.member(x, n, s), v);
        }
        const constant = s.ctx.constants.find(c => c.name === head);
        if (constant) throw new NeedsCode(`${head} is a constant of the C# code`);
        // a state or an enum member, by itself or below its type or context
        return segments.at(-1) ?? head;
    }
    eval(e: ExprIR, s: Scope): Value {
        switch (e.kind) {
            case 'literal': return literal(e.literal);
            case 'path': return this.path(e.head, e.segments, s);
            case 'not': return !this.eval(e.operand, s);
            case 'stateIn': return e.states.includes(String(this.path('state', [], s)));
            case 'if': return this.eval(this.eval(e.condition, s) === true ? e.then : e.else, s);
            case 'lambda': throw new Error('a lambda outside a call');
            case 'across': {
                const l = this.list(e.list, s.ctx);
                const n = this.rows(l.ctx, l.list, s.now).filter(r => this.eval(e.where, { ctx: l.ctx, names: new Map(), row: r, now: s.now, user: s.user, outer: { ...s, names: new Map([...s.names, ...(s.self ? [['this', s.self.id] as const] : [])]) } }) === true).length;
                return e.fn === 'any' ? n > 0 : n;
            }
            case 'binary': {
                if (e.op === 'and') return this.eval(e.left, s) === true && this.eval(e.right, s) === true;
                if (e.op === 'or') return this.eval(e.left, s) === true || this.eval(e.right, s) === true;
                const a = this.eval(e.left, s), b = this.eval(e.right, s);
                if (e.op === '==') return same(a, b);
                if (e.op === '!=') return !same(a, b);
                if (e.op === '+' && (typeof a === 'string' || typeof b === 'string')) return `${a ?? ''}${b ?? ''}`;
                if (['<', '<=', '>', '>='].includes(e.op)) {
                    if (a === null || b === null) return false;
                    const [x, y] = typeof a === 'string' && typeof b === 'string' ? [this.enumRank(a, b, s.ctx), this.enumRank(b, a, s.ctx)] : [num(a), num(b)];
                    return e.op === '<' ? x < y : e.op === '<=' ? x <= y : e.op === '>' ? x > y : x >= y;
                }
                if (a === null || b === null) return null;
                const x = num(a), y = num(b);
                if (e.op === '-') {
                    if (a instanceof Time) return b instanceof Time ? new Span(x - y) : new Time(x - y);
                    if (a instanceof Day) return b instanceof Day ? new Span((x - y) * 864e5) : new Day(x - y / 864e5);
                    return a instanceof Span ? new Span(x - y) : round(x - y);
                }
                if (e.op === '+') {
                    if (a instanceof Time || b instanceof Time) return new Time(x + y);
                    if (a instanceof Day) return new Day(x + y / 864e5);
                    return a instanceof Span ? new Span(x + y) : round(x + y);
                }
                if (e.op === '*') return a instanceof Span || b instanceof Span ? new Span(x * y) : round(x * y);
                return a instanceof Span && !(b instanceof Span) ? new Span(x / y) : x / y;
            }
            case 'call': return this.call(e.fn, e.args, s);
        }
    }
    /** < 0, 0 or > 0: enums by their declaration, the rest by value. */
    private order(a: Value, b: Value, c: ContextIR): number { return typeof a === 'string' && typeof b === 'string' ? this.enumRank(a, b, c) - this.enumRank(b, a, c) : num(a) - num(b); }
    private enumRank(a: string, b: string, c: ContextIR): number {
        for (const en of c.enums) { const i = en.members.findIndex(m => m.name === a); if (i >= 0 && en.members.some(m => m.name === b)) return i; }
        for (const g of c.aggregates) { const i = g.states.findIndex(m => m.name === a); if (i >= 0 && g.states.some(m => m.name === b)) return i; }
        return a < b ? 0 : a > b ? 2 : 1;
    }
    private call(fn: string, args: ExprIR[], s: Scope): Value {
        const over = (): [Value[], ((x: Value) => Value) | undefined] => {
            const l = this.eval(args[0]!, s), f = args[1];
            return [Array.isArray(l) ? l : [], f?.kind === 'lambda' ? x => this.eval(f.body, { ...s, names: new Map([...s.names, [f.param, x]]) }) : undefined];
        };
        switch (fn) {
            case 'any': { const [l, f] = over(); return f ? l.some(x => f(x) === true) : l.length > 0; }
            case 'all': { const [l, f] = over(); return l.every(x => f!(x) === true); }
            case 'count': { const [l, f] = over(); return f ? l.filter(x => f(x) === true).length : l.length; }
            case 'sum': { const [l, f] = over(); const v = f ? l.map(f) : l; const t = v.reduce<number>((n, x) => n + num(x), 0); return v[0] instanceof Span ? new Span(t) : round(t); }
            case 'map': { const [l, f] = over(); return l.map(f!); }
            case 'filter': { const [l, f] = over(); return l.filter(x => f!(x) === true); }
            case 'min': case 'max': { const [a, b] = args.map(x => this.eval(x, s)) as [Value, Value]; return (fn === 'min') === (num(a) <= num(b)) ? a : b; }
            case 'days': return new Span(num(this.eval(args[0]!, s)) * 864e5);
            case 'addWorkingDays': {
                let t = num(this.eval(args[0]!, s)), n = num(this.eval(args[1]!, s));
                while (n > 0) { t += 864e5; const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) n--; }
                return new Time(t);
            }
        }
        const rule = s.ctx.rules.find(r => r.name === fn);
        // the claims of the model's roles, in every context, unless the model has a rule of that name
        if (!rule && fn === 'isRole') { const key = this.eval(args[0]!, s); return this.model.contexts.some(c => c.roles.some(r => r.claim === key)); }
        if (!rule && fn === 'mark') { const t = this.eval(args[0]!, s); return t instanceof Formatted ? t.mark : null; }
        if (!rule) throw new Error(`no rule ${fn}`);
        const values = args.map(a => this.eval(a, s));
        if (rule.formula) return this.eval(rule.formula, { ctx: s.ctx, names: new Map(rule.params.map((p, i) => [p.name, values[i]!])), now: s.now, user: s.user });
        const example = rule.examples.find(x => x.args.every((a, i) => same(literal(a), values[i])));
        if (example) return literal(example.result);
        const stand = this.standIns[`${s.ctx.name}.${fn}`];
        if (stand) return stand(...values);
        throw new NeedsCode(`${fn}(…) is implemented in C#, and no example covers these values`);
    }

    // ---- lists and findings ----
    list(name: string, c: ContextIR): { ctx: ContextIR; list: ListIR } {
        const own = c.lists.find(l => l.name === name);
        if (own) return { ctx: c, list: own };
        const [q, n] = name.includes('.') ? name.split('.') as [string, string] : ['', name];
        for (const x of this.model.contexts) { const l = x.lists.find(y => y.name === n); if (l && (!q || x.name === q)) return { ctx: x, list: l }; }
        throw new Error(`no list ${name}`);
    }
    rows(c: ContextIR, l: ListIR, now = this.now): Rec[] { return this.of(c.name, l.aggregate).map(i => this.row(c, l, i, now)); }
    row(c: ContextIR, l: ListIR, i: Instance, now = this.now): Rec {
        const row: Rec = {};
        const world = this;
        const define = (name: string, get: () => Value) => Object.defineProperty(row, name, { enumerable: true, configurable: true, get() { const v = get(); Object.defineProperty(row, name, { value: v, enumerable: true }); return v; } });
        define('id', () => i.id);
        // members the list doesn't show are readable too: a condition of a rollup reads the row's aggregate
        for (const f of [...Object.keys(i.fields), ...world.agg(i.ctx, i.type).derived.map(d => d.name), 'state']) define(f, () => world.read(i, f));
        for (const col of l.columns) {
            if (col.copy) define(col.name, () => {
                const ref = world.read(i, col.copy!.reference);
                const other = typeof ref === 'string' ? world.instances.get(ref) : undefined;
                if (!other) return null;
                const from = col.copy!.list ? world.list(col.copy!.list, c) : undefined;
                return from ? world.row(from.ctx, from.list, other, now)[col.copy!.member] ?? null : world.read(other, col.copy!.member);
            });
            else if (col.spot) { const { place, part } = col.spot; define(col.name, () => { const p = world.read(i, place); return p instanceof Place ? part === 'of' ? p.raw.of : p.raw.sheet : null; }); }
            else if (col.rollup) define(col.name, () => world.rollup(c, l, col.rollup!, i, row, now));
        }
        return row;
    }
    private rollup(c: ContextIR, l: ListIR, r: RollupIR, i: Instance, row: Rec, now: number): Value {
        const from = this.list(r.list, c);
        const cond = (e: ExprIR | undefined, x: Rec, cx: ContextIR) => !e || this.eval(e, { ctx: cx, names: new Map(), row: x, now, user: '' }) === true;
        // the row itself and, within a hierarchy, every row below it: each matched by its own columns
        const own: Rec[] = [row];
        if (r.within) {
            const mine = this.rows(c, l, now), seen = new Set([i.id]);
            for (let k = 0; k < own.length; k++) for (const x of mine) if (same(x[r.within], own[k]!['id']) && !seen.has(String(x['id'])) && cond(r.withinWhere, x, c)) { seen.add(String(x['id'])); own.push(x); }
        }
        const holds = (v: Value | undefined, k: Value) => k !== null && (Array.isArray(v) ? v.some(y => same(y, k)) : same(v, k));
        const rows = this.rows(from.ctx, from.list, now).filter(x => own.some(o => holds(x[r.by], o[r.on ?? 'id'] ?? null) && (!r.andBy || holds(x[r.andBy], o[r.andOn!] ?? null))) && cond(r.where, x, from.ctx));
        if (r.kind === 'count') return rows.length;
        const values = rows.flatMap(x => { const v = x[r.member!] ?? null; return Array.isArray(v) ? v : v === null ? [] : [v]; });
        if (r.kind === 'collect') return values.filter((v, n) => values.findIndex(y => same(v, y)) === n);
        return values.reduce<Value>((b, v) => b === null || (r.kind === 'max' ? this.order(v, b, from.ctx) > 0 : this.order(v, b, from.ctx) < 0) ? v : b, null);
    }
    findings(ctx: string, code: string, now = this.now): { id: string; severity: string; names: Rec }[] {
        const c = this.ctx(ctx), f = c.findings.find(x => x.code === code)!;
        if (!f.condition) throw new NeedsCode(`the finding ${code} is implemented in C#`);
        return this.of(ctx, f.aggregate).flatMap(i => {
            const s: Scope = { ctx: c, names: new Map([[f.item, i.id]]), now, user: '' };
            if (this.eval(f.condition!, s) !== true) return [];
            let sev = f.severity;
            while (sev.kind === 'if') sev = this.eval(sev.condition, s) === true ? sev.then : sev.else;
            return [{ id: i.id, severity: sev.severity, names: Object.fromEntries(f.names.map(n => [n.name, this.eval(n.value, s)])) }];
        });
    }

    // ---- commands ----
    private errorOf(r: ErrorRef): Refused { const e = this.ctx(r.context).errors.find(x => x.name === r.name && x.aggregate === r.aggregate); return new Refused(e?.code ?? r.name, r.name); }
    private grants(c: ContextIR, cmd: string, i?: Instance, input?: Rec, user = '', now = this.now) {
        return (r: RoleIR) => r.grants.filter(g => g.action === 'execute' && g.targets.some(t => t.kind === 'command' && t.name === cmd))
            .map(g => ({ g, ok: !g.condition || (!!i && this.eval(g.condition, { ctx: c, names: new Map(input ? [['input', input]] : []), self: i, now, user }) === true) }));
    }
    /** Whether a role may run a command on an instance: yes, no grant, or a grant whose condition doesn't hold. */
    access(ctx: string, role: string, cmd: string, user: string, i?: Instance): { ok: boolean; why?: string } {
        const c = this.ctx(ctx), r = c.roles.find(x => x.name === role);
        if (!r) return { ok: false, why: 'no such role' };
        const g = this.grants(c, cmd, i, undefined, user)(r);
        if (g.length === 0) return { ok: false, why: `${role} has no grant for ${cmd}` };
        if (g.some(x => x.ok) || this.command(ctx, cmd).kind !== 'change') return { ok: true };
        return { ok: false, why: g[0]!.g.error?.name ?? 'Forbidden' };
    }
    /** Which instance a command acts on: by id, by key, or the tenant's one. */
    find(ctx: string, cmd: CommandIR, input: Rec, target?: string): Instance | undefined {
        const a = this.agg(ctx, cmd.aggregate);
        if (a.perTenant) return this.of(ctx, a.name)[0];
        if (cmd.key) {
            const k = cmd.key.map(e => this.eval(e, { ctx: this.ctx(ctx), names: new Map([['input', input]]), now: this.now, user: '' }));
            return this.of(ctx, a.name).find(i => a.key.every((f, n) => same(i.fields[f], k[n])));
        }
        return target ? this.instances.get(target) : undefined;
    }
    private blank(ctx: string, a: AggregateIR): Instance {
        const n = (this.count.get(`${ctx}.${a.name}`) ?? 0) + 1;
        this.count.set(`${ctx}.${a.name}`, n);
        const fields: Rec = {};
        for (const f of a.fields) fields[f.name] = f.initial ? f.initial.kind === 'name' ? f.initial.name : literal(f.initial as LiteralIR) : initialOf(f.type);
        for (const e of a.entities) fields[e.collection] = [];
        return { id: `${a.name}#${n}`, ctx, type: a.name, state: a.states.find(s => s.initial)?.name ?? null, fields, version: 0 };
    }
    exec(ctx: string, name: string, given: Rec, o: { user?: string; target?: string; cause?: Fact; /** What they may is decided by these roles; without them nobody asks. */ claims?: string[]; /** Not all of what was given is known: what is missing isn't asked. */ partly?: boolean } = {}): Run {
        const c = this.ctx(ctx), cmd = this.command(ctx, name), a = this.agg(ctx, cmd.aggregate), user = o.user ?? 'system';
        const input: Rec = {};
        for (const f of cmd.inputs) { const v = given[f.name] ?? (f.type.kind === 'list' && !f.type.optional ? [] : null); input[f.name] = asInput(f.type, v); }
        const run: Run = { ctx, command: name, user, at: this.now, input, checks: [], facts: [], pending: [], missing: [], ...(o.cause ? { causedBy: o.cause } : {}) };
        const before = this.snapshot();
        const check = (k: Check['kind'], n: string, ok: boolean, more: Partial<Check> = {}) => { run.checks.push({ kind: k, name: n, ok, ...more }); return ok; };
        try {
            if (cmd.inCode || cmd.does || cmd.loads) throw new NeedsCode(`${name} is implemented in C#`);
            if (o.claims) this.allow(c, name, o.claims);
            // refused before anything is read: an empty place is no way to take something off. What a reaction gives, the model has checked
            const empty = o.cause || o.partly || this.taken ? undefined : cmd.inputs.find(f => !f.type.optional && f.type.kind !== 'list' && input[f.name] === null);
            if (empty) { check('required', empty.name, false, { error: 'Required', note: `${empty.name} is given` }); throw new Refused('Required', 'Required'); }
            const names = new Map<string, Value>([['input', input]]);
            const reads = new Map<string, Instance | null>();
            const read = (r: ReadIR, of?: Instance) => {
                const id = r.at ? this.eval(r.at, { ctx: c, names, ...(of ? { self: of } : {}), now: this.now, user }) : undefined;
                const i = r.at ? (typeof id === 'string' ? this.instances.get(id) : undefined) : this.of(r.context, r.aggregate)[0];
                if (!i && (!r.at || typeof id === 'string')) run.missing.push(r.aggregate);
                if (!i && !r.optional && !(r.maybe && id === null)) throw new Refused(`${r.aggregate}.NotFound`, `${r.aggregate}.NotFound`);
                reads.set(r.aggregate, i ?? null);
            };
            for (const r of cmd.reads) if (readField(r) === undefined) read(r);
            let self = cmd.kind === 'create' ? undefined : this.find(ctx, cmd, input, o.target);
            const scope: Scope = { ctx: c, names, reads, now: this.now, user };
            const raise = (ev: string, data: Rec, entity?: EntityIR, at?: Value) => {
                const decl = (entity?.events ?? a.events).find(x => x.name === ev)!;
                const f: Fact = { seq: this.facts.length + 1, at: this.now, ctx, aggregate: a.name, ...(entity ? { entity: entity.name } : {}), event: ev, stream: self!.id, data, by: user, ...(o.cause ? { cause: o.cause.seq } : {}), from: self!.version === 0 ? null : self!.state };
                this.apply(c, a, self!, decl, data, entity, at, f);
                f.to = self!.state;
                this.facts.push(f); run.facts.push(f);
            };
            if (cmd.kind === 'create') { self = this.blank(ctx, a); this.instances.set(self.id, self); run.created = self.id; }
            else if (!self) {
                run.missing.push(a.name);
                if (cmd.kind !== 'orStart') throw new Refused(`${a.name}.NotFound`, `${a.name}.NotFound`);
                self = this.blank(ctx, a); this.instances.set(self.id, self); run.created = self.id;
                cmd.key?.forEach((e, n) => { self!.fields[a.key[n]!] = this.eval(e, { ctx: c, names, now: this.now, user }); });
                const started = a.events.find(e => e.name === 'Started');
                if (started) raise('Started', Object.fromEntries(started.fields.map(f => [f.name, self!.fields[f.name] ?? input[f.name] ?? null])));
            }
            run.target = self.id;
            // what the aggregate itself names is read after it: whoever asks doesn't say which one
            for (const r of cmd.reads) if (readField(r) !== undefined) read(r, self);
            // a creation reads its inputs, not a state it doesn't have yet
            if (cmd.kind !== 'create') scope.self = self;
            if (o.claims) this.allow(c, name, o.claims, scope);
            if (a.frozen && !cmd.unfreezes && cmd.kind !== 'create' && self.state) {
                const err = this.errorOf(a.frozen.error);
                if (!check('frozen', a.frozen.states.join(', '), !a.frozen.states.includes(self.state), { error: err.errorName, note: `not in ${a.frozen.states.join(', ')}` })) throw err;
            }
            // an entity that an event is on has to be there, before anything else is asked; its name then means it
            const rows = existing(a, cmd).map(x => ({ ...x, item: this.entityAt(self!, x.entity, this.eval(x.at, scope)) }));
            for (const x of rows) if (!x.item) throw new Refused(`${x.entity.name}.NotFound`, `${x.entity.name}.NotFound`);
            if (rows.length === 1) names.set(rows[0]!.name, rows[0]!.item!);
            const was = (w: { entity?: string; field: { name: string } }) => w.entity ? rows.find(x => x.entity.name === w.entity)?.item?.[w.field.name] : self!.fields[w.field.name], planned = this.plans(cmd, a, input, was);
            for (const e of cmd.skips) { const skip = this.eval(e, scope) === true; check('skip', 'skip when', !skip, { expr: e }); if (skip) { run.skipped = true; return run; } }
            if (cmd.transitions && !check('transition', `${cmd.transitions.from.join(', ')} → ${cmd.transitions.to.join(', ')}`, cmd.transitions.from.includes(self.state ?? ''), { error: `${a.name}State.NotAllowed` })) throw new Refused(`${a.name}State.NotAllowed`, `${a.name}State.NotAllowed`);
            for (const l of cmd.lets) { const v = this.eval(l.value, scope); names.set(l.name, v); check('let', l.name, true, { expr: l.value, value: v }); }
            for (const g of cmd.guards) {
                if (!g.condition) throw new NeedsCode(`the guard ${g.name} is implemented in C#`);
                const err = this.errorOf(g.error);
                if (!check('guard', g.name, this.eval(g.condition, scope) === true, { expr: g.condition, error: err.errorName })) throw err;
            }
            this.texts(a, cmd, input, self, check);
            this.onPlans(a, cmd, input, self, rows.length === 1 ? rows[0]!.item : undefined, was, planned, check, run);
            let last = true;
            for (const e of cmd.emits) {
                if (e.when) last = check('when', e.event, this.eval(e.when, scope) === true, { expr: e.when });
                else if (e.otherwise) last = !last;
                else last = true;
                if (!last) continue;
                const entity = e.entity ? a.entities.find(x => x.name === e.entity) : undefined;
                const decl = (entity?.events ?? a.events).find(x => x.name === e.event)!;
                const data: Rec = Object.fromEntries(decl.fields.map(f => [f.name, initialOf({ ...f.type, optional: f.type.kind !== 'list' } as TypeIR)]));
                for (const m of e.mappings) data[m.field] = this.eval(m.value, scope);
                raise(e.event, data, entity, e.at ? this.eval(e.at, scope) : undefined);
            }
            for (const u of a.unique) {
                const key = (i: Instance) => u.fields.map(f => { const v = i.fields[f] ?? null; return u.ignoreCase && typeof v === 'string' ? v.toLowerCase() : v; });
                if (u.released.includes(self.state ?? '')) continue;
                const mine = key(self);
                if (mine.some(v => v === null)) continue;
                const taken = this.of(ctx, a.name).some(i => i.id !== self!.id && !u.released.includes(i.state ?? '') && same(key(i), mine));
                const err = this.errorOf(u.error);
                if (!check('unique', u.fields.join(', '), !taken, { error: err.errorName })) throw err;
            }
            for (const v of a.invariants) { const err = this.errorOf(v.error); if (!check('invariant', v.name, this.eval(v.condition, { ...scope, self }) === true, { expr: v.condition, error: err.errorName })) throw err; }
            for (const f of run.facts) this.react(f, run);
            return run;
        } catch (e) {
            this.restore(before);
            delete run.created; run.facts = []; run.pending = [];
            if (e instanceof Refused) { run.error = { name: e.errorName, code: e.code }; return run; }
            throw e;
        }
    }
    /** The texts a command records, against the rules of the field each is stored in and the text that is there. */
    private texts(a: AggregateIR, cmd: CommandIR, input: Rec, self: Instance, check: (k: Check['kind'], n: string, ok: boolean, more?: Partial<Check>) => boolean) {
        for (const w of textWrites(a, cmd)) {
            const text = input[w.input], rules = w.field.text; if (!(text instanceof Formatted) || rules === undefined || rules === 'code') continue;
            const stored = w.entity ? undefined : self.fields[w.field.name], found = this.taken ? {} : checkText(rules, text, stored instanceof Formatted ? stored : undefined);
            if (found.unknown) throw new NeedsCode(`${w.input}: ${found.unknown}`);
            if (!check('text', w.input, !found.refused, { note: `${w.input} holds what ${w.field.name} allows`, ...(found.refused ? { error: found.refused } : {}) })) throw new Refused(found.refused!, found.refused!);
        }
    }
    private entityAt(self: Instance, entity: EntityIR, id: Value): Rec | undefined { const at = isRec(id) ? id['id']! : id; return ((self.fields[entity.collection] as Rec[] | undefined) ?? []).find(x => same(x['id'], at)); }
    /** What comes of each plan a command stores. Its pictures get their sizes before anything compares it, so the same plan again is the same. */
    private plans(cmd: CommandIR, a: AggregateIR, input: Rec, was: (w: { entity?: string; field: { name: string } }) => Value | undefined): Map<string, Checked> {
        const out = new Map<string, Checked>();
        for (const w of planWrites(a, cmd)) {
            const plan = input[w.input]; if (!(plan instanceof Plan) || out.has(w.input)) continue;
            const stored = was(w), { plan: sized, found } = checkPlan(w.field, plan, stored instanceof Plan ? stored : undefined, this.pictures); input[w.input] = sized; out.set(w.input, found);
        }
        return out;
    }
    /** The plans and places a command stores, against what the field of each allows and what is there. */
    private onPlans(a: AggregateIR, cmd: CommandIR, input: Rec, self: Instance, item: Rec | undefined, was: (w: { entity?: string; field: { name: string } }) => Value | undefined, planned: Map<string, Checked>, check: (k: Check['kind'], n: string, ok: boolean, more?: Partial<Check>) => boolean, run: Run) {
        for (const w of planWrites(a, cmd)) {
            const v = input[w.input], stored = was(w); let found: Checked, note: string;
            if (v instanceof Plan) { found = planned.get(w.input) ?? {}; note = `${w.input} holds what ${w.field.name} allows`; }
            else if (v instanceof Place) {
                const things = w.field.place === 'code' ? undefined : w.field.place ?? [], known = things?.map(t => this.planOf(self, item, t));
                found = known ? checkPlace(v, stored instanceof Place ? stored : undefined, known.flatMap(x => x.on ? [x.on] : [])) : v.json === (stored instanceof Place ? stored.json : '') ? {} : { unknown: 'whose plan it may be on is decided in C#' };
                // what isn't here may be the very thing it is on
                const gone = known?.find(x => x.missing); if (found.refused === 'Place.NotHere' && gone && !this.taken) { run.missing.push(gone.missing!); found = { unknown: `its ${gone.missing} is not known here, so neither is its plan` }; }
                note = `${w.input} is on ${things?.map(thingWords).join(' or on ') ?? 'a plan that it may be on'}`;
            } else continue;
            if (this.taken) found = {};
            if (found.unknown) throw new NeedsCode(`${w.input}: ${found.unknown}`);
            if (!check(v instanceof Plan ? 'plan' : 'place', w.input, !found.refused, { note, ...(found.refused ? { error: found.refused } : {}) })) throw new Refused(found.refused!, found.refused!);
        }
    }
    /** One of the things a place may be on, found from what is stored, never from the request; `missing`: the aggregate on the way that isn't here. */
    private planOf(self: Instance, item: Rec | undefined, t: PlaceThingIR): { on?: PlanOf; missing?: string } {
        const on = (from: Instance | undefined, path: string[], first?: Rec): { i?: Instance; missing?: string } => {
            let i = from;
            for (const [n, name] of path.entries()) {
                const type = (n === 0 && first ? this.agg(self.ctx, self.type).entities.flatMap(e => e.fields) : this.agg(i!.ctx, i!.type).fields).find(f => f.name === name)?.type, id = n === 0 && first ? first[name] : i!.fields[name];
                if (typeof id !== 'string') return {}; i = this.instances.get(id); if (!i) return { missing: type?.kind === 'id' ? type.aggregate : name };
            }
            return i ? { i } : {};
        };
        const thing = on(self, t.path, t.fromEntity ? item : undefined); if (!thing.i) return thing.missing ? { missing: thing.missing } : {};
        const holder = on(thing.i, t.sheets.path); if (!holder.i) return holder.missing ? { missing: holder.missing } : {};
        const plan = holder.i.fields[t.sheets.field]; return { on: { of: thing.i.id, ...(plan instanceof Plan ? { plan } : {}), ...(t.kind ? { kind: t.kind } : {}) } };
    }
    /** What somebody may place something on, for a form: each thing of the field with the plan it has now. */
    placesFor(self: Instance, item: Rec | undefined, things: PlaceThingIR[]): PlanOf[] { return things.flatMap(t => this.planOf(self, item, t).on ?? []).filter(x => x.plan?.raw.sheets.length); }
    /** Whether these roles may run a command: first at all, then with what it is about. */
    private allow(c: ContextIR, command: string, claims: string[], about?: Scope) {
        const grants = c.roles.filter(r => claims.includes(r.claim)).flatMap(r => r.grants.filter(g => g.action === 'execute' && g.targets.some(t => t.kind === 'command' && t.name === command)));
        if (!grants.length) throw new Refused('Auth.Forbidden', 'Forbidden');
        if (!about || grants.some(g => !g.condition || this.eval(g.condition, about) === true)) return;
        const own = grants.find(g => g.error)?.error; throw own ? this.errorOf(own) : new Refused('Auth.Forbidden', 'Forbidden');
    }
    /** A new row's id. It counts every row there ever was: one that is gone doesn't leave its id to the next. */
    private nextRow(entity: EntityIR, self: Instance): string { const of = `${entity.name}#${self.id}`, n = (this.count.get(of) ?? 0) + 1; this.count.set(of, n); return `${of}/${n}`; }
    private apply(c: ContextIR, a: AggregateIR, self: Instance, ev: EventIR, data: Rec, entity: EntityIR | undefined, at: Value | undefined, f: Fact) {
        self.version++;
        const s: Scope = { ctx: c, names: new Map([['event', { ...data, stream: self.id }]]), self, now: this.now, user: '' };
        const list = (n: string) => (self.fields[n] as Rec[] | undefined) ?? [];
        if (entity) {
            if (at !== undefined && at !== null) f.item = String(isRec(at) ? at['id'] : at);
            if (ev.role === 'creates') { const item: Rec = { id: this.nextRow(entity, self), $type: entity.name }; for (const f of entity.fields) item[f.name] = data[f.name] ?? initialOf(f.type); f.item = String(item['id']); self.fields[entity.collection] = [...list(entity.collection), item]; }
            else if (ev.role === 'deletes') self.fields[entity.collection] = list(entity.collection).filter(x => !same(x['id'], isRec(at ?? null) ? (at as Rec)['id'] : at));
            else self.fields[entity.collection] = list(entity.collection).map(x => same(x['id'], isRec(at ?? null) ? (at as Rec)['id'] : at) ? { ...x, ...Object.fromEntries(Object.entries(data).filter(([k]) => entity.fields.some(f => f.name === k))) } : x);
        } else for (const f of ev.fields) if (a.fields.some(x => x.name === f.name)) self.fields[f.name] = data[f.name] ?? null;
        for (const m of ev.applies) self.fields[m.field] = this.eval(m.value, s);
        const row = (m: { field: string; value: ExprIR }[], base: Rec, names: [string, Value][] = []) => ({ ...base, ...Object.fromEntries(m.map(x => [x.field, this.eval(x.value, { ...s, names: new Map([...s.names, ...names]) })])) });
        for (const st of ev.statements) switch (st.kind) {
            case 'apply': {
                const v = this.eval(st.value, s), own = entity?.fields.some(x => x.name === st.field);
                if (own) self.fields[entity!.collection] = list(entity!.collection).map(x => x['id'] === f.item ? { ...x, [st.field]: v } : x); else self.fields[st.field] = v; break;
            }
            case 'add': {
                const items = st.forEach ? (this.eval(st.forEach.list, s) as Value[]).map(v => row(st.mappings, {}, [[st.forEach!.item, v]])) : [row(st.mappings, {})];
                self.fields[st.collection] = [...list(st.collection), ...items]; break;
            }
            case 'update': self.fields[st.collection] = list(st.collection).map(x => {
                const n: [string, Value][] = [[st.param, x]];
                if (this.eval(st.where, { ...s, names: new Map([...s.names, ...n]) }) !== true) return x;
                const r: Rec = row(st.mappings, x, n);
                for (const ad of st.adds) r[ad.collection] = [...((x[ad.collection] as Value[]) ?? []), row(ad.mappings, {}, n)];
                return r;
            }); break;
            case 'remove': self.fields[st.collection] = list(st.collection).filter(x => this.eval(st.where, { ...s, names: new Map([...s.names, [st.param, x]]) }) !== true); break;
        }
        if (ev.to) self.state = ev.to;
    }

    // ---- reactions ----
    private react(f: Fact, run: Run) {
        for (const c of this.model.contexts) for (const cmd of c.commands) {
            const r = cmd.reactsTo;
            if (!r || f.entity || r.event !== f.event || r.aggregate !== f.aggregate || (r.context ?? c.name) !== f.ctx) continue;
            const names = new Map<string, Value>([['event', { ...f.data, stream: f.stream }]]);
            const s: Scope = { ctx: c, names, now: f.at, user: f.by };
            const due = r.due ? f.data[r.due] : undefined;
            if (r.due && !(due instanceof Time)) continue;
            const one = (extra: [string, Value][]) => {
                const input: Rec = {};
                for (const m of r.mappings) input[m.field] = this.eval(m.value, { ...s, names: new Map([...names, ...extra]) });
                const own = lower(cmd.aggregate), t = input[own];
                const p: Pending = { at: due instanceof Time ? due.ms : f.at, ctx: c.name, command: cmd.name, input, ...(typeof t === 'string' && !cmd.inputs.some(x => x.name === own) ? { target: t } : {}), cause: f, timed: !!r.due };
                this.pending.push(p); run.pending.push(p);
            };
            if (!r.forEach) { one([]); continue; }
            this.each(r.forEach, s, one);
        }
    }
    private each(fe: ForEachIR, s: Scope, one: (extra: [string, Value][]) => void) {
        let items: Value[];
        const name = fe.list.kind === 'path' && fe.list.head !== 'event' ? [fe.list.head, ...fe.list.segments].join('.') : undefined;
        if (name) { const l = this.list(name, s.ctx); items = this.rows(l.ctx, l.list); } else items = (this.eval(fe.list, s) as Value[]) ?? [];
        let n = 0;
        for (const x of items) {
            const extra: [string, Value][] = [[fe.item, x]];
            // over a list's rows, a plain name in where is the row's column
            if (fe.where && this.eval(fe.where, { ...s, names: new Map([...s.names, ...extra]), ...(name && isRec(x) ? { row: x } : {}) }) !== true) continue;
            const times = fe.times ? num(this.eval(fe.times, { ...s, names: new Map([...s.names, ...extra]) })) : 1;
            for (let i = 0; i < times; i++) one([...extra, ...(fe.number ? [[fe.number, ++n] as [string, Value]] : [])]);
        }
    }
    /** The next reaction that is due, run, or the next one of this name; none due: undefined. */
    next(command?: string): Run | undefined {
        const due = this.pending.filter(p => p.at <= this.now && (!command || p.command === command)).sort((x, y) => x.at - y.at)[0];
        if (!due) return undefined;
        this.pending = this.pending.filter(p => p !== due);
        return this.exec(due.ctx, due.command, due.input, { user: 'system', ...(due.target ? { target: due.target } : {}), cause: due.cause });
    }
    /** Gives a copy of a recorded event, with other values, to its reactions; the copy itself is not recorded. */
    asIf(event: Fact, data: Rec) {
        this.react({ ...event, at: this.now, data: { ...event.data, ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, byShape(v)])) } }, { ctx: event.ctx, command: '', user: event.by, at: this.now, input: {}, checks: [], facts: [], pending: [], missing: [] });
    }

    // ---- the model's tests ----
    test(ctx: string, t: TestIR, on?: (r: Run | null, text: string) => void): { ok: boolean; why?: string; code?: boolean } {
        const c = this.ctx(ctx), bound = new Map<string, string>(), latest = new Map<string, string>();
        let last: Run | undefined, since: Fact[] = [], drained = false, stored: Rec = {};
        const fail = (why: string) => ({ ok: false, why });
        const value = (v: { literal?: LiteralIR; binding?: string; items?: { literal?: LiteralIR; binding?: string }[] }): Value => v.items ? v.items.map(x => value(x)) : v.literal ? literal(v.literal) : bound.get(v.binding!) ?? v.binding!;
        try {
            for (const s of t.steps) switch (s.kind) {
                case 'waits': if (!this.pending.some(p => p.command === s.command && p.at <= this.now)) return fail(`${s.command} does not wait`); break;
                case 'runs': {
                    since = []; drained = true; const due = this.pending.filter(p => p.command === s.command && p.at <= this.now).length; if (!due) return fail(`${s.command} does not wait`); on?.(null, `then runs ${s.command}`);
                    for (let n = 0; n < due; n++) { const r = this.next(s.command)!; if (r.error) return fail(`the reaction ${s.command} answered ${r.error.name}`); since.push(...r.facts); on?.(r, 'reaction'); }
                    break;
                }
                case 'given': case 'when': {
                    if (s.time) this.now = parseTime(s.time);
                    const cmd = this.command(ctx, s.command);
                    const target = s.target ? bound.get(s.target) : latest.get(cmd.aggregate);
                    drained = false;
                    last = this.exec(ctx, s.command, Object.fromEntries(s.values.map(v => [v.field, value(v)])), { user: s.user ?? 'system', ...(target ? { target } : {}), ...(s.claims ? { claims: s.claims } : {}) });
                    since = last.facts;
                    on?.(last, s.kind);
                    if (last.error && s.kind === 'given') return fail(`given ${s.command} answered ${last.error.name}`);
                    if (last.target && !last.error) { latest.set(cmd.aggregate, last.target); if (s.bind || cmd.kind === 'create') bound.set(s.bind ?? nameFor(cmd.aggregate, bound), last.target); }
                    break;
                }
                case 'ok': if (last?.error) return fail(`answered ${last.error.name}`); break;
                case 'error': {
                    const want = s.code ?? s.error!.name;
                    if (!last?.error) return fail(`expected ${want}, it succeeded`);
                    if (last.error.name !== want && last.error.code !== want) return fail(`expected ${want}, answered ${last.error.name}`);
                    break;
                }
                case 'nothing': if (last?.error) return fail(`answered ${last.error.name}`); if (last?.facts.length) return fail(`emitted ${last.facts.map(f => f.event).join(', ')}`); break;
                case 'emits': {
                    if (last?.error && !drained) return fail(`answered ${last.error.name}`);
                    const own = drained ? undefined : last?.facts[0]?.aggregate;
                    const found = since.filter(f => f.event === s.event && (!s.entity || f.entity === s.entity || (!f.entity && f.aggregate === s.entity)) && (s.entity || !own || f.aggregate === own));
                    if (found.length !== 1) return fail(`${found.length} ${s.event}, expected one`);
                    for (const v of s.values) if (!same(found[0]!.data[v.field], value(v))) return fail(`${s.event}.${v.field} is ${found[0]!.data[v.field]}, expected ${value(v)}`);
                    if (s.bind) { bound.set(s.bind, found[0]!.stream); latest.set(found[0]!.aggregate, found[0]!.stream); }
                    break;
                }
                case 'state': {
                    const id = s.target ? bound.get(s.target) : last?.target;
                    const i = id ? this.instances.get(id) : undefined;
                    if (i?.state !== s.state) return fail(`state ${i?.state}, expected ${s.state}${last?.error ? ` (${last.error.name})` : ''}`);
                    break;
                }
                case 'later': this.now += s.ms; // falls through
                case 'reactions': {
                    since = []; drained = true;
                    on?.(null, s.kind === 'later' ? `later ${s.text}` : 'then reactions');
                    for (let n = 0, r = this.next(); r; r = this.next()) { if (r.error) return fail(`the reaction ${r.command} answered ${r.error.name}`); since.push(...r.facts); on?.(r, 'reaction'); if (++n > 500) return fail('reactions without end'); }
                    break;
                }
                case 'finding': {
                    const at = s.time ? parseTime(s.time) : this.now;
                    const id = s.target ? bound.get(s.target)! : latest.get(c.findings.find(f => f.code === s.code)!.aggregate)!;
                    if (this.findings(ctx, s.code, at).some(f => f.id === id) === s.no) return fail(`${s.no ? 'a' : 'no'} finding ${s.code}`);
                    break;
                }
                case 'upcast': {
                    const found = storedEvent(c, s.aggregate, s.event, s.entity); if ('error' in found) throw new Error(found.error);
                    stored = Object.fromEntries(s.values.map(v => [v.field, value(v)]));
                    for (let u = found.event.upcasts.find(x => x.event === found.old && x.from === s.from); u; u = nextUpcast(found.event, u)) {
                        if (u.code) throw new NeedsCode(`how ${s.event} ${u.from} reads is written in C#`);
                        const was = { ...stored }; // a copy takes the value as it was before the block
                        for (const st of u.steps) switch (st.kind) {
                            case 'set': stored[st.field] = literal(st.value); break;
                            case 'empty': stored[st.field] = []; break;
                            case 'copy': stored[st.field] = was[st.from] ?? null; break;
                            case 'member': stored[st.field] = st.member; break;
                            case 'rename': stored[st.to] = stored[st.from] ?? null; delete stored[st.from]; break;
                        }
                    }
                    break;
                }
                case 'reads': for (const v of s.values) if (!same(stored[v.field], value(v))) return fail(`reads ${v.field} as ${stored[v.field]}`); break;
                case 'list': {
                    const l = this.list(s.list, c), ops = { '==': (a: Value, b: Value) => Array.isArray(a) ? a.some(x => same(x, b)) : same(a, b), '>=': (a: Value, b: Value) => a !== null && this.order(a, b, c) >= 0, '<=': (a: Value, b: Value) => a !== null && this.order(a, b, c) <= 0, '>': (a: Value, b: Value) => a !== null && this.order(a, b, c) > 0, '<': (a: Value, b: Value) => a !== null && this.order(a, b, c) < 0 };
                    const rows = this.rows(l.ctx, l.list).filter(r => s.target ? r['id'] === bound.get(s.target) : s.conditions.every(x => ops[x.op](r[x.column] ?? null, value(x))));
                    if (s.count !== undefined && !s.row) { if (rows.length !== s.count) return fail(`${s.list} has ${rows.length} rows, expected ${s.count}`); break; }
                    if (rows.length !== 1) return fail(`${s.list} has ${rows.length} rows, expected one`);
                    for (const v of s.values) {
                        const got = rows[0]![v.field] ?? null, want = value(v), rolled = l.list.columns.find(x => x.name === v.field)?.rollup;
                        const sorted = (x: Value) => rolled && Array.isArray(x) ? [...x].sort() : x;
                        if (!same(sorted(got), sorted(want))) return fail(`${s.list}.${v.field} is ${got}, expected ${want}`);
                    }
                    break;
                }
            }
            return { ok: true };
        } catch (e) { if (e instanceof NeedsCode) return { ok: false, why: e.message, code: true }; throw e; }
    }
}
