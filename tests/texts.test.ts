// Formatted texts: as words, as the product's JSON and mark, in the model's own play, and on the running example with its pictures. On
// PostgreSQL when ConnectionStrings__Rentals names an empty database (eng/test-postgres.sh).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { deflateSync, crc32 } from 'node:zlib';
import { loadFolder, loadTexts } from '../../Tarol-Language/packages/language/src/index.ts';
import type { ModelIR, TextRulesIR } from '../../Tarol-Language/packages/language/src/ir.ts';
import { World } from '../app/src/interp.ts';
import { browserTest, compare, modelTest, Reader, show } from '../app/src/live.ts';
import { Graph, type Project } from '../app/src/model.ts';
import { flowPicture } from '../app/src/scenes.ts';
import { standIns } from '../app/src/standins.ts';
import { checkText, emptyText, Formatted, isText, markOf, paragraphsOf, plainOf, textJson, typed, type RawText } from '../app/src/texts.ts';
import { smells, words } from '../app/src/words.ts';
import { Play, testsOf } from '../server/player.ts';
import { attached, freePort, Running } from '../server/product.ts';
import { routesOf } from '../server/project.ts';
import { Stage } from '../server/stage.ts';

const root = process.cwd(), folder = `${root}/../Tarol-Language/examples/rentals/model`, files = (await loadFolder(folder)).files.map(path => ({ path, text: readFileSync(`${folder}/${path}`, 'utf8') }));
const withTests = async (file: string, change = (t: string) => t) => { const r = await loadTexts([...files.map(f => ({ ...f, text: change(f.text) })), { path: file, text: readFileSync(`${root}/tests/${file}`, 'utf8') }]); assert.deepEqual(r.diagnostics.filter(d => d.severity === 'error'), []); return r.model; };
const model = await withTests('texts.tarol'), own = (m: ModelIR) => testsOf(m).filter(t => m.contexts.some(c => c.tests.find(x => x === t.test)) && /Text|Writer/.test(t.test.name));
const graph = (m: ModelIR) => new Graph({ key: 'rentals', title: 'Rentals', model: m, files: [], at: {}, uses: [], steps: {}, coverage: { total: 0, pass: 0, code: 0, hits: {}, results: {} }, csharp: {} } as Project);

const rich: RawText = JSON.parse('{"parts":[{"kind":"heading","id":"aaaaaa","runs":[{"bold":false,"text":"Change "},{"text":"a tube"}],"level":1},{"id":"bbbbbb","kind":"number","level":1,"runs":[{"text":"Take the "},{"text":"wheel","bold":true},{"text":" off."}]},{"id":"cccccc","kind":"number","level":1,"runs":[{"text":"See "},{"target":"guide","id":"g1"}]},{"id":"dddddd","kind":"image","image":"p1","alt":"the wheel","width":100},{"id":"eeeeee","kind":"paragraph","runs":[]}],"v":1}');
test('a text has the JSON and the mark every writer of Tarol gives it, and is read as words', () => {
    // as Tarol.RichText writes it: members in their order, equal neighbours joined, without what says nothing and the empty end
    assert.equal(textJson(rich), '{"v":1,"parts":[{"id":"aaaaaa","kind":"heading","level":1,"runs":[{"text":"Change a tube"}]},{"id":"bbbbbb","kind":"number","level":1,"runs":[{"text":"Take the "},{"text":"wheel","bold":true},{"text":" off."}]},{"id":"cccccc","kind":"number","level":1,"runs":[{"text":"See "},{"target":"guide","id":"g1"}]},{"id":"dddddd","kind":"image","image":"p1","alt":"the wheel"}]}');
    for (const s of ['', 'a'.repeat(55), 'a'.repeat(56), 'ä'.repeat(300), textJson(rich)]) assert.equal(markOf(s), createHash('sha256').update(s).digest('hex').slice(0, 16)); assert.equal(emptyText.mark, '81643a8cb1b8d458');
    assert.equal(plainOf(rich), 'Change a tube\n1. Take the wheel off.\n2. See [guide]\n[picture: the wheel]'); assert.equal(show({ v: 1, parts: [] }), '–'); assert.equal(show({ text: rich }), plainOf(rich)); assert.equal(isText({ v: 1 }), false); assert.equal(plainOf({ v: 2 } as RawText), '[a text of version 2]');
});
test('lines somebody types are paragraphs, and what they leave alone stays the same paragraph', () => {
    let n = 0; const id = () => `new00${++n}`, was = typed('One.\n\nTwo.\r\n', undefined, id); assert.deepEqual(was.parts.map(p => [p.id, p.runs![0]!.text]), [['new001', 'One.'], ['new002', 'Two.']]);
    assert.deepEqual(typed('Two.\nThree.\nTwo.', was, id).parts.map(p => p.id), ['new002', 'new003', 'new004']); assert.deepEqual(paragraphsOf(was), ['One.', 'Two.']); assert.equal(paragraphsOf(rich), undefined); assert.equal(textJson(typed(' \n ')), emptyText.json);
});
test('the rules of a field are asked of plain paragraphs, and what only the product knows is said', () => {
    const rules: TextRulesIR = { max: 10, images: true }, text = (s: string, was?: RawText) => new Formatted(typed(s, was)), says = (t: Formatted, was?: Formatted) => checkText(rules, t, was);
    assert.deepEqual(says(text('Ten chars.')), {}); assert.deepEqual(says(text('Eleven char')), { refused: 'Text.TooLong' }); assert.deepEqual(says(text('👩‍🔧👩‍🔧👩‍🔧')), {}, 'signs count as the server counts them'); assert.deepEqual(says(text('a\u200db')), { refused: 'Text.Character' });
    // a text that was too long may become shorter, and stay
    const long = text('Much too long a text'); assert.deepEqual(says(text('Too long a text', long.raw), long), {}); assert.deepEqual(says(long, long), {});
    assert.match(says(new Formatted(rich)).unknown!, /whether the text may hold this heading is checked by the product/); assert.deepEqual(says(new Formatted({ v: 1, parts: [...rich.parts, ...typed('New.').parts] }), new Formatted(rich)), { refused: 'Text.TooLong' });
    assert.deepEqual(says(new Formatted({ v: 1, parts: [typed('a').parts[0]!, typed('a').parts[0]!].map(p => ({ ...p, id: 'same01' })) })), { refused: 'Text.PartTwice' });
});
test('the model’s tests play with texts in the browser, and another rule is noticed', async () => {
    const failed = (m: ModelIR) => own(m).filter(t => !new World(m, standIns).test(t.context, t.test).ok).map(t => t.test.name); assert.deepEqual(failed(model), []);
    assert.deepEqual(failed(await withTests('texts.tarol', t => t.replace('max 5000', 'max 6000'))), ['ATextIsNotTooLong']);
    assert.deepEqual(failed(await withTests('texts.tarol', t => t.replace('input.startedFrom == mark(text) raises', 'input.startedFrom == input.startedFrom raises'))), ['TheTextIsWrittenOnce', 'TheSecondWriterIsToldOfTheFirst']);
    assert.deepEqual(failed(await withTests('texts.tarol', t => t.replace('skip when input.text == text', ''))), ['TheEmptyTextIsNothingNew']);
});
test('what the stored state names is read, not what somebody sent', () => {
    const w = new World(model, standIns), ran: string[] = []; assert.deepEqual(w.test('Rentals', testsOf(model, ['AnInvoiceIsReducedWithinItsOwnRide'])[0]!.test, r => { if (r) ran.push(r.command); }), { ok: true }); assert.ok(ran.includes('ReduceInvoice'));
    const [invoice] = w.of('Rentals', 'Invoice'), again = () => w.exec('Rentals', 'ReduceInvoice', { amount: 1 }, { target: invoice!.id }); assert.notEqual(again().error?.code, 'Rental.NotFound');
    w.instances.delete(String(invoice!.fields['rental'])); const gone = again(); assert.equal(gone.error?.code, 'Rental.NotFound'); assert.deepEqual(gone.missing, ['Rental']);
});
test('a recorded browser test types the words, and says when they had looks', () => {
    const act = (rich: string, value: string) => ({ n: 1, t: 'act', what: 'fill', role: 'textbox', name: 'Text', dialog: 'Write repair guide', value, rich, at: 0, story: 1 }), line = (m: object) => browserTest([{ kind: 'act', title: '', when: 0, story: 1, m } as never], '/');
    assert.match(line(act('plain', 'One.\nTwo.')), /only its words are typed here\.\n[^\n]*\{ name: "Text", exact: true \}\)\.fill\("One\.\\nTwo\."\);/); assert.match(line(act('looks', 'One.')), /What was typed had looks \(headings, lists, pictures\): only its words are typed here/);
    const file = line({ ...act('', '(a file)'), name: '' }); assert.match(file, /\/\/ Here somebody chose a file in "Write repair guide": the lens doesn't keep it\./); assert.doesNotMatch(file, /fill\(/);
});
test('the inspector says what a text may hold, who looks up what it leads to, and what the picture of a change checks', () => {
    const g = graph(model), all = (id: string) => words(g, id, 'en').join(' ');
    assert.match(all('agg:Rentals.RepairGuide'), /Text is a formatted text: paragraphs, headings 1 to 2, lists, pictures, bold, italic and links to guide, at most 5000 characters\./);
    const write = all('cmd:Rentals.WriteRepairGuide'); assert.match(write, /Refused unless started from is the mark of text/); assert.match(write, /Refused when text has something new that text may not hold/); assert.match(write, /Whether the things it newly names \(a guide and a picture\) are there for this person is looked up by C# code \(KnownTargets\)/); assert.match(write, /keeps the pictures of its text/); assert.match(write, /a request as long as the longest text/);
    assert.match(all('cmd:Rentals.ReduceInvoice'), /Looks at the \[\[agg:Rentals\.Rental\|[^\]]+\]\] this Invoice names \(rental\): whoever uses it doesn’t say which one\./);
    assert.ok(smells(g).some(s => s.id === 'cmd:Rentals.WriteRepairGuide' && s.text === 'What a text leads to is looked up in C#'));
    assert.ok(flowPicture(g, 'cmd:Rentals.WriteRepairGuide', { data: true, reads: true, checks: true }).cards.find(c => c.id === 'cmd:Rentals.WriteRepairGuide')!.rows.some(r => r.id === 'x:text'));
});

// ---- on the product ----
const stage = new Stage({ port: 0, pages: '', agent: '' }); let host: Running, url = '';
before(async () => {
    await stage.listen(); url = `http://127.0.0.1:${await freePort()}`;
    host = new Running('host', 'dotnet demo/Rentals.Live/bin/Debug/net11.0/Rentals.Live.dll --Logging:LogLevel:Default=Warning', root, { ...attached(`${root}/npm/dist/probe/Tarol.Lens.dll`, `http://127.0.0.1:${stage.port}`), ASPNETCORE_URLS: url }, false); await Promise.race([stage.ready(), host.ended.then(() => { throw new Error(host.tail.join('\n')); })]);
});
after(() => { host.stop(); stage.close(); });
const tenant = Stage.tenant(), mo = { user: 'mo', roles: ['mechanic'], tenant }, ada = { user: 'ada', roles: ['rider'], tenant };
/** One request as the page makes it: the lens hears of it as from a pane. */
let calls = 0;
async function ask(method: string, path: string, body?: object | Buffer, who = mo) {
    const trace = (++calls).toString(16).padStart(32, '0'), json = body !== undefined && !Buffer.isBuffer(body); stage.say({ t: 'request', at: Date.now(), by: who.user, method, path, trace, body: json ? body : null });
    const r = await fetch(url + path, { method, headers: { ...stage.signIn(who), traceparent: `00-${trace}-00000000000000a1-01`, ...(body ? { 'content-type': json ? 'application/json' : 'image/png' } : {}) }, ...(body ? { body: json ? JSON.stringify(body) : new Uint8Array(body as Buffer) } : {}) });
    const bytes = Buffer.from(await r.arrayBuffer()); let answer: any; try { answer = JSON.parse(bytes.toString()); } catch { /* a file, or nothing */ }
    const code = r.status < 400 ? undefined : answer?.code ?? Object.values(answer?.errors ?? {}).flat()[0]; stage.say({ t: 'response', at: Date.now(), by: who.user, method, path, trace, status: r.status, ms: 1, code, detail: r.status < 400 ? undefined : answer });
    return { status: r.status, answer, bytes, code };
}
const guide = async () => { const r = await ask('POST', '/repair-guides', { title: 'Change a tube' }); assert.equal(r.status, 201); await stage.ask({ what: 'sync' }); return stage.log.findLast(m => m.t === 'event' && String(m['type']).endsWith('+Added') && m['tenant'] === tenant)!['stream'] as string; };
const view = async (id: string) => (await ask('GET', `/repair-guides/${id}`)).answer as { text: RawText; textMark: string };
/** A picture of 8 × 8 points. */
const png = (() => { const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); }, head = Buffer.from([0, 0, 0, 8, 0, 0, 0, 8, 8, 2, 0, 0, 0]); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc(8 * 25, 90))), chunk('IEND', Buffer.alloc(0))]); })();
/** What the lens reads of everything since. */
const read = (from: number, m = model) => { const g = graph(m), r = new Reader(g, routesOf(m)); for (const x of stage.log.filter(y => y.n > from)) r.add(x as never); return { g, steps: r.steps.sort((a, b) => a.when - b.when) }; };
const settled = async () => { await stage.ask({ what: 'sync' }); await new Promise(r => setTimeout(r, 300)); await stage.ask({ what: 'sync' }); };

test('the tests with texts play on the product as in the browser', async () => {
    for (const t of own(model)) { const r = await new Play(stage, url, model, t.context, t.test).all(); assert.equal(r.outcome, 'passed', `${r.test}: ${r.why}`); }
});
test('a text with pictures goes through the probe: kept by its event, compared with the model, read as words, and recorded as a test', async () => {
    await stage.ask({ what: 'work', hold: false }); const from = stage.log.at(-1)!.n, id = await guide(), other = await guide(), first = await view(id); assert.deepEqual([first.text, first.textMark], [{ v: 1, parts: [] }, emptyText.mark]);
    const up = await ask('POST', `/repair-guides/${id}/pictures`, png); assert.equal(up.status, 200, JSON.stringify(up.answer)); const picture = up.answer.file.id as string, eve = { ...mo, user: 'eve' }, seenBy = async (who: typeof mo) => (await ask('GET', `/repair-guides/${id}/pictures/${picture}`, undefined, who)).status; assert.deepEqual([await seenBy(mo), await seenBy(eve)], [200, 404], 'nobody else sees an upload');
    const text = JSON.parse(JSON.stringify(rich).replace('"p1"', JSON.stringify(picture)).replace('"g1"', JSON.stringify(other))) as RawText, write = (t: RawText, startedFrom: string, g = id) => ask('POST', `/repair-guides/${g}/write-repair-guide`, { text: t, startedFrom });
    // a picture belongs to one guide: in another one's text it is refused, and with it everything of that commit
    const wrong = await write(text, emptyText.mark, other); assert.match(wrong.code, /^(Text\.ImageUnknown|File\.NotUsable)$/);
    const ok = await write(text, emptyText.mark); assert.ok(ok.status < 300, JSON.stringify(ok.answer)); const now = await view(id); assert.equal(textJson(now.text), textJson(text)); assert.equal(now.textMark, new Formatted(text).mark, 'the lens makes the mark the product makes');
    assert.equal(await seenBy(eve), 200, 'the event kept it'); const file = await ask('GET', `/repair-guides/${id}/pictures/${picture}`); assert.equal(file.status, 200); assert.ok(file.bytes.subarray(1, 4).equals(Buffer.from('PNG')));
    const deep = { v: 1, parts: [{ id: 'ffffff', kind: 'heading', level: 3, runs: [{ text: 'Too deep' }] }] } as RawText; assert.equal((await write(deep, now.textMark)).code, 'Text.NotAllowed'); assert.equal((await write(typed('Mine.'), 'of another text')).code, 'RepairGuide.TextChanged');
    const plain = typed('Take it off.\nClean it.', undefined, (() => { let n = 0; return () => `line0${++n}`; })()); assert.ok((await write(plain, now.textMark)).status < 300); await settled();

    const { g, steps } = read(from), verdict = compare(g, steps, standIns); assert.deepEqual(verdict.differs, []); assert.ok(verdict.same >= 4, `compared ${verdict.same}`);
    assert.ok(verdict.left.length >= 2 && verdict.left.every(l => /^WriteRepairGuide: text: whether the text may hold this heading is checked by the product/.test(l)), verdict.left.join('\n'));
    const written = steps.filter(s => s.kind === 'event' && s.title === 'TextWritten'); assert.equal(written[0]!.values!['text'], 'Change a tube\n1. Take the wheel off.\n2. See [guide]\n[picture: the wheel]'); assert.equal(written[1]!.values!['text'], 'Take it off.\nClean it.');
    const no = steps.find(s => s.kind === 'refused' && s.m['code'] === 'Text.NotAllowed')!; assert.deepEqual([no.title, no.sub, no.rule], ['The text may not hold this', 'refused: Text.NotAllowed in text, at “Too deep”', 'x:text']);
    // another text in the model's world is noticed
    const e = stage.log.findLast(m => m.t === 'event' && m['stream'] === id)!, was = e['data'].text; e['data'].text = typed('Take it off.\nClean it!'); const differs = compare(read(from).g, read(from).steps, standIns).differs.join(); e['data'].text = was; assert.match(differs, /TextWritten: text is Take it off\.\nClean it!, the model says Take it off\.\nClean it\./);

    const recorded = modelTest(g, steps, { mo: ['mechanic'] }); assert.match(recorded, /\/\/ text had more than one plain paragraph: a test gives a formatted text as words, so here it is one paragraph\./); assert.match(recorded, /WriteRepairGuide \{ text <- "Change a tube\\n1\. Take/); assert.match(recorded, /ran WriteRepairGuide on repairGuide, refused with Text\.NotAllowed: it (was about what text held|goes on from a text that was there)/);
    assert.match(recorded, /Here mo ran WriteRepairGuide on repairGuide: it goes on from a text that was there, and the language can't name the mark of one yet\./); assert.match(recorded, /when WriteRepairGuide \{ text <- "Mine\."  startedFrom <- "of another text" \}[^\n]*\n  then error TextChanged/);
    const again = await loadTexts([...files, { path: 'recorded.tarol', text: `context Rentals\n\n${recorded}` }]); assert.deepEqual(again.diagnostics.filter(d => d.severity === 'error').map(d => d.message), []);
    const [t] = testsOf(again.model, ['Recorded']); assert.deepEqual(new World(again.model, standIns).test(t!.context, t!.test), { ok: true }); const played = await new Play(stage, url, again.model, t!.context, t!.test).all(); assert.equal(played.outcome, 'passed', played.why);
});
test('changes at the same moment keep their own events', async () => {
    const from = stage.log.at(-1)!.n, titles = Array.from({ length: 12 }, (_, i) => `Guide ${i}`); await Promise.all(titles.map(title => ask('POST', '/repair-guides', { title }))); await settled();
    const { g, steps } = read(from), pairs = steps.filter(s => s.kind === 'command').map(c => [steps.find(a => a.kind === 'ask' && a.m['trace'] === c.m['trace'])!.m['body'].title, ...steps.filter(e => e.of === c.m.n).map(e => e.values!['title'])]);
    assert.equal(pairs.length, 12); for (const p of pairs) assert.deepEqual(p, [p[0], p[0]]); assert.deepEqual(compare(g, steps, standIns), { same: 12, of: 12, differs: [], left: [], told: [] });
});
test('several people save one text at the same moment: the one who did is named, and the others are refused after it', async () => {
    const from = stage.log.at(-1)!.n, people = ['mo', 'lea', 'kim', 'ove'], rounds: { id: string; saved: string[]; refused: string[] }[] = [];
    for (let i = 0; i < 25; i++) {
        const id = await guide(), all = await Promise.all(people.slice(0, i % 2 ? 2 : 4).map(async user => ({ user, ...await ask('POST', `/repair-guides/${id}/write-repair-guide`, { text: typed(`By ${user}.`), startedFrom: emptyText.mark }, { ...mo, user }) })));
        assert.ok(all.every(r => r.status === 204 || r.code === 'RepairGuide.TextChanged'), JSON.stringify(all)); rounds.push({ id, saved: all.filter(r => r.status === 204).map(r => r.user), refused: all.filter(r => r.code).map(r => r.user).sort() });
    }
    await settled(); const { g, steps } = read(from), by = (s: { m: { [k: string]: any } }) => steps.find(a => a.kind === 'ask' && a.m['trace'] === s.m['trace'])!.m['by'] as string;
    const told = rounds.map(({ id }) => { const e = steps.findIndex(s => s.kind === 'event' && s.title === 'TextWritten' && s.m['stream'] === id); return { id, saved: [by(steps.find(s => s.m.n === steps[e]!.of)!)], refused: steps.slice(e).filter(s => s.kind === 'refused' && String(s.m['path']).includes(id)).map(by).sort() }; });
    assert.deepEqual(told, rounds); const verdict = compare(g, steps, standIns); assert.deepEqual([verdict.differs, verdict.left], [[], []]);
    const recorded = modelTest(g, steps, Object.fromEntries(people.map(p => [p, ['mechanic']]))), again = await loadTexts([...files, { path: 'recorded.tarol', text: `context Rentals\n\n${recorded}` }]); assert.deepEqual(again.diagnostics.filter(d => d.severity === 'error').map(d => d.message), []);
    const [t] = testsOf(again.model, ['Recorded']); assert.deepEqual(new World(again.model, standIns).test(t!.context, t!.test), { ok: true });
});
test('a recorded test leaves out what follows from a step it can’t say, and passes', async () => {
    const from = stage.log.at(-1)!.n, id = await guide(), none = { v: 1, parts: [] } as RawText, a = typed('A.'), b = typed('B.'), write = async (text: RawText, was: RawText, g = id) => (await ask('POST', `/repair-guides/${g}/write-repair-guide`, { text, startedFrom: new Formatted(was).mark })).status;
    // the third write goes on from an empty text again, which the test could say; but there its guide still has the first one
    assert.deepEqual([await write(a, none), await write(none, a), await write(b, none), await write(b, none, await guide())], [204, 204, 204, 204]); await settled();
    const { g, steps } = read(from), recorded = modelTest(g, steps, { mo: ['mechanic'] }); assert.equal(recorded.match(/^ {2}given WriteRepairGuide/gm)?.length, 2); assert.equal(recorded.match(/^ {2}\/\/ Here mo ran WriteRepairGuide/gm)?.length, 2, recorded);
    const again = await loadTexts([...files, { path: 'recorded.tarol', text: `context Rentals\n\n${recorded}` }]), [t] = testsOf(again.model, ['Recorded']); assert.deepEqual(new World(again.model, standIns).test(t!.context, t!.test), { ok: true }); const played = await new Play(stage, url, again.model, t!.context, t!.test).all(); assert.equal(played.outcome, 'passed', played.why);
});
test('a command with a text takes a long request, and no other does', async () => {
    const id = await guide(), long = (bytes: number) => ({ v: 1, parts: [{ id: 'aaaaaa', kind: 'paragraph', runs: [{ text: 'x'.repeat(bytes) }] }] });
    const r = await ask('POST', `/repair-guides/${id}/write-repair-guide`, { text: long(190_000), startedFrom: emptyText.mark }); assert.deepEqual([r.status, r.code], [400, 'Text.TooLong'], 'it was read whole, and its rules were asked');
    assert.equal((await ask('POST', `/repair-guides/${id}/write-repair-guide`, { text: long(800_000), startedFrom: emptyText.mark })).status, 413); assert.equal((await ask('POST', '/repair-guides', { title: 'x'.repeat(70_000) })).status, 413);
    assert.equal((await ask('POST', `/repair-guides/${id}/write-repair-guide`, { text: long(10), startedFrom: emptyText.mark }, ada)).status, 403);
});
test('an event with a text goes to its reactions as if, with another text', async () => {
    const id = await guide(); assert.ok((await ask('POST', `/repair-guides/${id}/write-repair-guide`, { text: typed('Take it off.', undefined, () => 'line01'), startedFrom: emptyText.mark })).status < 300); await settled();
    const e = stage.log.findLast(m => m.t === 'event' && m['stream'] === id)!; assert.deepEqual(await stage.ask({ what: 'as-if', event: e['id'], data: { text: typed('Put it on.', undefined, () => 'line02') } }), { ok: true }); await settled();
    const f = stage.log.findLast(m => m.t === 'fire')!; assert.equal(plainOf(f['data'].text), 'Put it on.'); assert.equal((await stage.ask({ what: 'as-if', event: e['id'], data: { text: 'words' } })).ok, false);
});
