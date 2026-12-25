// What a running product says (the browser's agent, the host's probe), read as steps of the model.
import { spaced, type Graph } from './model';
import { World, Time, type StandIns, type Value } from './interp';
export interface Msg { n: number; s: number; t: string; at: number | string; [k: string]: any }
export type StepKind = 'act' | 'ask' | 'command' | 'refused' | 'event' | 'react' | 'list' | 'read' | 'odd';
export interface Step { key: string; when: number; s: number; kind: StepKind; ref?: string; title: string; sub?: string; values?: Record<string, string>; rule?: string; ms?: number; story: number; m: Msg; /** The change (its span's number) that recorded this event. */ of?: number }
export interface Story { id: number; title: string; root?: string; cause?: number }
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
export const show = (v: unknown): string => v === null || v === undefined || v === '' ? '–' : typeof v === 'string' ? /^\d{4}-\d\d-\d\dT/.test(v) ? v.slice(0, 16).replace('T', ' ') : /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v) ? '…' + v.slice(-6) : v : Array.isArray(v) ? v.length ? v.map(show).join(', ') : '–' : typeof v === 'object' ? Object.values(v).map(show).join(' · ') : String(v);
const values = (o: Record<string, unknown> | null | undefined) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, show(v)]));

export class Reader {
    steps: Step[] = []; stories: Story[] = [];
    private byName = new Map<string, string>(); private lists = new Map<string, string>(); private traces = new Map<string, number>(); private seenEvents = new Map<string, number>(); private acts = new Map<number, number>();
    private loose: Msg[] = []; private open: Story | undefined; private asked = new Map<string, Msg>(); private wrote = new Set<string>();
    constructor(readonly g: Graph, readonly routes: [string, string, string][]) {
        for (const [id, i] of g.items) if (/^(cmd|list|view):/.test(id)) { this.byName.set(i.name, id); if (id.startsWith('list:')) this.lists.set(kebab(i.name), id); }
    }
    /** The model's name of a request, by the OpenAPI document's operation ids. */
    private route(method: string, path: string) {
        const p = path.replace(/^\/api(?=\/)/, '').split('/');
        const hit = this.routes.filter(([m, r]) => { const q = r.split('/'); return m === method && q.length === p.length && q.every((x, i) => x.startsWith('{') || x === p[i]); }).sort((a, b) => a[1].split('{').length - b[1].split('{').length)[0];
        return hit && this.byName.get(hit[2]);
    }
    private story(title: string, x: Partial<Story> = {}) { const s: Story = { id: this.stories.length, title, ...x }; this.stories.push(s); return s; }
    private put(s: Omit<Step, 'key' | 's'>) { this.steps.push({ ...s, key: `${s.m.n}.${this.steps.length}`, s: s.m.s }); }
    private eventId(type: string) { const [ctx, rest] = [type.slice(0, type.lastIndexOf('.', type.indexOf('+'))), type.slice(type.lastIndexOf('.', type.indexOf('+')) + 1)]; return `evt:${ctx}.${rest.replaceAll('+', '.')}`; }

    add(m: Msg) {
        if (m.t === 'act') {
            if (!this.open || this.open.root) this.open = this.story('');
            this.acts.set(m['act'], this.open.id);
            const what = m['what'] === 'fill' ? `types “${m['value']}”` : m['what'] === 'select' ? `chooses “${m['value']}”` : 'clicks';
            this.put({ when: +m.at, kind: 'act', title: m['what'] === 'fill' ? `${m['name']}: ${m['value']}` : m['name'], sub: `${what}${m['dialog'] ? ` in “${m['dialog']}”` : ''}`, story: this.open.id, m });
        } else if (m.t === 'clock') {
            this.open = this.story('Time passes'); const h = m['hours'] as number;
            this.put({ when: +m.at, kind: 'act', title: h === 1 ? 'An hour passes' : h < 48 ? `${h} hours pass` : `${h / 24} days pass`, sub: 'the clock jumps', story: this.open.id, m }); this.open = undefined;
        } else if (m.t === 'request') {
            const ref = this.route(m['method'], m['path']); this.asked.set(m['trace'], m);
            if (m['method'] === 'GET') return;
            const story = this.acts.get(m['act']) ?? (this.open ??= this.story('')).id, s = this.stories[story]!; this.traces.set(m['trace'], story);
            if (ref) { s.root ??= ref; s.title ||= this.g.items.get(ref)!.name; }
            const body = m['body']?.input && typeof m['body'].input === 'object' ? m['body'].input : m['body'];
            this.put({ when: +m.at, kind: 'ask', ...(ref ? { ref } : {}), title: `${m['method']} ${m['path'].replace(/[0-9a-f-]{30,}/g, '…')}`, sub: 'the page asks the host', values: values(body), story, m });
        } else if (m.t === 'response') {
            const q = this.asked.get(m['trace']), ref = this.route(m['method'], m['path']), story = this.traces.get(m['trace']) ?? this.acts.get(m['act']);
            if (story === undefined) return;
            if (m['status'] >= 400) {
                if (m['method'] === 'GET') { this.put({ when: +m.at, kind: 'odd', ...(ref ? { ref } : {}), title: `${m['status']} ${ref ? this.g.items.get(ref)!.name : m['path']}`, sub: m['code'] ?? 'the page could not read it', story, m }); return; }
                const c = ref && this.g.commands.get(ref), code = String(m['code'] ?? m['status']), name = code.split('.').at(-1)!;
                const guard = c && c.x.guards.find(x => x.error.name === name), err = c && c.c.errors.find(e => e.name === name);
                this.put({ when: +m.at, kind: 'refused', ...(ref ? { ref } : {}), title: err?.labels['en'] ?? code, sub: guard ? `refused by “${spaced(guard.name)}”` : `refused: ${code}`, ...(guard ? { rule: `g:${guard.name}` } : {}), story, m });
            } else if (m['method'] === 'GET' && this.wrote.size && ref && q) this.put({ when: +m.at, kind: 'read', ref, title: this.g.items.get(ref)!.name, sub: m['rows'] !== undefined ? `the page shows ${m['rows']} row${m['rows'] === 1 ? '' : 's'}` : 'the page shows it', ms: m['ms'], story, m });
        } else if (m.t === 'event') this.loose.push(m);
        else if (m.t === 'span' && m['tags']['tarol.change']) {
            const ref = this.byName.get(m['tags']['tarol.change']), mine = this.loose; this.loose = []; if (!ref) return;
            const cause = mine.map(e => this.seenEvents.get(e['causation'])).find(x => x !== undefined);
            let story = this.traces.get(m['trace']);
            if (story === undefined) {
                if (cause === undefined && !mine.length) return; // a reaction that changed nothing
                const from = cause === undefined ? undefined : this.steps[cause]!; story = from?.story ?? this.story(this.g.items.get(ref)!.name, { root: ref }).id;
                if (from && +m.at - from.when > 1500) story = this.story(this.g.items.get(ref)!.name, { cause: from.story, ...(this.stories[from.story]!.root ? { root: this.stories[from.story]!.root! } : {}) }).id;
            }
            const refused = m['tags']['tarol.outcome'] !== 'committed', why = cause !== undefined ? `by itself, because of ${this.steps[cause]!.title}` : mine[0] ? `by ${String(mine[0]['who']).replace(/^User:/, '')}` : refused ? 'is refused' : 'changes nothing';
            // a reaction can start before the span of the change that caused it has closed: it still comes after every event of that change
            const causeOf = cause !== undefined ? this.steps[cause]!.of : undefined, when = Math.max(+m.at, ...this.steps.filter(x => x.kind === 'event' && causeOf !== undefined && x.of === causeOf).map(x => x.when + .005));
            this.put({ when, kind: cause !== undefined ? 'react' : 'command', ref, title: this.g.items.get(ref)!.name, sub: why, ms: m['ms'], story, m });
            mine.forEach((e, i) => {
                const id = this.eventId(e['type']), ev = this.g.events.get(id); this.seenEvents.set(e['id'], this.steps.length);
                this.put({ of: m.n, when: when + m['ms'] + (i + 1) / 100, kind: 'event', ref: id, title: this.g.items.get(id)?.name ?? e['type'], sub: `${ev?.a.name ?? ''} …${e['stream'].slice(-6)}`, values: { ...values(e['data']), ...(ev?.e.to ? { '@to': ev.e.to } : {}) }, story: story!, m: e });
                this.wrote.add(e['stream']);
            });
        } else if (m.t === 'span' && m['tags']['tarol.projection'] && +m['tags']['tarol.rows'] > 0) {
            const ref = this.lists.get(m['tags']['tarol.projection']), last = this.steps.findLast(x => x.kind === 'event'); if (!ref || !last) return;
            this.put({ when: Math.max(+m.at + m['ms'], last.when + .5), kind: 'list', ref, title: this.g.items.get(ref)!.name, sub: `${m['tags']['tarol.rows']} row${m['tags']['tarol.rows'] === '1' ? '' : 's'} written`, ms: m['ms'], story: last.story, m });
        }
    }
}

// ---- the same steps in the model's interpreter: do product and model agree? ----
export interface Verdict { same: number; of: number; differs: string[] }
export function compare(g: Graph, steps: Step[], standIns: StandIns): Verdict {
    const w = new World(g.p.model, standIns), ids = new Map<string, string>(), out: Verdict = { same: 0, of: 0, differs: [] }; let who = 'someone';
    const time = (s: Step) => { const e = steps.find(x => x.of === s.m.n); return e ? Date.parse(String(e.m.at)) : s.m['now'] ? Date.parse(s.m['now']) : w.now; };
    const agree = (a: Value | undefined, b: unknown): boolean => a instanceof Time ? typeof b === 'string' && Math.abs(Date.parse(b) - a.ms) < 2000 : typeof b === 'string' && ids.has(b) ? ids.get(b) === a : Array.isArray(a) && Array.isArray(b) ? a.length === b.length : (a === null || a === undefined) ? b === null || b === undefined : typeof a === 'object' ? true : String(a) === String(b);
    for (const s of steps) {
        if (s.kind !== 'command' && s.kind !== 'react') continue;
        const { c, x } = g.commands.get(s.ref!)!, real = steps.filter(e => e.of === s.m.n), at = time(s); w.now = at;
        const ask = steps.findLast(a => a.kind === 'ask' && a.ref === s.ref && a.when <= s.when + 5), refusal = steps.find(a => a.kind === 'refused' && a.story === s.story && a.ref === s.ref);
        if (real[0] && s.kind === 'command') who = String(real[0].m['who']).replace(/^\w+:/, '');
        out.of += Math.max(1, real.length);
        try {
            const body = (ask?.m['body']?.input ?? ask?.m['body'] ?? {}) as Record<string, Value>, target = real[0] ? ids.get(real[0].m['stream']) : ids.get(/[0-9a-f-]{36}/.exec(ask?.m['path'] ?? '')?.[0] ?? '');
            const run = s.kind === 'react' ? w.next() : w.exec(c.name, x.name, Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === 'string' && ids.has(v) ? ids.get(v)! : v])), { user: who, ...(target ? { target } : {}) });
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
    const out: string[] = [], bound = new Map<string, string>(), enums = new Set(g.p.model.contexts.flatMap(c => c.enums.flatMap(e => e.members.map(m => m.name)))); let who = 'someone', before = 0, first = 0;
    // Tarol writes times to the minute: what counts is the time that went by, so a started minute counts whole and a few seconds count as none.
    const minute = (at: number) => { first ||= at; const gone = at - first; return new Date(Math.floor(first / 6e4) * 6e4 + (gone < 6e4 ? 0 : Math.ceil(gone / 6e4) * 6e4)).toISOString().slice(0, 16); };
    const of = (s: Step) => steps.filter(e => e.of === s.m.n);
    const emits = (e: Step) => { const ev = g.events.get(e.ref!)!, d = Object.entries(e.m['data'] as Record<string, unknown>).filter(([, v]) => v !== null && !(typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)) && !Array.isArray(v) && typeof v !== 'object' && !(typeof v === 'string' && /^[0-9a-f]{8}-/.test(v) && !bound.has(v))); return `  then emits ${ev.entity ? ev.entity + '.' : ''}${e.title}${d.length ? ` { ${d.map(([k, v]) => `${k} <- ${typeof v === 'string' && bound.has(v) ? bound.get(v) : lit(v, enums)}`).join('  ')} }` : ''}`; };
    for (const s of steps) {
        if (s.kind !== 'command' && s.kind !== 'react') continue;
        const { x, a } = g.commands.get(s.ref!)!, real = of(s), at = real[0] ? Date.parse(String(real[0].m.at)) : Date.parse(s.m['now'] ?? '') || before, skipped = before && at - before > 30 * 6e4;
        if (s.kind === 'react') { if (skipped) { const h = Math.round((at - before) / 36e5); out.push(`  later ${h % 24 ? `${h} h` : `${h / 24} d`}`); } else out.push('  then reactions'); real.slice(0, 2).forEach(e => out.push(emits(e))); before = at; continue; }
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
    const q = (s: string) => JSON.stringify(s), out: string[] = []; let acts: string[] = [], stale = false;
    for (const s of steps) {
        if (s.m.t === 'clock') { out.push(...acts, `  await lens.later(${s.m['hours']});`); acts = []; stale = true; }
        else if (s.kind === 'act') { const m = s.m, at = `${m['dialog'] ? `page.getByRole('dialog', { name: ${q(m['dialog'])} })` : 'page'}.getByRole(${q(m['role'])}, { name: ${q(m['name'])}, exact: true })`; acts.push(`  await ${at}.${m['what'] === 'fill' ? `fill(${q(m['value'])})` : m['what'] === 'select' ? `selectOption({ label: ${q(m['value'])} })` : 'click()'};`); }
        else if (s.kind === 'event' || s.kind === 'refused') { if (s.kind === 'event' && stale && !acts.length) { out.push(`  await lens.recorded(${q(s.title)});`, '  await page.reload(); // a person comes back later: the page reads again'); stale = false; continue; }
            if (acts.length) { out.push(...acts); acts = []; } const l = s.kind === 'event' ? `  await lens.recorded(${q(s.title)});` : `  await lens.refused(${q(String(s.m['code']))});`; out.push(l); }
    }
    return `import { test } from './lens';\n\ntest(${q(name)}, async ({ page, lens }) => {\n  await page.goto('/?as=ada:rider#/rentals');\n${out.join('\n')}\n});\n`;
}
