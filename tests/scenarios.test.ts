// A recorded test goes into the product's model: what is refused, what is written, and what is never written over. On a copy of the example's model.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { loadFolder, type ModelIR } from '../../Tarol-Language/packages/language/src/index.ts';
import { built, Scenarios } from '../server/scenarios.ts';

let at = '', model = '', s: Scenarios;
before(() => { at = mkdtempSync(join(tmpdir(), 'lens-scenarios-')); model = join(at, 'model'); cpSync('../Tarol-Language/examples/rentals/model', model, { recursive: true }); s = new Scenarios(model); });
after(() => { rmSync(at, { recursive: true, force: true }); });
const text = (name: string, due = 6) => `/// Recorded from the running product.\ntest ${name} {\n  given StartRental { bike <- "B-9" } by rita at 2026-11-02T10:00 -> ride\n  when ReturnBike on ride by rita at 2026-11-02T12:00\n  then emits Returned { amountDue <- ${due} }\n}\n`;
const read = async () => { const { model: m, diagnostics } = await loadFolder(model); assert.deepEqual(diagnostics.filter(d => d.severity === 'error'), []); return m as ModelIR; };

test('a test is written beside the others, is part of the model, and may be corrected by who wrote it', async () => {
    const was = built(await read()), saved = await s.save('Rentals', text('ReturnedByHand')); assert.deepEqual(saved, { ok: true, wrong: [], test: 'ReturnedByHand', file: 'model/scenarios/returned-by-hand.tarol' });
    assert.equal(readFileSync(join(at, saved.file!), 'utf8'), `context Rentals\n\n${text('ReturnedByHand')}`);
    const now = await read(); assert.ok(now.contexts.some(c => c.tests.some(t => t.name === 'ReturnedByHand'))); assert.equal(built(now), was, 'the product itself is the same');
    // the same text again changes nothing; another one replaces only what the page saved before
    assert.equal((await s.save('Rentals', text('ReturnedByHand'))).ok, true);
    assert.equal((await s.save('Rentals', text('ReturnedByHand', 9), text('ReturnedByHand'))).ok, true); assert.match(readFileSync(join(at, saved.file!), 'utf8'), /amountDue <- 9/);
    const no = await s.save('Rentals', text('ReturnedByHand', 7), text('ReturnedByHand')); assert.equal(no.ok, false); assert.match(no.why!, /returned-by-hand\.tarol is there already and says something else/); assert.match(readFileSync(join(at, saved.file!), 'utf8'), /amountDue <- 9/, 'and it still says it');
});
test('a file that appears while the text is still being checked stays as it is', async () => {
    const file = join(model, 'scenarios/just-now.tarol'), saving = s.save('Rentals', text('JustNow')); writeFileSync(file, 'context Rentals\n\n// somebody else\n');
    const r = await saving; assert.equal(r.ok, false); assert.match(r.why!, /just-now\.tarol is there already/); assert.equal(readFileSync(file, 'utf8'), 'context Rentals\n\n// somebody else\n'); rmSync(file);
});
test('what is wrong is said with its line, and nothing is written', async () => {
    for (const [t, line, says] of [[text('Wrong').replace('amountDue', 'amountDew'), 1, /amountDew/], [text('Wrong').replace('ReturnBike', 'ReturnBikes'), 4, /ReturnBikes/], [`\n\n${text('Wrong').replace('ReturnBike', 'ReturnBikes')}`, 6, /ReturnBikes/], [text('Wrong').replace('{\n', ''), undefined, /./]] as const) {
        const r = await s.save('Rentals', t); assert.equal(r.ok, false); assert.ok(r.wrong.some(w => says.test(w.message) && (line === undefined || w.line === line)), JSON.stringify(r));
    }
    for (const [context, t, says] of [['Rentals', '// nothing', /no test in this text/], ['Rentals', text('One') + text('Two'), /one test at a time/], ['Rentals', text('lower'), /capital letter/], ['Rentals', text('ReturnPricesTheRide'), /a test ReturnPricesTheRide already/], ['Rentals', text('../../Up'), /capital letter|no test/], ['Nowhere', text('Wrong'), /no context Nowhere/], ['Rentals', `${text('Wrong')}\nenum Colour: Red en "Red" de "Rot"\n`, /Only a test and the people/]] as const) {
        const r = await s.save(context, t); assert.equal(r.ok, false, t); assert.match(r.why ?? '', says, JSON.stringify(r));
    }
    assert.ok(!existsSync(join(model, 'scenarios/wrong.tarol'))); assert.ok(!existsSync(join(model, 'scenarios/one.tarol')));
    assert.deepEqual(await s.check('Rentals', text('Fine')), { ok: true, wrong: [], test: 'Fine', file: 'model/scenarios/fine.tarol' }); assert.ok(!existsSync(join(model, 'scenarios/fine.tarol')), 'a check writes nothing');
});
test('a model that is broken elsewhere is said, not blamed on the test', async () => {
    writeFileSync(join(model, 'broken.tarol'), 'context Rentals\n\ncommand Nothing on Nobody {}\n'); const r = await s.save('Rentals', text('Fine')); rmSync(join(model, 'broken.tarol'));
    assert.equal(r.ok, false); assert.match(r.why!, /an error of its own: broken\.tarol:3/);
});
