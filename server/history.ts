// How a model changed in git, the newest version first. Every version is loaded and checked as today's language reads it, which takes a
// large model with a long past minutes. So a process of its own does it, only once somebody opens "Changes", and each version is shown
// as soon as it is read.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import type { ServerResponse } from 'node:http';
import { exprText, loadTexts, typeText, type ModelIR } from '../../Tarol-Language/packages/language/src/index.ts';
import type { FieldIR } from '../../Tarol-Language/packages/language/src/ir.ts';

const git = (repo: string, ...a: string[]) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });

/** What a field allows beside its type: of a text, a plan, a place. */
function rules(f: FieldIR): string {
    if (f.text) return ` (${f.text === 'code' ? 'rules in code' : Object.entries(f.text).map(([k, v]) => v === true ? k : `${k} ${Array.isArray(v) ? v.join(', ') : v}`).join(', ')})`;
    if (f.plan?.max !== undefined) return ` (max ${f.plan.max})`;
    return f.place === 'code' ? ' (rules in code)' : f.place ? ` (on ${f.place.map(t => [t.path.join('.') || 'this', ...(t.sheets.path.length || !t.path.length ? [`with ${[...t.sheets.path, t.sheets.field].join('.')}`] : [])].join(' ')).join(', ')})` : '';
}
/** The model as flat parts: what a change of it is made of. */
function parts(m: ModelIR): Map<string, { of: string, what: string, text: string }> {
    const p = new Map<string, { of: string, what: string, text: string }>();
    const add = (of: string, what: string, name: string, text = '') => p.set(`${of}|${what}|${name}`, { of, what: name ? `${what} ${name}` : what, text });
    for (const c of m.contexts) {
        for (const a of c.aggregates) {
            const id = `agg:${c.name}.${a.name}`;
            add(id, 'aggregate', '');
            a.fields.forEach(f => add(id, 'field', f.name, typeText(f.type) + rules(f) + (f.pii ? ' pii' : '')));
            a.entities.forEach(e => { e.fields.forEach(f => add(id, 'field', `${e.collection}.${f.name}`, typeText(f.type) + rules(f) + (f.pii ? ' pii' : ''))); });
            a.derived.forEach(f => add(id, 'derived', f.name, `${typeText(f.type)} = ${exprText(f.value)}`));
            a.states.forEach(s => add(id, 'state', s.name));
            a.unique.forEach(u => add(id, 'unique', u.fields.join(', ')));
            a.invariants.forEach(i => add(id, 'invariant', i.name, exprText(i.condition)));
            if (a.frozen) add(id, 'frozen', '', a.frozen.states.join(', '));
            for (const [q, evs] of [['', a.events] as const, ...a.entities.map(e => [e.name + '.', e.events] as const)]) for (const e of evs) {
                const ev = `evt:${c.name}.${a.name}.${q}${e.name}`;
                add(ev, 'event', '', `v${e.version}${e.to ? ` → ${e.to}` : ''}`);
                e.fields.forEach(f => add(ev, 'field', f.name, typeText(f.type)));
            }
        }
        for (const x of c.commands) {
            const id = `cmd:${c.name}.${x.name}`;
            add(id, 'command', '', [x.kind, x.internal ? 'internal' : '', x.inCode ? 'in code' : '', x.transitions ? `${x.transitions.from.join(', ')} → ${x.transitions.to.join(', ')}` : ''].filter(Boolean).join(' '));
            x.inputs.forEach(f => add(id, 'input', f.name, typeText(f.type)));
            x.lets.forEach(l => add(id, 'let', l.name, exprText(l.value)));
            x.guards.forEach(g => add(id, 'guard', g.name, `${g.condition ? exprText(g.condition) : 'in code'} raises ${g.error.name}`));
            x.emits.forEach((e, i) => add(id, 'emits', e.event + (x.emits.findIndex(y => y.event === e.event) < i ? ` (${i + 1})` : ''), [e.when ? `when ${exprText(e.when)}` : '', ...e.mappings.map(v => `${v.field} ← ${exprText(v.value)}`)].filter(Boolean).join('; ')));
            if (x.reactsTo) add(id, 'reacts to', `${x.reactsTo.aggregate}.${x.reactsTo.event}`);
        }
        for (const l of c.lists) { const id = `list:${c.name}.${l.name}`; add(id, 'list', '', `v${l.version}`); l.columns.forEach(x => add(id, 'column', x.name, x.rollup ? `${x.rollup.kind} ${x.rollup.list}` : x.copy ? `${x.copy.reference}.${x.copy.member}` : '')); if (l.filters.length) add(id, 'filter', '', l.filters.join(', ')); }
        for (const v of c.views) { const id = `view:${c.name}.${v.name}`; add(id, 'view', '', v.fields.join(', ')); }
        for (const r of c.roles) { const id = `role:${c.name}.${r.name}`; add(id, 'role', ''); r.grants.forEach(g => g.targets.forEach(t => add(id, `can ${g.action}`, t.name, g.condition ? `where ${exprText(g.condition)}` : ''))); }
        for (const r of c.rules) add(`rule:${c.name}.${r.name}`, 'rule', '', r.formula ? exprText(r.formula) : 'in code');
        for (const o of c.operations) add(`op:${c.name}.${o.name}`, 'operation', '', o.inputs.map(i => `${i.name}: ${typeText(i.type)}`).join(', '));
        for (const f of c.findings) add(`find:${c.name}.${f.code}`, 'finding', '', f.condition ? exprText(f.condition) : 'in code');
        for (const s of c.screens) add(`screen:${c.name}.${s.name}`, 'screen', '', [...s.shows.map(x => x.name), ...s.actions].join(', '));
    }
    return p;
}

export interface Revision { rev: string; date: string; subject: string; changes: { of: string; kind: '+' | '-' | '~'; what: string; from?: string; to?: string }[] }
/** One line each: how far it is, or a version that changed the model. */
export type Line = { done: number; of: number } | Revision;

export async function* changesOf(folder: string): AsyncGenerator<Line> {
    let revs: [string, string, string][], at: string, repo: string;
    try {
        repo = git(folder, 'rev-parse', '--show-toplevel').trim(); at = git(folder, 'rev-parse', '--show-prefix').trim().replace(/\/$/, '');
        revs = git(repo, 'log', '--format=%h\t%ad\t%s', '--date=short', '--', at || '.').trim().split('\n').filter(Boolean).map(l => l.split('\t') as [string, string, string]);
    } catch { return; /* no git here */ }
    const read = async (rev: string) => {
        const names = git(repo, 'ls-tree', '-r', '--name-only', rev, ...(at ? [at] : [])).trim().split('\n').filter(f => f.endsWith('.tarol'));
        const m = await loadTexts(names.map(f => ({ path: at ? f.slice(at.length + 1) : f, text: git(repo, 'show', `${rev}:${f}`) })));
        return m.diagnostics.some(d => d.severity === 'error') ? undefined : parts(m.model);
    };
    let newer: { rev: string; date: string; subject: string; parts: ReturnType<typeof parts> } | undefined;
    for (const [i, [rev, date, subject]] of revs.entries()) {
        yield { done: i, of: revs.length };
        const p = await read(rev); if (!p) continue; // a version today's language doesn't read is left out
        if (newer) { const { parts: now, ...r } = newer, changes = between(p, now); if (changes.length) yield { ...r, changes }; }
        newer = { rev, date, subject, parts: p };
    }
}
function between(a: ReturnType<typeof parts>, b: ReturnType<typeof parts>): Revision['changes'] {
    const changes: Revision['changes'] = [];
    for (const [k, v] of b) { const o = a.get(k); if (!o) changes.push({ of: v.of, kind: '+', what: v.what, to: v.text }); else if (o.text !== v.text) changes.push({ of: v.of, kind: '~', what: v.what, from: o.text, to: v.text }); }
    for (const [k, v] of a) if (!b.has(k)) changes.push({ of: v.of, kind: '-', what: v.what, from: v.text });
    return changes;
}

/** Gives every page that asks the whole history of a product, and reads it once. */
export class Histories {
    private readonly read = new Map<string, { text: string; over: boolean; open: Set<ServerResponse>; by: ChildProcess }>();
    /** `folders`: the products' models by their key. `command`: this program, which reads a history with `--history <folder>`. */
    constructor(private readonly folders: Map<string, string>, private readonly command: string) { }
    send(path: string, r: ServerResponse): boolean {
        const key = /^\/data\/(.+)-history\.ndjson$/.exec(path)?.[1], folder = key && this.folders.get(key); if (!key || !folder) return false;
        const h = this.read.get(key) ?? this.start(key, folder);
        r.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' }); r.write(h.text);
        if (h.over) r.end(); else { h.open.add(r); r.on('close', () => { h.open.delete(r); }); }
        return true;
    }
    private start(key: string, folder: string) {
        const by = spawn(process.execPath, [this.command, '--history', folder], { stdio: ['ignore', 'pipe', 'inherit'] }), h = { text: '', over: false, open: new Set<ServerResponse>(), by };
        const over = () => { h.over = true; for (const r of h.open) r.end(); };
        by.stdout.setEncoding('utf8').on('data', (t: string) => { h.text += t; for (const r of h.open) r.write(t); }); by.on('close', over); by.on('error', over);
        this.read.set(key, h); return h;
    }
    stop() { for (const h of this.read.values()) h.by.kill(); }
}
