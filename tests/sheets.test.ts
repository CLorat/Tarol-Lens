// Formatted texts as the example has none (tests/sheets.tarol), without a host: an optional one, one of an entity, one whose rules are in code, a
// copy by a reaction. And what the lens makes of changes that ran at the same moment, whatever order the host tells them in.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadTexts } from '../../Tarol-Language/packages/language/src/index.ts';
import type { TextRulesIR } from '../../Tarol-Language/packages/language/src/ir.ts';
import { World, type Value } from '../app/src/interp.ts';
import { compare, modelTest } from '../app/src/live.ts';
import { checkText, emptyText, Formatted, marks, typed, type Part, type RawText } from '../app/src/texts.ts';
import { words } from '../app/src/words.ts';
import { show, testsOf } from '../server/player.ts';
import { graphOf, Told, type Said } from './told.ts';

const text = readFileSync(`${process.cwd()}/tests/sheets.tarol`, 'utf8'), load = async (more = '') => { const r = await loadTexts([{ path: 'sheets.tarol', text: text + more }]); assert.deepEqual(r.diagnostics.filter(d => d.severity === 'error').map(d => d.message), []); return r.model; };
const model = await load(), g = graphOf(model, 'Sheets'), sheets = model.contexts[0]!, command = (n: string) => sheets.commands.find(c => c.name === n)!;
const part = (id: string, s: string, x: Partial<Part> = {}): Part => ({ id, kind: 'paragraph', runs: [{ text: s }], ...x }), of = (...parts: Part[]) => new Formatted({ v: 1, parts });

test('the sheets’ tests play in the browser: an absent text, an entity’s, one by another name, a read that names nothing', () => {
    for (const t of testsOf(model)) assert.deepEqual(new World(model, {}).test(t.context, t.test), { ok: true }, t.test.name);
});
test('the mark of a text is found through a derived value', () => { assert.deepEqual([...marks(command('WriteSheet'), sheets.aggregates[0]!)], [['startedFrom', 'front']]); assert.deepEqual([...marks(command('TurnSheet'), sheets.aggregates[0]!)], []); });
test('a text has limits that no rule of the model says', () => {
    const open: TextRulesIR = {}, lines = (n: number) => of(...Array.from({ length: n }, (_, i) => part(`line${String(i).padStart(4, '0')}`, 'x'))), sized = (n: number) => of(part('aaaaaa', 'x'.repeat(n + 1 - of(part('aaaaaa', 'x')).json.length)));
    assert.equal(sized(200_000).json.length, 200_000); assert.deepEqual(checkText(open, sized(200_000)), {}); assert.deepEqual(checkText(open, sized(200_001)), { refused: 'Text.TooLarge' }); assert.deepEqual(checkText(open, sized(200_001), sized(200_002)), {}, 'one that was larger may shrink');
    assert.deepEqual(checkText(open, lines(1500)), {}); assert.deepEqual(checkText(open, lines(1501)), { refused: 'Text.TooManyParts' }); assert.deepEqual(checkText(open, lines(1501), lines(1502)), {});
    for (const id of ['', 'short', 'UPPER1', 'with-a-dash', 'thirteen00000']) assert.deepEqual(checkText(open, of(part(id, 'x'))), { refused: 'Text.PartId' }, id); for (const id of ['sixsix', 'twelve000000']) assert.deepEqual(checkText(open, of(part(id, 'x'))), {}, id);
});
test('what was there may stay, where it stood', () => {
    const a = part('aaaaaa', 'One'), b = part('bbbbbb', 'Two', { kind: 'bullet', level: 1 }), c = part('cccccc', 'Three', { kind: 'bullet', level: 2 }), stored = of(a, b, c), rules: TextRulesIR = { lists: true };
    assert.deepEqual(checkText(rules, of(part('dddddd', 'New'), a, b, c), stored), {}); assert.match(checkText(rules, of(a, c), stored).unknown!, /this bullet is checked by the product/, 'its level may be wrong there'); assert.match(checkText(rules, of(b, a, c), stored).unknown!, /this bullet/);
    // a character that nobody sees, from before it was refused
    const old = part('eeeeee', 'a\u200db'); assert.deepEqual(checkText(rules, of(old, part('dddddd', 'New')), of(old)), {}); assert.deepEqual(checkText(rules, of({ ...old, id: 'ffffff' }), of(old)), { refused: 'Text.Character' });
});
test('an event as if goes to its reactions with a text, not with its JSON', () => {
    const w = new World(model, {}), s = w.exec('Sheets', 'StartSheet', { title: 'A' }).target!, run = w.exec('Sheets', 'WriteSheet', { front: 'Front.', startedFrom: emptyText.mark }, { target: s }); w.asIf(run.facts[0]!, { front: typed('As if.') as unknown as Value }); w.next('CopySheet'); w.next('CopySheet');
    assert.deepEqual(w.of('Sheets', 'Copy').map(i => [String(i.fields['text']), i.fields['textMark'] === (i.fields['text'] as Formatted).mark]), [['Front.', true], ['As if.', true]]);
});
test('words say who decides what a text may hold, and only a command somebody sends has a request', () => {
    const all = (id: string) => words(g, id, 'en').join(' '), sheet = all('agg:Sheets.Sheet'); assert.match(sheet, /What free may hold is decided in C#\./); assert.match(sheet, /Back is a formatted text: paragraphs and nothing else, at most 20 characters\./); assert.doesNotMatch(sheet, /Free is a formatted text/);
    assert.match(all('cmd:Sheets.WriteSheet'), /Takes a request as long as the longest text/); assert.match(all('cmd:Sheets.CopySheet'), /by itself right after \[\[evt:Sheets\.Sheet\.Written/); assert.doesNotMatch(all('cmd:Sheets.CopySheet'), /request/);
});
test('a test that fails says a text in its words', () => { assert.equal(show(typed('One.\nTwo.')), '“One.\nTwo.”'); });

// ---- what the host tells ----
class Host extends Told {
    constructor() { super(model); }
    copies() { const run = this.w.next('CopySheet')!; return this.all('CopySheet', {}, undefined, { run }); }
}
const line = (id: string, s: string) => ({ v: 1, parts: [part(id, s)] }) as RawText, mark = (t: RawText) => new Formatted(t).mark;

test('a recorded test stops following what it can’t do, and goes on with the rest', async () => {
    const h = new Host(), sheet = h.all('StartSheet', { title: 'A' }).target!, one = line('aaaaaa', 'One.'), two = line('bbbbbb', 'Two.'), none = { v: 1, parts: [] } as RawText, write = (t: RawText, from: RawText, on = sheet) => h.all('WriteSheet', { front: t, back: null, startedFrom: mark(from) }, on);
    write(one, none); h.copies(); assert.equal(write(two, none).error?.name, 'FrontTaken'); write(none, one); h.copies(); write(two, none); h.copies(); assert.equal(write(one, one).error?.name, 'FrontTaken');
    // the mark of a text that was there is fine where it is refused: any other than the stored one is
    const other = h.all('StartSheet', { title: 'B' }).target!; assert.equal(write(two, one, other).error?.name, 'FrontTaken'); write(two, none, other); h.copies(); const steps = h.read(), recorded = modelTest(g, steps);
    assert.deepEqual(compare(g, steps, {}).differs, []); const lines = recorded.split('\n').map(l => l.trim().replace(/ at \S+/, ''));
    assert.deepEqual(lines.slice(2, -2), [
        'given StartSheet { title <- "A" } by cleo -> sheet', 'then emits Started { title <- "A" }', `given WriteSheet { front <- "One."  startedFrom <- "${emptyText.mark}" } on sheet by cleo`, 'then emits Written', 'then reactions', 'then emits Made { sheet <- sheet }',
        `when WriteSheet { front <- "Two."  startedFrom <- "${emptyText.mark}" } on sheet by cleo`, 'then error FrontTaken',
        "// Here cleo ran WriteSheet on sheet: it goes on from a text that was there, and the language can't name the mark of one yet. What follows from it is left out too.",
        "// Here CopySheet ran by itself and recorded Made: it follows from what is only a comment above, so this test can't do it.",
        "// Here cleo ran WriteSheet on sheet: it follows from what is only a comment above, so this test can't do it.",
        "// Here CopySheet ran by itself and recorded Made: it follows from what is only a comment above, so this test can't do it.",
        "// Here cleo ran WriteSheet on sheet, refused with Sheet.FrontTaken: it follows from what is only a comment above, so this test can't do it.",
        'given StartSheet { title <- "B" } by cleo -> sheet2', 'then emits Started { title <- "B" }', `when WriteSheet { front <- "Two."  startedFrom <- "${mark(one)}" } on sheet2 by cleo`, 'then error FrontTaken', `given WriteSheet { front <- "Two."  startedFrom <- "${emptyText.mark}" } on sheet2 by cleo`, 'then emits Written', 'then reactions', 'then emits Made { sheet <- sheet2 }',
    ]);
    const again = await load(`\n${recorded}`), [t] = testsOf(again, ['Recorded']); assert.deepEqual(new World(again, {}).test(t!.context, t!.test), { ok: true });
});
test('a text that was fired as if is in the recorded test as its words', () => {
    const h = new Host(), sheet = h.all('StartSheet', { title: 'A' }).target!; h.all('WriteSheet', { front: line('aaaaaa', 'One.'), back: null, startedFrom: emptyText.mark }, sheet); const e = h.told.findLast(m => m.t === 'event')!;
    h.told.push({ ...e, t: 'fire', at: 9_000_000, how: 'as-if', id: '00000000-0000-4000-8000-00000000ffff', origin: e['id'], data: { front: line('bbbbbb', 'Two.'), back: null } }); assert.match(modelTest(g, h.read()), /\/\/ Here Written was fired as if it had happened \(\{"front":"Two\.","back":null\}\)/);
});
test('an event that comes after its change has ended still is that one’s', () => {
    const h = new Host(), sheet = h.all('StartSheet', { title: 'A' }).target!, mo = h.does('WriteSheet', { front: line('aaaaaa', 'One.'), back: null, startedFrom: emptyText.mark }, sheet, { by: 'mo' }), lea = h.does('StartSheet', { title: 'B' }, undefined, { by: 'lea' });
    const steps = h.read([...h.told, ...mo.request, ...mo.span, ...mo.response, ...lea.request, ...mo.events, ...lea.events, ...lea.span, ...lea.response]), own = (by: string) => { const c = steps.find(s => s.kind === 'command' && s.m['trace'] === (by === 'mo' ? mo : lea).span[0]!['trace'])!; return [c.sub, ...steps.filter(s => s.of === c.m.n).map(s => s.title)]; };
    assert.deepEqual([own('mo'), own('lea')], [['by mo', 'Written'], ['by lea', 'Started']]); assert.deepEqual(compare(g, steps, {}), { same: 3, of: 3, differs: [], left: [], told: [] });
});
test('changes at the same moment stand in the order they saw each other, however they began, ended and were told', () => {
    const inOrder = (told: (d: Record<'mo' | 'lea', ReturnType<Host['does']>>) => Said[], times: { mo: object; lea: object }, second: RawText = { v: 1, parts: [] }) => {
        const h = new Host(), sheet = h.all('StartSheet', { title: 'A' }).target!, one = line('aaaaaa', 'One.'), mo = h.does('WriteSheet', { front: one, back: null, startedFrom: emptyText.mark }, sheet, { by: 'mo', ...times.mo }), lea = h.does('WriteSheet', { front: line('bbbbbb', 'Two.'), back: null, startedFrom: mark(second) }, sheet, { by: 'lea', ...times.lea });
        const steps = h.read([...h.told, ...mo.request, ...lea.request, ...told({ mo, lea })]), verdict = compare(g, steps, {}); assert.deepEqual([verdict.differs, verdict.left], [[], []]);
        return steps.slice(steps.findIndex(s => s.kind === 'event') + 1).filter(s => s.kind !== 'ask').map(s => `${s.kind === 'command' ? s.m['trace'] === mo.span[0]!['trace'] ? 'mo' : 'lea' : s.kind}`);
    };
    const first = ({ mo, lea }: Record<'mo' | 'lea', ReturnType<Host['does']>>) => [...mo.events, ...mo.span, ...mo.response, ...lea.events, ...lea.span, ...lea.response], last = ({ mo, lea }: Parameters<typeof first>[0]) => [...lea.response, ...lea.span, ...lea.events, ...mo.events, ...mo.span, ...mo.response];
    // lea began first, lost, decided again on what mo left and was refused; her change may even end, and be told, before his
    for (const told of [first, last]) for (const ms of [5, 50]) assert.deepEqual(inOrder(told, { mo: { start: 2_000_003, ms: 20 }, lea: { start: 2_000_000, ms } }), ['mo', 'event', 'lea', 'refused'], `${told.name} ${ms}`);
    // both were saved: lea went on from his
    for (const told of [first, last]) assert.deepEqual(inOrder(told, { mo: { start: 2_000_010, ms: 20 }, lea: { start: 2_000_000, ms: 15 } }, line('aaaaaa', 'One.')), ['mo', 'event', 'lea', 'event'], told.name);
    // lea was refused before mo's was saved, for her own text: what he saved she never saw
    const h = new Host(), sheet = h.all('StartSheet', { title: 'A' }).target!, lea = h.does('WriteSheet', { front: line('bbbbbb', 'Much too long for a front'), back: null, startedFrom: emptyText.mark }, sheet, { by: 'lea', start: 2_000_010, ms: 5 }), mo = h.does('WriteSheet', { front: line('aaaaaa', 'One.'), back: null, startedFrom: emptyText.mark }, sheet, { by: 'mo', start: 2_000_000, ms: 50 });
    lea.response[0]!['code'] = 'Text.TooLong'; for (const told of [[...lea.span, ...lea.response, ...mo.events, ...mo.span], [...mo.events, ...mo.span, ...lea.span, ...lea.response]]) { const v = compare(g, h.read([...h.told, ...mo.request, ...lea.request, ...told]), {}); assert.deepEqual([v.differs, v.left], [[], []]); }
});
