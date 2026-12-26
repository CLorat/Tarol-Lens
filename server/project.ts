// What the viewer shows of a product: its checked model, its source with where everything is declared and used, its generated C#,
// and what its own tests reach. How the model changed is read when somebody looks at it (history.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EmptyFileSystem, URI, AstUtils, type AstNode, type LangiumDocument } from '../../Tarol-Language/node_modules/langium/lib/index.js';
import { createTarolServices } from '../../Tarol-Language/packages/language/src/module.ts';
import { loadFolder, routeOf, type ModelIR } from '../../Tarol-Language/packages/language/src/index.ts';
import { generate } from '../../Tarol-Language/packages/cli/src/generate.ts';
import { ProductProblem } from './product.ts';
import { World, type Run } from '../app/src/interp.ts';
import { standIns } from '../app/src/standins.ts';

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

/** Which request is which command, view or list. */
export const routesOf = (model: ModelIR): [string, string, string][] => model.contexts.flatMap(c => [
    ...c.commands.filter(x => !x.internal).map(x => [routeOf.command(c, x), x.name]), ...c.views.map(x => [routeOf.view(c, x), x.name]), ...c.lists.map(x => [routeOf.list(c, x), x.name]),
].map(([r, name]): [string, string, string] => [...r!.split(' ') as [string, string], name!]));

/** What the viewer shows of the model in this folder. */
export async function projectData(o: { key: string, title: string, folder: string, start?: unknown }) {
    const { model, files, diagnostics } = await loadFolder(o.folder), errors = diagnostics.filter(d => d.severity === 'error');
    if (errors.length) throw new ProductProblem(`the model has errors:\n${errors.slice(0, 10).map(d => `  ${d.file}:${d.line}: ${d.message}`).join('\n')}`);
    const texts = files.map(path => ({ path, text: readFileSync(join(o.folder, path), 'utf8') }));
    return { model, data: { key: o.key, title: o.title, model, files: texts, ...(await positions(texts)), coverage: coverage(model), csharp: csharp(model), routes: routesOf(model), ...(o.start ? { start: o.start } : {}) } };
}
