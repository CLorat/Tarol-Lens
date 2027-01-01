// A host as the lens hears it, without one: it does what the model does, and tells the requests, changes and events of that in whatever order a test says.
import { World, type Run, type Value } from '../app/src/interp.ts';
import { Reader, type Msg } from '../app/src/live.ts';
import { Graph, type Project } from '../app/src/model.ts';
import { Place, Plan } from '../app/src/plans.ts';
import { Formatted } from '../app/src/texts.ts';
import { routesOf } from '../server/project.ts';
import type { ModelIR } from '../../Tarol-Language/packages/language/src/ir.ts';

export type Said = { t: string; at: number | string; [k: string]: unknown };
export const graphOf = (model: ModelIR, title = 'Told') => new Graph({ key: title.toLowerCase(), title, model, files: [], at: {}, uses: [], steps: {}, coverage: { total: 0, pass: 0, code: 0, hits: {}, results: {} }, csharp: {} } as Project);
/** Of a model with one context. */
export class Told {
    readonly w: World; readonly g: Graph; readonly routes: [string, string, string][]; private ids = new Map<string, string>(); private n = 0; private at = 1_000_000;
    constructor(readonly model: ModelIR) { this.w = new World(model, {}); this.g = graphOf(model); this.routes = routesOf(model); }
    private get context() { return this.model.contexts[0]!; }
    guid(of: string) { if (!this.ids.has(of)) this.ids.set(of, `00000000-0000-4000-8000-${String(this.ids.size + 1).padStart(12, '0')}`); return this.ids.get(of)!; }
    private raw = (v: unknown): unknown => v instanceof Place ? { ...v.raw, of: this.guid(v.raw.of) } : v instanceof Formatted || v instanceof Plan ? v.raw : typeof v === 'string' && (this.w.instances.has(v) || this.ids.has(v)) ? this.guid(v) : v;
    /** A request with its change, as four parts that may be told in another order. */
    does(name: string, body: Record<string, unknown>, on?: string, o: { by?: string; start?: number; ms?: number; loaded?: number; run?: Run } = {}) {
        const n = ++this.n, start = o.start ?? (this.at += 1000), ms = o.ms ?? 10, by = o.by ?? 'cleo', trace = n.toString(16).padStart(32, '0'), x = this.context.commands.find(c => c.name === name)!, version = on ? this.w.facts.filter(f => f.stream === on).length : 0, reacts = o.run?.causedBy;
        const run = o.run ?? this.w.exec(this.context.name, name, body as Record<string, Value>, { user: by, ...(on ? { target: on } : {}) }), [method, route] = this.routes.find(r => r[2] === name) ?? [];
        for (const f of run.facts) if (f.item) this.guid(f.item);
        const path = route?.replace(/\{([^}]+)\}/g, (_, k: string) => typeof body[k] === 'string' ? this.guid(body[k]) : on ? this.guid(on) : '');
        const events: Said[] = run.facts.map((f, i) => ({ t: 'event', at: new Date(start).toISOString(), change: `span${n}`, id: this.guid(`event ${f.seq}`), stream: this.guid(f.stream), ...(f.item ? { entity: this.guid(f.item) } : {}), version: version + i + 1, type: `${f.ctx}.${f.entity ?? f.aggregate}+${f.event}`, data: Object.fromEntries(Object.entries(f.data).map(([k, v]) => [k, this.raw(v)])), who: reacts ? `System:Reactions.${name} (for cleo)` : `User:${by}`, causation: reacts ? this.guid(`event ${reacts.seq}`) : null }));
        const span: Said = { t: 'span', at: start, ms, span: `span${n}`, trace, now: new Date(start).toISOString(), loaded: on ? { [this.guid(on)]: o.loaded ?? version } : null, tags: { 'tarol.change': x.name, 'tarol.outcome': run.error ? 'conflict' : 'committed' } };
        const request: Said = { t: 'request', at: start - 1, by, method, path, trace, body: Object.fromEntries(Object.entries(body).map(([k, v]) => [k, this.raw(v)])) }, response: Said = { t: 'response', at: start + ms, by, method, path, trace, status: run.error ? 409 : 204, ms, code: !run.error ? undefined : run.error.code.includes('.') ? run.error.code : `${x.aggregate}.${run.error.name}` };
        return { run, request: reacts ? [] : [request], events, span: [span], response: reacts ? [] : [response] };
    }
    /** One after another: each is told before the next begins. */
    all(...a: Parameters<Told['does']>) { const d = this.does(...a); this.told.push(...d.request, ...d.events, ...d.span, ...d.response); return d.run; }
    told: Said[] = [];
    read(told = this.told) { const r = new Reader(this.g, this.routes); told.forEach((m, i) => { r.add({ n: i + 1, s: i, ...m } as Msg); }); return r.steps.sort((a, b) => a.when - b.when); }
}
