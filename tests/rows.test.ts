// Rows that name something of their own (tests/trailers.tarol), without a host: a row's id after another is gone, a place on the plan of what a row
// names, an event that sets one row, what a command needs, and what a recorded test leaves out.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadTexts } from '../../Tarol-Language/packages/language/src/index.ts';
import { World, type Value } from '../app/src/interp.ts';
import { compare, modelTest, placesSeen } from '../app/src/live.ts';
import { Place, type RawPlace } from '../app/src/plans.ts';
import { words } from '../app/src/words.ts';
import { testsOf } from '../server/player.ts';
import { Told } from './told.ts';

const text = readFileSync(`${process.cwd()}/tests/trailers.tarol`, 'utf8'), load = async (more = '', change = (t: string) => t) => { const r = await loadTexts([{ path: 'trailers.tarol', text: change(text) + more }]); assert.deepEqual(r.diagnostics.filter(d => d.severity === 'error').map(d => d.message), []); return r.model; };
const model = await load(), id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`, plan = (n: number, name: string) => ({ sheets: [{ id: id(n), name, picture: { id: id(100 + n) } }] });
/** A trailer, and two bays with a plan each. */
function yard(m = model) {
    const h = new Told(m); h.w.pictures.set(id(101), { width: 400, height: 300 }).set(id(102), { width: 400, height: 300 });
    const made = (c: string, body: object) => h.all(c, body as Record<string, unknown>).target!, east = made('OpenBay', { name: 'East' }), west = made('OpenBay', { name: 'West' }), trailer = made('BuyTrailer', { code: 'T-1', home: east }); h.all('DrawBay', { plan: plan(1, 'East side') }, east); h.all('DrawBay', { plan: plan(2, 'West side') }, west);
    const lamps = () => h.w.instances.get(trailer)!.fields['lamps'] as Record<string, Value>[], row = (name: string) => String(lamps().find(l => l['name'] === name)!['id']), at = (of: string, sheet: number, x = 1): RawPlace => ({ of, sheet: id(sheet), x, y: 2 });
    return { h, east, west, trailer, lamps, row, at, on: () => lamps().map(l => [l['name'], l['spot'] instanceof Place ? l['spot'].raw.x : null]), does: (c: string, body: object) => { const r = h.all(c, body as Record<string, unknown>, trailer); return r.error?.code ?? (r.skipped ? 'nothing' : r.facts.map(f => f.event).join()); } };
}

test('a row that is gone doesn’t leave its id to the next one', () => {
    const y = yard(), { does, row } = y; does('FitLamp', { name: 'A', bay: y.east }); does('FitLamp', { name: 'B', bay: y.east }); const gone = row('A'); assert.equal(does('RemoveLamp', { lamp: gone }), 'Removed'); const before = y.h.w.snapshot();
    assert.equal(does('FitLamp', { name: 'C', bay: y.east }), 'Fitted'); assert.equal(new Set([gone, row('B'), row('C')]).size, 3); assert.equal(does('MoveLamp', { lamp: row('C'), spot: y.at(y.east, 1, 5) }), 'Moved'); assert.deepEqual(y.on(), [['B', null], ['C', 5]]);
    assert.equal(does('RemoveLamp', { lamp: gone }), 'Lamp.NotFound'); assert.equal(does('RemoveLamp', { lamp: row('C') }), 'Removed'); assert.deepEqual(y.on(), [['B', null]]);
    // going back to an earlier step goes back to its numbers, too; a refused one uses none up
    const third = gone.replace(/1$/, '3'); y.h.w.restore(before); does('FitLamp', { name: 'D', bay: 'nowhere' }); does('FitLamp', { name: 'E', bay: y.east }); assert.equal(row('E'), third);
});
test('a row’s place is on the plan of what the row names, and its event changes that row alone', () => {
    const y = yard(), { does, row, at } = y; does('FitLamp', { name: 'A', bay: y.east }); does('FitLamp', { name: 'B', bay: y.west });
    assert.equal(does('MoveLamp', { lamp: row('B'), spot: at(y.east, 1) }), 'Place.NotHere', 'the other lamp’s bay'); assert.equal(does('MoveLamp', { lamp: row('B'), spot: at(y.west, 2, 7) }), 'Moved'); assert.deepEqual(y.on(), [['A', null], ['B', 7]]);
    assert.equal(does('MoveLamp', { lamp: row('A'), spot: at(y.east, 1, 3) }), 'Moved'); assert.deepEqual(y.on(), [['A', 3], ['B', 7]]); assert.equal(does('TakeLampOff', { lamp: row('A') }), 'Moved'); assert.deepEqual(y.on(), [['A', null], ['B', 7]]);
    const steps = y.h.read(); assert.deepEqual(compare(y.h.g, steps, {}).differs, []);
});
test('what a command needs and doesn’t get is refused, and changes nothing', () => {
    const y = yard(), { does, row, at } = y; does('FitLamp', { name: 'A', bay: y.east }); does('MoveLamp', { lamp: row('A'), spot: at(y.east, 1, 3) });
    for (const spot of [{ spot: null }, {}]) assert.equal(does('MoveLamp', { lamp: row('A'), ...spot }), 'Required'); assert.deepEqual(y.on(), [['A', 3]], 'an empty place takes nothing off'); assert.equal(y.h.w.exec('Yard', 'DrawBay', { plan: null }, { target: y.east }).error?.code, 'Required'); assert.equal(y.h.w.exec('Yard', 'OpenBay', {}).error?.code, 'Required');
    // who may not is told that first, and what may be left out is left out
    assert.equal(y.h.w.exec('Yard', 'OpenBay', {}, { claims: ['nobody'] }).error?.code, 'Auth.Forbidden'); assert.equal(does('FitLamp', { name: 'B', bay: y.east }), 'Fitted'); const no = y.h.w.exec('Yard', 'MoveLamp', { lamp: row('A') }, { target: y.trailer }); assert.deepEqual(no.checks.map(c => [c.kind, c.name, c.ok]), [['required', 'spot', false]]);
});
test('the product’s refusal of something missing is the model’s, and what comes after it is compared as it was', async () => {
    const y = yard(), { does, row, at } = y; does('FitLamp', { name: 'A', bay: y.east }); does('MoveLamp', { lamp: row('A'), spot: at(y.east, 1, 3) }); does('MoveLamp', { lamp: row('A'), spot: null }); Object.assign(y.h.told.at(-1)!, { code: 'Required', status: 400, detail: { errors: { spot: ['Required'] } } }); does('TakeLampOff', { lamp: row('A') });
    const long = y.h.does('OpenBay', { name: 'x' }); long.request[0]!['body'] = { name: 'A name that is much too long' }; y.h.told.push(...long.request, { ...long.response[0]!, status: 400, code: 'Length', detail: { errors: { name: ['Length'] } } }); y.h.all('OpenBay', { name: 'South' });
    const steps = y.h.read(), v = compare(y.h.g, steps, {}); assert.deepEqual([v.differs, v.left, v.same], [[], [], v.of]);
    const recorded = modelTest(y.h.g, steps); assert.match(recorded, /\/\/ Here cleo ran MoveLamp on trailer, refused with Required: what it was given is refused before anything is asked \(Required in spot\)/); assert.match(recorded, /\/\/ Here cleo ran OpenBay, refused with Length: what it was given is refused before anything is asked \(Length in name\)/); assert.match(recorded, /given OpenBay \{ name <- "South" \}/);
    const again = await load(`\n${recorded}`), [t] = testsOf(again, ['Recorded']); assert.deepEqual(new World(again, {}).test(t!.context, t!.test), { ok: true });
    // a request whose body the lens couldn't read isn't told that something is missing
    const z = yard(); z.does('CheckTrailer', {}); z.does('FitLamp', { name: 'A', bay: z.east }); z.does('MoveLamp', { lamp: z.row('A'), spot: z.at(z.west, 2) }); const q = z.h.told.findLast(m => m.t === 'request')!; q['body'] = null; assert.ok(!compare(z.h.g, z.h.read(), {}).differs.join().includes('Required'));
});
test('what the product refused never happened, also where the model allows it', () => {
    const y = yard(), { does, row, at } = y; does('FitLamp', { name: 'A', bay: y.east }); does('MoveLamp', { lamp: row('A'), spot: at(y.east, 1, 3) }); const was = y.h.w.snapshot(), no = y.h.does('TakeLampOff', { lamp: row('A') }, y.trailer); y.h.w.restore(was);
    y.h.told.push(...no.request, { ...no.span[0]!, tags: { 'tarol.change': 'TakeLampOff', 'tarol.outcome': 'conflict' } }, { ...no.response[0]!, status: 409, code: 'Trailer.Locked' }); does('TakeLampOff', { lamp: row('A') });
    assert.deepEqual(compare(y.h.g, y.h.read(), {}).differs, ['TakeLampOff: the product refuses (Trailer.Locked), the model allows it'], 'what comes after it is no second difference');
});
test('a recorded test leaves out what asks about a place it can’t give, also when only a guard does', async () => {
    const y = yard(); y.does('SeeScratch', { what: 'Left', spot: y.at(y.trailer, 1) }); assert.equal(y.does('CheckTrailer', {}), 'Checked'); y.h.all('OpenBay', { name: 'South' });
    const recorded = modelTest(y.h.g, y.h.read()); assert.match(recorded, /\/\/ It had a spot \(on “East side”, [^)]+\): a test can't give one yet, so here it has none\.\n {2}given SeeScratch \{ what <- "Left" \} on trailer/); assert.match(recorded, /\/\/ Here cleo ran CheckTrailer on trailer: it follows from what is only a comment above/); assert.match(recorded, /given OpenBay \{ name <- "South" \}/);
    const again = await load(`\n${recorded}`), [t] = testsOf(again, ['Recorded']); assert.deepEqual(new World(again, {}).test(t!.context, t!.test), { ok: true });
    // where nothing asks, it goes on
    const loose = yard(await load('', t => t.replace(/ {2}guard found.*\n/, '').replace(/ {2}error NotPlaced.*\n/, ''))); loose.does('SeeScratch', { what: 'Left', spot: loose.at(loose.trailer, 1) }); loose.does('CheckTrailer', {}); assert.match(modelTest(loose.h.g, loose.h.read()), /given CheckTrailer on trailer/);
});
test('the inspector says that a place may be left out where it may', () => {
    const all = (c: string) => words(yard().h.g, `cmd:Yard.${c}`, 'en').join(' '); assert.match(all('SeeScratch'), /Spot may be left out\. When it is given, refused unless spot is on a sheet of the plan of its home, as a place on this one\./); assert.match(all('MoveLamp'), /Refused unless spot is on a sheet of the plan of its bay\./); assert.doesNotMatch(all('MoveLamp'), /left out/);
});
test('as if offers a row’s place the plans of what its rows name', () => {
    const y = yard(); y.does('FitLamp', { name: 'A', bay: y.east }); y.does('MoveLamp', { lamp: y.row('A'), spot: y.at(y.east, 1) }); const steps = y.h.read(), e = steps.findLast(s => s.kind === 'event')!; assert.deepEqual(placesSeen(y.h.g, steps, e.m)['at']!.offers.map(o => [o.of, o.sheets[0]!.name]), [[y.h.guid(y.east), 'East side'], [y.h.guid(y.west), 'West side']]);
    // on another's sheets, the place is still this one's
    y.does('SeeScratch', { what: 'Left', spot: null }); const all = y.h.read(); assert.deepEqual(placesSeen(y.h.g, all, all.findLast(s => s.kind === 'event')!.m)['spot']!.offers.map(o => [o.of, o.sheets[0]!.name]), [[y.h.guid(y.trailer), 'East side'], [y.h.guid(y.trailer), 'West side']]);
});
