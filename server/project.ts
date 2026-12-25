// What the viewer shows of a product: its checked model, its source with where everything is declared and used, its generated C#,
// how the model changed in git, and what its own tests reach.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EmptyFileSystem, URI, AstUtils, type AstNode, type LangiumDocument } from '../../Tarol-Language/node_modules/langium/lib/index.js';
import { createTarolServices } from '../../Tarol-Language/packages/language/src/module.ts';
import * as language from '../../Tarol-Language/packages/language/src/index.ts';
import { loadFolder, loadTexts, exprText, routeOf, typeText, type ModelIR } from '../../Tarol-Language/packages/language/src/index.ts';
import { generate } from '../../Tarol-Language/packages/cli/src/generate.ts';
import { World, type Run } from '../app/src/interp.ts';
import { standIns } from '../app/src/standins.ts';

const git = (repo: string, ...a: string[]) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });

/** The id of a declaration, as the views name it. */
function idOf(n: AstNode): string | undefined {
    const file = AstUtils.findRootNode(n) as unknown as { context?: string };
    const name = (n as { name?: string }).name ?? (n as { code?: string }).code;
    if (!name) return undefined;
    const up = (t: string) => { let p: AstNode | undefined = n.$container; while (p && p.$type !== t) p = p.$container; return (p as { name?: string } | undefined)?.name; };
    const c = file.context, a = up('AggregateDecl'), e = up('EntityDecl'), ev = up('EventDecl'), cmd = up('CommandDecl');
    switch (n.$type) {
        case 'AggregateDecl': return `agg:${c}.${name}`;
        case 'EventDecl': return `evt:${c}.${a}.${e ? e + '.' : ''}${name}`;
        case 'CommandDecl': return `cmd:${c}.${name}`;
        case 'ListDecl': return `list:${c}.${name}`;
        case 'ViewDecl': return `view:${c}.${name}`;
        case 'RoleDecl': return `role:${c}.${name}`;
        case 'ScreenDecl': return `screen:${c}.${name}`;
        case 'RuleDecl': return `rule:${c}.${name}`;
        case 'FindingDecl': return `find:${c}.${name}`;
        case 'TaskDecl': return `agg:${c}.${name}`;
        case 'OperationDecl': return `op:${c}.${name}`;
        case 'TestDecl': return `test:${c}.${name}`;
        case 'ErrorDecl': return `err:${c}.${a ? a + '.' : ''}${name}`;
        case 'RecordDecl': case 'ValueDecl': case 'EnumDecl': return `type:${c}.${name}`;
        case 'Field': return ev ? `ef:${c}.${a}.${e ? e + '.' : ''}${ev}.${name}` : cmd ? `in:${c}.${cmd}.${name}` : a ? `field:${c}.${a}.${e ? e + '.' : ''}${name}` : undefined;
        case 'DerivedDecl': return a ? `field:${c}.${a}.${name}` : undefined;
        case 'StateDecl': return a ? `state:${c}.${a}.${name}` : undefined;
        case 'GuardDecl': return cmd ? `guard:${c}.${cmd}.${name}` : undefined;
    }
    return undefined;
}

/** Where everything is declared, and where it is named. */
async function positions(texts: { path: string, text: string }[]) {
    const { shared } = createTarolServices(EmptyFileSystem);
    const docs: LangiumDocument[] = texts.map(t => shared.workspace.LangiumDocumentFactory.fromString(t.text, URI.file('/model/' + t.path)));
    docs.forEach(d => shared.workspace.LangiumDocuments.addDocument(d));
    await shared.workspace.DocumentBuilder.build(docs, { validation: false });
    const at: Record<string, [number, number, number]> = {}, uses: [number, number, number, number, string][] = [], steps: Record<string, [number, number][]> = {};
    docs.forEach((d, f) => {
        for (const n of AstUtils.streamAllContents(d.parseResult.value)) {
            const id = idOf(n), r = n.$cstNode?.range;
            if (id && r && !(id in at)) at[id] = [f, r.start.line + 1, r.end.line + 1];
            if (id && n.$type === 'TestDecl') steps[id] = (n as unknown as { steps: AstNode[] }).steps.map(s => [s.$cstNode!.range.start.line + 1, s.$cstNode!.range.end.line + 1]);
        }
        for (const r of d.references) {
            const t = 'ref' in r ? r.ref : undefined, x = r.$refNode?.range, id = t && idOf(t);
            if (id && x) uses.push([f, x.start.line + 1, x.start.character, x.end.character, id]);
        }
    });
    return { at, uses, steps };
}

/** The model as flat parts: what a change of it is made of. */
function parts(m: ModelIR): Map<string, { of: string, what: string, text: string }> {
    const p = new Map<string, { of: string, what: string, text: string }>();
    const add = (of: string, what: string, name: string, text = '') => p.set(`${of}|${what}|${name}`, { of, what: name ? `${what} ${name}` : what, text });
    for (const c of m.contexts) {
        for (const a of c.aggregates) {
            const id = `agg:${c.name}.${a.name}`;
            add(id, 'aggregate', '');
            a.fields.forEach(f => add(id, 'field', f.name, typeText(f.type) + (f.pii ? ' pii' : '')));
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

async function history(repo: string, folder: string) {
    const log = git(repo, 'log', '--reverse', '--format=%h\t%ad\t%s', '--date=short', '--', folder).trim().split('\n');
    const read = async (rev: string) => {
        const names = git(repo, 'ls-tree', '-r', '--name-only', rev, folder).trim().split('\n').filter(f => f.endsWith('.tarol'));
        const m = await loadTexts(names.map(f => ({ path: f.slice(folder.length + 1), text: git(repo, 'show', `${rev}:${f}`) })));
        return m.diagnostics.some(d => d.severity === 'error') ? undefined : parts(m.model);
    };
    const revs = (await Promise.all(log.map(async l => { const [rev, date, subject] = l.split('\t') as [string, string, string]; return { rev, date, subject, parts: await read(rev) }; }))).filter(r => r.parts);
    return revs.slice(1).map((r, i) => {
        const a = revs[i]!.parts!, b = r.parts!, changes: { of: string, kind: '+' | '-' | '~', what: string, from?: string, to?: string }[] = [];
        for (const [k, v] of b) { const o = a.get(k); if (!o) changes.push({ of: v.of, kind: '+', what: v.what, to: v.text }); else if (o.text !== v.text) changes.push({ of: v.of, kind: '~', what: v.what, from: o.text, to: v.text }); }
        for (const [k, v] of a) if (!b.has(k)) changes.push({ of: v.of, kind: '-', what: v.what, from: v.text });
        return { rev: r.rev, date: r.date, subject: r.subject, changes };
    }).filter(r => r.changes.length > 0).reverse();
}

/** What the model's own tests reach, by running them. */
function coverage(model: ModelIR) {
    const n: Record<string, number> = {}, hit = (k: string) => { n[k] = (n[k] ?? 0) + 1; };
    let pass = 0, code = 0, total = 0;
    const results: Record<string, string> = {};
    for (const c of model.contexts) for (const t of c.tests) {
        total++;
        const r = new World(model, standIns).test(c.name, t, (run: Run | null) => {
            if (!run) return;
            hit(`cmd:${run.ctx}.${run.command}`);
            if (run.error) hit(`error:${run.ctx}.${run.command}.${run.error.name}`);
            for (const x of run.checks) if (x.kind === 'guard') hit(`guard:${run.ctx}.${run.command}.${x.name}:${x.ok ? 'held' : 'refused'}`);
            for (const f of run.facts) { hit(`evt:${f.ctx}.${f.aggregate}.${f.entity ? f.entity + '.' : ''}${f.event}`); if (f.from !== f.to) hit(`move:${f.ctx}.${f.aggregate}.${f.from ?? ''}>${f.to}:${run.command}`); }
        });
        results[`${c.name}.${t.name}`] = r.ok ? 'pass' : r.code ? 'code' : r.why ?? 'fail';
        if (r.ok) pass++; else if (r.code) code++;
    }
    return { total, pass, code, hits: n, results };
}

function csharp(model: ModelIR) {
    const files: Record<string, string> = {};
    const g = generate(model, { net: true, ui: false }, () => {}, {});
    for (const [c, o] of g.net ?? []) for (const [path, text] of o.files) if (path.endsWith('.cs')) files[`${c}/${path}`] = text;
    return files;
}

/** What the language can say since the version after 0.8.0-beta.8: a recorded test uses it only then. */
export const words = 'runsReactions' in language ? ['person', 'waits', 'runs'] : [];

/** Which request is which command, view or list. */
export const routesOf = (model: ModelIR): [string, string, string][] => model.contexts.flatMap(c => [
    ...c.commands.filter(x => !x.internal).map(x => [routeOf.command(c, x), x.name]), ...c.views.map(x => [routeOf.view(c, x), x.name]), ...c.lists.map(x => [routeOf.list(c, x), x.name]),
].map(([r, name]): [string, string, string] => [...r!.split(' ') as [string, string], name!]));

export type History = Awaited<ReturnType<typeof history>>;
/** What the viewer shows of the model in this folder. The history is empty when the folder isn't in a git repository; `before`: read already, it doesn't change while the lens runs. */
export async function projectData(o: { key: string, title: string, folder: string, start?: unknown, before?: History }) {
    const { model, files, diagnostics } = await loadFolder(o.folder), errors = diagnostics.filter(d => d.severity === 'error');
    if (errors.length) throw new Error(`the model has errors:\n${errors.slice(0, 10).map(d => `  ${d.file}:${d.line}: ${d.message}`).join('\n')}`);
    const texts = files.map(path => ({ path, text: readFileSync(join(o.folder, path), 'utf8') }));
    let changes: History = o.before ?? [];
    if (!o.before) try { changes = await history(git(o.folder, 'rev-parse', '--show-toplevel').trim(), git(o.folder, 'rev-parse', '--show-prefix').trim().replace(/\/$/, '')); } catch { /* no git here, or a shallow copy */ }
    return { model, data: { key: o.key, title: o.title, model, files: texts, ...(await positions(texts)), history: changes, coverage: coverage(model), csharp: csharp(model), routes: routesOf(model), words, ...(o.start ? { start: o.start } : {}) } };
}
