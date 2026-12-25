// A recording against the model: do they agree, and does the test made from it hold?   tsx tools/replay.mts <recording.json> [--write <folder>]
import { readFileSync, writeFileSync } from 'node:fs';
import { loadFolder, loadTexts } from '../../../Tarol-Language/packages/language/src/index.ts';
import { World } from '../src/interp.ts';
import { standIns } from '../src/standins.ts';
import { Graph } from '../src/model.ts';
import { Reader, browserTest, compare, modelTest } from '../src/live.ts';
const data = JSON.parse(readFileSync(new URL('../public/data/rentals.json', import.meta.url), 'utf8')), rec = JSON.parse(readFileSync(process.argv[2]!, 'utf8'));
const root = new URL('../../../Tarol-Language/examples/rentals/model/', import.meta.url).pathname, files = (await loadFolder(root)).files.map(path => ({ path, text: readFileSync(root + path, 'utf8') }));
const read = (project: typeof data) => { const g = new Graph(project), r = new Reader(g, data.routes); for (const m of rec.log ?? rec) r.add(m); return { g, steps: r.steps.sort((a, b) => a.when - b.when) }; };
const { g, steps } = read(data), v = compare(g, steps, standIns), text = modelTest(g, steps); let bad = 0;
const say = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad++; };
say(!v.differs.length && v.of > 0, `product and model agree ${v.same} of ${v.of}${v.differs.length ? ': ' + v.differs.join(' | ') : ''}`);
const with1 = async (change: (t: string) => string) => { const r = await loadTexts([...files.map(f => ({ ...f, text: change(f.text) })), { path: 'recorded.tarol', text: `context Rentals\n\n${text}` }]); const p = JSON.stringify(r.problems ?? (r as { diagnostics?: unknown }).diagnostics ?? []); const c = r.model?.contexts[0], t = c?.tests.find(x => x.name === 'Recorded'); return { p, t, model: r.model }; };
const a = await with1(t => t);
say(!!a.t, `the recorded test is valid Tarol${a.t ? '' : ' ' + a.p.slice(0, 600)}`);
if (a.t) { const r = new World(a.model!, standIns).test('Rentals', a.t); say(r.ok, `the recorded test passes${r.ok ? '' : ': ' + r.why}`); }
// proof that both notice: the same recording against a model with another fee
const b = await with1(t => t.replace(/fee <- 50 EUR|fee <- 50/g, x => x.replace('50', '60')));
if (b.t && b.model) { const r = new World(b.model, standIns).test('Rentals', b.t); say(!r.ok || JSON.stringify(b.model) === JSON.stringify(a.model), `with another overdue fee the test fails: ${r.why}`); const o = read({ ...data, model: b.model }), w = compare(o.g, o.steps, standIns); say(w.differs.length > 0, `… and the comparison says: ${w.differs.join(' | ')}`); }
const out = process.argv.indexOf('--write'); if (out > 0) { writeFileSync(`${process.argv[out + 1]}/recorded.tarol`, `context Rentals\n\n${text}`); writeFileSync(`${process.argv[out + 1]}/recorded.spec.ts`, browserTest(steps)); }
process.exit(bad ? 1 : 0);
