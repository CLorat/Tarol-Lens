// tarol-lens: see a Tarol product and its model side by side, and play the model's tests on it.
// `USAGE` says how.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerResponse } from 'node:http';
import type { ModelIR } from '../../Tarol-Language/packages/language/src/ir.ts';
import { Play, testsOf, type Result } from './player.ts';
import { attached, freePort, productIn, ProductProblem, Running, type Product } from './product.ts';
import { changesOf, Histories } from './history.ts';
import { projectData } from './project.ts';
import { built, Scenarios } from './scenarios.ts';
import { domain, onStage, peopleOf } from '../app/src/people.ts';
import { Stage } from './stage.ts';
import { Systems } from './systems.ts';

// eng/pack.mjs lays the parts out beside the bundled file
declare const LENS_VERSION: string;
const here = dirname(fileURLToPath(import.meta.url)), parts = { pages: join(here, 'pages'), agent: join(here, 'agent.js'), probe: join(here, 'probe', 'Tarol.Lens.dll') };

async function main(args: string[]): Promise<number> {
    const options = new Map<string, string>(), rest: string[] = [];
    for (let i = 0; i < args.length; i++) { const a = args[i]!; if (a === '--port' || a === '--json' || a === '--history') { const v = args[++i]; if (!v) return usage(`${a} needs a value`); options.set(a, v); } else if (a === '--verbose' || a === '--version' || a === '--help') options.set(a, ''); else if (a.startsWith('-')) return usage(`unknown option ${a}`); else rest.push(a); }
    if (options.has('--version')) { console.log(LENS_VERSION); return 0; }
    if (options.has('--help')) return usage();
    // a process of its own for "Changes" (history.ts)
    const past = options.get('--history'); if (past) { for await (const l of changesOf(past)) await new Promise(ok => { process.stdout.write(`${JSON.stringify(l)}\n`, ok); }); return 0; }
    const command = ['live', 'show', 'test'].includes(rest[0] ?? '') ? rest.shift()! : 'live', folder = (p: string) => existsSync(p) && statSync(p).isDirectory();
    const port = Number(options.get('--port') ?? 4800); if (!Number.isInteger(port) || port < 0 || port > 65534) return usage('--port needs a port');
    if (command === 'show') { const no = rest.find(p => !folder(p)); return no ? usage(`${no} is no folder`) : show((rest.length ? rest : ['.']).map(productIn), port); }
    const at = rest[0] && folder(rest[0]) ? rest.shift()! : '.';
    // what is left names tests; a mistyped folder must not blame the current one
    if (rest.length && (command === 'live' || !['tarol.json', 'tarol-lens.json'].some(f => existsSync(join(at, f))))) return usage(`${rest[0]} is no folder`);
    return command === 'test' ? test(productIn(at), rest, options, port) : live(productIn(at), port);
}
function usage(problem?: string): number {
    const out = problem ? console.error : console.log; if (problem) out(`tarol-lens: ${problem}\n`); out(USAGE); return problem ? 2 : 0;
}
const USAGE = `tarol-lens [live] [<product>] [--port <n>]              the product beside its model, held
tarol-lens show [<product> …] [--port <n>]              models alone, without running anything
tarol-lens test [<product>] [<test> …] [--json <file>]  plays the model's tests on the product; exit code 1 when one fails
tarol-lens --version

<product> is a folder with tarol.json, and for live and test tarol-lens.json: how the product runs.
--verbose shows what the product writes.`;

const verbose = process.argv.includes('--verbose'), running: Running[] = []; let histories: Histories | undefined;
const readHistories = (products: Product[]) => { histories = new Histories(new Map(products.map(p => [p.key, p.model])), process.argv[1]!); return (path: string, r: ServerResponse) => histories!.send(path, r); };
let stopping = false;
const stop = () => { stopping = true; for (const r of running) r.stop(); histories?.stop(); };
const start = (name: string, run: string, cwd: string, env: Record<string, string>) => {
    const r = new Running(name, run, cwd, env, verbose); running.push(r);
    const failed = r.ended.then(code => { if (stopping) return new Promise<never>(() => { /* meant */ }); throw new ProductProblem(`the ${name} stopped (exit code ${code}): ${run}\n${r.tail.slice(-15).map(l => `  ${l}`).join('\n')}`); });
    failed.catch(() => { /* whoever waits for the product hears it */ }); return failed;
};
/** Starts the host with the probe and waits until it has connected; when somebody else starts it, says how. */
async function connect(product: Product, stage: Stage, systems: Systems, url: string): Promise<void> {
    const host = product.config.host!, env = { ...attached(parts.probe, `http://127.0.0.1:${stage.port}`), ASPNETCORE_URLS: url, ...systems.env, ...host.env };
    if (!host.run) console.log(`Waiting for the host. Reference the NuGet package Tarol.Lens in it and start it (Debug, Development) with\n  TAROL_LENS_URL=${env.TAROL_LENS_URL}${Object.entries(systems.env).map(([k, v]) => `\n  ${k}=${v}`).join('')}`);
    const died = host.run ? start('host', host.run, product.folder, env) : new Promise<never>(() => { /* not ours */ });
    let slow: ReturnType<typeof setTimeout> | undefined; const late = new Promise<never>((_, no) => { if (host.run) slow = setTimeout(() => { no(new ProductProblem(`the host did not connect within 3 minutes. Is it a Tarol host, does it run as Development, and does it keep DOTNET_STARTUP_HOOKS and TAROL_LENS_URL?\n${running[0]!.tail.slice(-15).map(l => `  ${l}`).join('\n')}`)); }, 180_000); });
    try { await Promise.race([stage.ready(), died, late]); } finally { clearTimeout(slow); }
    if (host.run) died.catch((e: Error) => { console.error(e.message); });
}

const people = (product: Product, model: ModelIR) => onStage(product.config.people ? Object.entries(product.config.people) : peopleOf(model));
const files = async (product: Product, more: object) => {
    const { model, data } = await projectData({ key: product.key, title: product.title, folder: product.model, ...(product.config.start ? { start: product.config.start } : {}) });
    return { model, file: [`/data/${product.key}.json`, JSON.stringify({ ...data, people: people(product, model), ...more })] as const };
};
const listed = (l: Product[]) => ['/data/products.json', JSON.stringify(l.map(p => [p.key, p.title]))] as const;

async function show(products: Product[], port: number): Promise<number> {
    const stage = new Stage({ port, pages: parts.pages, agent: parts.agent, send: readHistories(products), data: new Map([listed(products), ...await Promise.all(products.map(async p => (await files(p, {})).file))]) });
    await stage.listen(); for (const p of products) console.log(`${p.title}: http://127.0.0.1:${stage.port}/#${p.key}-map`); await forever(); return 0;
}

async function live(product: Product, port: number): Promise<number> {
    const over = forever(), { host, page } = product.config; if (!host) throw new ProductProblem(`${product.folder} has no tarol-lens.json with a "host", so the lens can't start the product. "tarol-lens show" opens the model alone.`);
    const more = { live: true, ...(page ? { page: { open: page.open ?? '/', ...(page.as ? { as: page.as } : {}) } } : {}), systems: Object.entries(product.config.systems ?? {}).map(([name, s]) => ({ name, title: s.title ?? name, answers: [...new Set(Object.values(s.receives ?? {}).flatMap(r => Object.keys(r.answers)))], sends: Object.entries(s.sends ?? {}).map(([what, x]) => ({ what, about: JSON.stringify(x.data ?? {}).includes('{call.') })) })) }, first = await files(product, more), data = new Map<string, string>([listed([product]), first.file]); let { model } = first;
    const url = host.url.replace(/\/$/, ''), refused = (why: string) => ({ ok: false, why }); let play: Play | undefined, all = false;
    const busy = () => refused(`${product.title} still waits for ${outside.missing} to answer, and a test moves its clock. Answer that call first.`);
    const leave = async () => { if (!play) return; outside.drop(); await play.leave(); play = undefined; };
    /** The lens' own page plays a test step by step, or all of them. */
    const plays: Record<string, (body: { context: string; test: string }) => Promise<object>> = {
        '/play': async body => {
            const t = testsOf(model, [`${body.context}.${body.test}`])[0]; if (!t) return refused(`There is no test ${body.test}.`);
            await leave(); if (outside.missing) return busy();
            play = new Play(stage, url, model, t.context, t.test); await play.begin(); return { ok: true };
        },
        '/play/step': async () => { if (!play) return refused('No test plays.'); await play.step(); return { ok: true, more: !!play.next }; },
        '/play/end': async () => { await leave(); return { ok: true }; },
        '/play/all': async () => {
            const tests = testsOf(model), results: Result[] = [], { log } = stage, before = log.length; await leave(); if (outside.missing) return busy();
            all = stage.quiet = true;
            try { for (const t of tests) { const r = await new Play(stage, url, model, t.context, t.test).all(); results.push(r); stage.say({ t: 'result', at: Date.now(), test: r.test, context: r.context, outcome: r.outcome, why: r.why, step: r.step, done: results.length, of: tests.length }); stage.log.splice(before); } }
            finally { all = stage.quiet = false; if (stage.state) stage.say(stage.state); outside.tell(); }
            return { ok: true };
        },
    };
    /** A recorded test, corrected by hand if need be, goes into the product's model and can be played at once. */
    const written = new Scenarios(product.model), scenarios: Record<string, (body: { context: string; text: string; was?: string }) => Promise<object>> = {
        '/scenario/check': async b => written.check(String(b.context), String(b.text)),
        '/scenario/save': async b => {
            const saved = await written.save(String(b.context), String(b.text), b.was === undefined ? undefined : String(b.was)); if (!saved.ok) return saved;
            // the product runs as it was built: of a model that changed since, only the file is written
            const now = await files(product, more); if (built(now.model) !== built(model)) return { ...saved, stale: true };
            ({ model } = now); data.set(...now.file); return saved;
        },
    };
    /** What the panes of the outside systems ask for. */
    const systems: Record<string, (body: any) => Promise<object>> = {
        '/system/answer': async b => outside.answer(Number(b.call), typeof b.answer === 'string' ? b.answer : undefined),
        '/system/always': async b => outside.answerAlways(String(b.system), typeof b.answer === 'string' ? b.answer : null),
        '/system/send': async b => outside.send(String(b.system), String(b.what), b.call === undefined ? undefined : Number(b.call)),
        '/system/again': async b => outside.again(Number(b.message)),
    };
    const stage: Stage = new Stage({ port, pages: parts.pages, agent: parts.agent, data, send: readHistories([product]), ...(page ? { page: new URL(page.url), signsIn: !!page.as } : {}), greet: () => outside.any ? [{ t: 'systems', systems: outside.state }] : [], routes: (path, body) => { const does = ([plays, systems, scenarios] as Record<string, ((body: any) => Promise<object>) | undefined>[]).map(x => x[path]).find(x => x !== undefined); return all && does ? Promise.resolve(refused('The tests play.')) : does?.(body); } });
    const outside = new Systems(stage, product.config.systems ?? {}, url); await stage.listen(); if (outside.any) await outside.listen(port && port + 2); stage.seat(people(product, model));
    if (page?.run) start('page', page.run, product.folder, { ...page.env }).catch((e: Error) => { console.error(e.message); });
    // stopped while the product starts, it has to end what it started too
    console.log(`${product.title} is starting …`); if (await Promise.race([connect(product, stage, outside, url).then(() => false), over.then(() => true)])) return 130;
    console.log(`${product.title}: http://${domain}:${stage.port}/#${product.key}-live`); await over; return 0;
}
/** Until Ctrl C. */
const forever = () => new Promise<void>(ok => { for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { ok(); }); });

async function test(product: Product, names: string[], options: Map<string, string>, port: number): Promise<number> {
    const { config } = product; if (!config.host) throw new ProductProblem(`${product.folder} has no tarol-lens.json with a "host": how the product runs.`);
    const { loadFolder } = await import('../../Tarol-Language/packages/language/src/index.ts'), { model, diagnostics } = await loadFolder(product.model); if (diagnostics.some(d => d.severity === 'error')) throw new ProductProblem(`the model has errors; run "tarol check ${product.folder}"`);
    const tests = testsOf(model as ModelIR, names), known = new Set(tests.flatMap(t => [t.test.name, `${t.context}.${t.test.name}`])), missing = names.filter(n => !known.has(n)); if (missing.length) throw new ProductProblem(`no test ${missing.join(', ')}`);
    // a host that somebody else starts has to know the port
    const stage = new Stage({ port: config.host.run ? 0 : port, pages: parts.pages, agent: parts.agent }); await stage.listen();
    for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { stop(); process.exit(130); });
    // a host of its own on a port of its own, beside whatever runs already
    const url = config.host.run ? `http://127.0.0.1:${await freePort()}` : config.host.url.replace(/\/$/, ''), outside = new Systems(stage, config.systems ?? {}, url), began = performance.now(); if (outside.any) await outside.listen(config.host.run ? 0 : port + 2);
    await connect(product, stage, outside, url); const up = performance.now(), results: Result[] = [];
    try {
        for (const t of tests) {
            const play = new Play(stage, url, model as ModelIR, t.context, t.test), r = await play.all(); results.push(r);
            if (r.outcome !== 'unplayable' || names.length) report(r, t.test.steps.length);
        }
    } finally { stage.close(); outside.close(); }
    const n = (o: Result['outcome']) => results.filter(r => r.outcome === o), cannot = n('unplayable');
    if (cannot.length && !names.length) { console.log('\nNot playable on the product:'); for (const [why, l] of Map.groupBy(cannot, r => r.why!)) console.log(`  ${l.map(r => r.test).join(', ')}\n    ${why}`); }
    console.log(`\n${n('passed').length} passed, ${n('failed').length} failed, ${cannot.length} not playable, of ${results.length}. ${((performance.now() - up) / 1000).toFixed(1)} s, after ${((up - began) / 1000).toFixed(1)} s to start the product.`);
    const file = options.get('--json'); if (file) writeFileSync(file, JSON.stringify(results, null, 2) + '\n');
    return n('failed').length ? 1 : 0;
}
function report(r: Result, of: number) {
    console.log(`${{ passed: 'ok  ', failed: 'FAIL', unplayable: '–   ' }[r.outcome]} ${r.test}, ${r.ms} ms`);
    if (r.outcome !== 'passed' || verbose) for (const s of r.steps) console.log(`       ${s.i + 1}/${of} ${s.ok ? s.how : `${r.outcome === 'failed' ? '✗' : '–'} ${s.why}`}`);
}

main(process.argv.slice(2)).then(code => { stop(); process.exit(code); }, (e: unknown) => { stop(); console.error(e instanceof ProductProblem ? `tarol-lens: ${e.message}` : e); process.exit(1); });
