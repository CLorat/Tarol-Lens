// Plans and places: as words, as the product's JSON, in the model's own play, and on the running example with its pictures. On PostgreSQL
// when ConnectionStrings__Rentals names an empty database (eng/test-postgres.sh).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, before, test } from 'node:test';
import { deflateSync, crc32 } from 'node:zlib';
import { loadFolder, loadTexts } from '../../Tarol-Language/packages/language/src/index.ts';
import type { ModelIR, PlaceThingIR } from '../../Tarol-Language/packages/language/src/ir.ts';
import { NeedsCode, World, type Value } from '../app/src/interp.ts';
import { browserTest, compare, modelTest, placesSeen, Reader, show } from '../app/src/live.ts';
import { Graph, type Project } from '../app/src/model.ts';
import { checkPlace, checkPlan, depthOf, isPlace, isPlan, namedSheets, Place, Plan, placeWords, planJson, placeJson, type RawPlace, type RawPlan, type RawSheet, type Size } from '../app/src/plans.ts';
import { flowPicture } from '../app/src/scenes.ts';
import { standIns } from '../app/src/standins.ts';
import { smells, words } from '../app/src/words.ts';
import { changesOf } from '../server/history.ts';
import { Play, testsOf } from '../server/player.ts';
import { attached, freePort, Running } from '../server/product.ts';
import { routesOf } from '../server/project.ts';
import { Stage } from '../server/stage.ts';

const root = process.cwd(), folder = `${root}/../Tarol-Language/examples/rentals/model`, files = (await loadFolder(folder)).files.map(path => ({ path, text: readFileSync(`${folder}/${path}`, 'utf8') }));
const load = async (more: { path: string; text: string }[], change = (t: string) => t) => { const r = await loadTexts([...files.map(f => ({ ...f, text: change(f.text) })), ...more]); assert.deepEqual(r.diagnostics.filter(d => d.severity === 'error').map(d => d.message), []); return r.model; };
const model = await load([]), own = { path: 'places.tarol', text: readFileSync(`${root}/tests/places.tarol`, 'utf8') }, names = ['ADentMayHaveNoPlace', 'APumpIsOnNoPlanAtFirst', 'ADentThatIsNotThereIsNoCommandsRow', 'ARentalWithADamageIsStillARental', 'APumpThatIsOnNoPlanIsTakenOffOnce'];
const graph = (m: ModelIR) => new Graph({ key: 'rentals', title: 'Rentals', model: m, files: [], at: {}, uses: [], steps: {}, coverage: { total: 0, pass: 0, code: 0, hits: {}, results: {} }, csharp: {} } as Project);
const field = (m: ModelIR, aggregate: string, name: string) => m.contexts.find(c => c.name === 'Rentals')!.aggregates.find(a => a.name === aggregate)!.fields.find(f => f.name === name)!;
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`, sheet = (n: number, name: string, picture: RawSheet['picture'] = { id: id(100 + n), width: 400, height: 300 }): RawSheet => ({ id: id(n), name, picture });

test('a plan and a place have one JSON each, and are read as words', () => {
    const plan: RawPlan = { sheets: [{ name: ' Ground floor ', picture: { height: 300, id: id(9).toUpperCase(), width: 400 }, id: id(1).toUpperCase() } as RawSheet] };
    assert.equal(planJson(plan), `{"sheets":[{"id":"${id(1)}","name":"Ground floor","picture":{"id":"${id(9)}","width":400,"height":300}}]}`); assert.equal(planJson({ sheets: [sheet(1, 'A', { id: id(2), width: 0 })] }), `{"sheets":[{"id":"${id(1)}","name":"A","picture":{"id":"${id(2)}"}}]}`, 'a picture nobody measured has no size');
    const place: RawPlace = { sheet: id(1), of: 'Station#1', y: 7500, x: 2500 }; assert.equal(placeJson(place), `{"of":"Station#1","sheet":"${id(1)}","x":2500,"y":7500}`);
    assert.equal(show(plan), '1 sheet: Ground floor'); assert.equal(show({ sheets: [] }), 'no sheets'); assert.equal(show({ sheets: [sheet(1, 'A'), sheet(2, 'B')] }), '2 sheets: A, B');
    assert.equal(depthOf({ id: '', width: 400, height: 300 }), 7500); assert.equal(depthOf({ id: '', width: 3, height: 1 }), 3334); assert.equal(depthOf({ id: '' }), 10_000);
    assert.equal(placeWords(place, plan.sheets[0]), 'on “Ground floor”, 25 % from the left, 100 % from the top'); assert.equal(show(place), 'on sheet …000001, at 2500 | 7500');
    assert.deepEqual([isPlan(place), isPlace(plan), isPlan({ sheets: [{}] }), isPlace({ of: 'x', sheet: 'y', x: 1 }), isPlan(null), isPlan({ $type: 'X', sheets: [] })], [false, false, false, false, false, false]);
});
test('a plan is checked as the product checks it, and what stands in a file is said', () => {
    const at = field(model, 'Station', 'plan'), known = new Map<string, Size>([[id(101), { width: 400, height: 300 }], [id(102), { width: 800, height: 600 }], [id(103), { width: 300, height: 300 }]]);
    const says = (sheets: RawSheet[], was?: RawSheet[], pictures = known) => { const { found: { at: on, ...found } } = checkPlan(at, new Plan({ sheets }), was && new Plan({ sheets: was }), pictures); return { ...found, ...(on ? { on: on.name } : {}) }; }, bare = (n: number, name: string, picture = 100 + n) => sheet(n, name, { id: id(picture) });
    assert.deepEqual(says([bare(1, 'A'), bare(2, 'B')]), {}); assert.deepEqual(says(Array.from({ length: 13 }, (_, i) => bare(i, `S${i}`))), { refused: 'Plan.TooManySheets' }); assert.deepEqual(says([bare(1, 'A'), bare(1, 'B')]), { refused: 'Plan.SheetTwice', on: 'B' });
    for (const [name, code] of [[' ', 'NameEmpty'], ['x'.repeat(81), 'NameTooLong'], ['a\u200bb', 'Character'], ['a\tb', 'Character']] as const) assert.deepEqual(says([bare(1, name)]), { refused: `Plan.${code}`, on: name.trim() }, code);
    // the name that stays was there first, wherever its sheet stands now; an old name may stay, whatever it is
    assert.deepEqual(says([bare(2, 'a'), sheet(1, 'A')], [sheet(1, 'A')]), { refused: 'Plan.NameTwice', on: 'a' }); assert.deepEqual(says([sheet(1, 'x'.repeat(81))], [sheet(1, 'x'.repeat(81))]), {});
    assert.deepEqual(says([bare(1, 'A', 102)], [sheet(1, 'A')]), {}, 'a picture of the same proportions'); assert.deepEqual(says([bare(1, 'A', 103)], [sheet(1, 'A')]), { refused: 'Plan.Proportions', on: 'A' });
    assert.match(says([bare(1, 'A', 999)]).unknown!, /whether the picture of “A” is there, and how large it is, only the product knows/); assert.match(says([{ ...sheet(1, 'A'), picture: { id: id(101), small: id(7) } }]).unknown!, /whether the small picture of “A”/);
    // what is wrong for certain is said before what only the product knows, whichever sheet comes first; a plan that was longer may get shorter
    assert.deepEqual(says([bare(1, 'A', 998), bare(2, 'a', 999)]), { refused: 'Plan.NameTwice', on: 'a' }); const many = (n: number) => Array.from({ length: n }, (_, i) => sheet(i, `S${i}`)); assert.deepEqual(says(many(13), many(14)), {}); assert.deepEqual(says(many(15), many(14)), { refused: 'Plan.TooManySheets' });
    // what the request says of a size counts for nothing
    assert.equal(checkPlan(at, new Plan({ sheets: [sheet(1, 'A', { id: id(101), width: 1, height: 1 })] }), undefined, known).plan.json, planJson({ sheets: [sheet(1, 'A')] })); assert.deepEqual(says([{ ...bare(1, 'A'), colour: 'red' } as RawSheet]), { refused: 'Plan.UnknownMember' });
});
test('a place is checked against what it may be on, and one that stays may stay', () => {
    const plan = new Plan({ sheets: [sheet(1, 'A')] }), at = (x: number, y: number, more: Partial<RawPlace> = {}) => new Place({ of: 'a', sheet: id(1), x, y, ...more }), says = (p: Place, was?: Place, plans = [{ of: 'a', plan }]) => checkPlace(p, was, plans).refused;
    assert.equal(says(at(10_000, 7500)), undefined); assert.equal(says(at(0, 7501)), 'Place.OffSheet'); assert.equal(says(at(-1, 0)), 'Place.OffSheet'); assert.equal(says(at(1, 1, { sheet: id(2) })), 'Place.SheetGone'); assert.equal(says(at(1, 1, { of: 'b' })), 'Place.NotHere');
    assert.equal(says(at(1, 1, { kind: 'Area' })), 'Place.NotHere'); assert.equal(says(at(1, 1), undefined, []), 'Place.NotHere'); assert.equal(says(at(1, 1), at(1, 1), []), undefined, 'a place outlives its sheet'); assert.equal(says({ ...at(1, 1), raw: { ...at(1, 1).raw, z: 1 } } as never), 'Place.UnknownMember');
});
test('lines somebody types are sheets, and what they leave alone stays the same sheet', () => {
    let n = 0; const made = () => `new${++n}`, was = { sheets: [sheet(1, 'A'), sheet(2, 'B')] }, of = (s: string) => namedSheets(s, was, made).plan.sheets.map(x => [x.name, x.id.slice(-1)]);
    assert.deepEqual(of('B\nA'), [['B', '2'], ['A', '1']]); assert.deepEqual(of('A\n Cellar '), [['A', '1'], ['Cellar', '2']], 'as many lines: the second has another name'); assert.deepEqual(of('B'), [['B', '2']]);
    const more = namedSheets('A\nB\nC', was, () => `new${++n}`); assert.equal(more.made.length, 1); assert.equal(more.plan.sheets[2]!.picture.id, more.made[0]); assert.equal(more.plan.sheets[2]!.picture.width, undefined);
});

/** The example's stations and bikes in the browser's own play, with a picture each whose size is known. */
function played(m = model) {
    const w = new World(m, standIns); w.pictures.set(id(101), { width: 400, height: 300 }).set(id(102), { width: 300, height: 300 }).set(id(103), { width: 400, height: 300 });
    const run = (command: string, input: object, target?: string) => w.exec('Rentals', command, input as Record<string, Value>, { user: 'sam', ...(target ? { target } : {}) }), made = (command: string, input: object) => { const r = run(command, input); assert.equal(r.error, undefined); return r.target!; };
    const station = made('OpenStation', { name: 'North' }), area = made('AddArea', { name: 'Yard', station }), pump = made('InstallPump', { name: 'Pump 1', area }), kind = made('ListBikeModel', { name: 'Long' }), bike = made('BuyCargoBike', { code: 'C-1', model: kind });
    return { w, run, station, area, pump, kind, bike, says: (command: string, input: object, target: string) => { const r = run(command, input, target); return r.error?.code ?? (r.skipped ? 'nothing' : r.facts.map(f => f.event).join()); } };
}
test('a plan is drawn and things are placed on it in the browser’s own play', () => {
    const { w, says, station, area, pump } = played(), on = (x: string) => x.split('#')[0]!, ground = { sheets: [{ id: id(1), name: 'Ground', picture: { id: id(101) } }] }, place = (of: string, x = 100, kind = on(of)) => ({ place: { of, kind, sheet: id(1), x, y: 200 } });
    assert.equal(says('PlacePump', place(area), pump), 'Place.NotHere', 'nothing has a plan yet'); assert.equal(says('DrawStation', { plan: ground }, station), 'Drawn'); assert.equal(says('DrawStation', { plan: ground }, station), 'nothing', 'the same plan, without the sizes the product adds');
    assert.equal(says('PlacePump', place(station), pump), 'Placed', 'on the plan of the station of its area'); assert.equal(says('PlacePump', place(station), pump), 'nothing'); assert.equal(says('PlacePump', place(station, 10_001), pump), 'Place.OffSheet'); assert.equal(says('PlacePump', place(station, 1, 'Area'), pump), 'Place.NotHere');
    const list = w.list('Pumps', w.ctx('Rentals')), rows = () => w.rows(list.ctx, list.list).map(r => [r['placeOf'], r['placeSheet'], String(r['place'])]); assert.deepEqual(rows(), [[station, id(1), 'on sheet …000001, at 100 | 200']]);
    assert.equal(says('DrawStation', { plan: { sheets: [{ id: id(1), name: 'Ground', picture: { id: id(102) } }] } }, station), 'Plan.Proportions'); assert.equal(says('DrawStation', { plan: { sheets: [{ id: id(2), name: 'Cellar', picture: { id: id(103) } }] } }, station), 'Drawn'); assert.equal(says('PlacePump', place(station, 101), pump), 'Place.SheetGone'); assert.equal(says('PlacePump', place(station), pump), 'nothing', 'it stays where it was');
    assert.equal(says('TakePumpOff', {}, pump), 'Placed'); assert.equal(says('TakePumpOff', {}, pump), 'nothing'); assert.deepEqual(rows(), [[null, null, 'null']]);
    assert.throws(() => says('DrawArea', { plan: { sheets: [{ id: id(5), name: 'Yard', picture: { id: id(999) } }] } }, area), (e: Error) => e instanceof NeedsCode && /^plan: whether the picture of “Yard” is there/.test(e.message));
    // what the product recorded is not asked again
    w.taken = true; assert.equal(says('DrawArea', { plan: { sheets: [{ id: id(5), name: 'Yard', picture: { id: id(999) } }] } }, area), 'Drawn'); w.taken = false;
    // the area it is on was there before the lens looked: whether its plan has the sheet nobody here can say
    w.instances.delete(area); assert.throws(() => says('PlacePump', place(area), pump), /place: its Area is not known here, so neither is its plan/);
});
test('a command on a row of an entity finds the row, and refuses one that is gone', () => {
    const { w, says, kind, bike } = played(), dents = () => (w.instances.get(bike)!.fields['dents'] as Record<string, Value>[]), at = (of: string, x = 1) => ({ of, sheet: id(1), x, y: 1 });
    assert.equal(says('DrawBikeModel', { drawings: { sheets: [{ id: id(1), name: 'Left', picture: { id: id(101) } }] } }, kind), 'Drawn'); assert.equal(says('NoteDent', { what: 'Scratch', place: at(kind) }, bike), 'Place.NotHere', 'the drawings are the model’s, the place is this bike’s'); assert.equal(says('NoteDent', { what: 'Scratch' }, bike), 'Found'); assert.equal(says('NoteDent', { what: 'Bump', place: at(bike) }, bike), 'Found');
    const [scratch, bump] = dents().map(d => String(d['id'])); assert.equal(says('PlaceDent', { dent: bump, place: at(bike) }, bike), 'nothing'); assert.equal(says('PlaceDent', { dent: scratch, place: at(bike, 2) }, bike), 'Placed'); assert.equal(w.facts.at(-1)!.item, scratch); assert.deepEqual(dents().map(d => (d['place'] as Place).raw.x), [2, 1]);
    assert.equal(says('TakeDentOff', { dent: bump }, bike), 'Placed'); assert.equal(says('TakeDentOff', { dent: bump }, bike), 'nothing'); assert.equal(says('MendDent', { dent: bump }, bike), 'Mended'); assert.equal(says('TakeDentOff', { dent: bump }, bike), 'Dent.NotFound'); assert.equal(dents().length, 1);
});
test('the model’s tests play with what they can say of plans, and another rule is noticed', async () => {
    const failed = (m: ModelIR) => testsOf(m, names).filter(t => !new World(m, standIns).test(t.context, t.test).ok).map(t => t.test.name); assert.deepEqual(failed(await load([own])), []);
    assert.deepEqual(failed(await load([own], t => t.replace('skip when place == null', ''))), ['APumpThatIsOnNoPlanIsTakenOffOnce']);
});
test('kinds, sheets on the way and rules in code are told apart', async () => {
    const text = `context Site
aggregate Hall { name: String  plan: PlanSheets? (max 1)  event Opened { name: String }  event Drawn { plan: PlanSheets } }
aggregate Room { name: String  hall: Hall  plan: PlanSheets?  event Added { name: String  hall: Hall }  event Drawn { plan: PlanSheets } }
aggregate Lamp { room: Room  hall: Hall  place: PlaceOnPlan? (on room, hall)  spot: PlaceOnPlan? (rules in code)  event Hung { room: Room  hall: Hall }  event Placed { there: PlaceOnPlan?  apply place <- event.there }  event Spotted { spot: PlaceOnPlan } }
command OpenHall creates Hall { name: String  emits Opened from input }
command DrawHall on Hall { plan: PlanSheets  emits Drawn from input }
command AddRoom creates Room { name: String  hall: Hall  reads Hall at input.hall  emits Added from input }
command DrawRoom on Room { plan: PlanSheets  emits Drawn from input }
command HangLamp creates Lamp { room: Room  hall: Hall  reads Room at input.room  emits Hung from input }
command PlaceLamp on Lamp { place: PlaceOnPlan  emits Placed { there <- input.place } }
command TakeLampOff on Lamp { emits Placed { there <- null } }
command SpotLamp on Lamp { spot: PlaceOnPlan  emits Spotted from input }
role Keeper { can execute OpenHall, DrawHall, AddRoom, DrawRoom, HangLamp, PlaceLamp, TakeLampOff, SpotLamp  can read Hall, Room, Lamp }
`;
    const r = await loadTexts([{ path: 'site.tarol', text }]); if (r.diagnostics.some(d => d.severity === 'error')) assert.fail(r.diagnostics.map(d => d.message).join('\n'));
    const m = r.model, w = new World(m), g = graph(m); w.pictures.set(id(101), { width: 400, height: 300 }); const run = (command: string, input: object, target?: string) => w.exec('Site', command, input as Record<string, Value>, target ? { target } : {});
    const plan = { sheets: [{ id: id(1), name: 'A', picture: { id: id(101) } }] }, hall = run('OpenHall', { name: 'H' }).target!, room = run('AddRoom', { name: 'R', hall }).target!, lamp = run('HangLamp', { room, hall }).target!; run('DrawHall', { plan }, hall); run('DrawRoom', { plan }, room);
    const place = (of: string, kind?: string) => run('PlaceLamp', { place: { of, sheet: id(1), x: 1, y: 1, ...(kind ? { kind } : {}) } }, lamp).error?.code; assert.equal(place(hall), 'Place.NotHere', 'on several kinds of things a place says which'); assert.equal(place(room, 'Room'), undefined); assert.equal(place(hall, 'Hall'), undefined); assert.equal(place(hall, 'Room'), 'Place.NotHere');
    assert.deepEqual(w.placesFor(w.instances.get(lamp)!, undefined, m.contexts[0]!.aggregates.find(a => a.name === 'Lamp')!.fields.find(f => f.name === 'place')!.place as PlaceThingIR[]).map(o => [o.of, o.kind]), [[room, 'Room'], [hall, 'Hall']]);
    assert.throws(() => run('SpotLamp', { spot: { of: hall, sheet: id(1), x: 1, y: 1 } }, lamp), /whose plan it may be on is decided in C#/);
    assert.equal(run('DrawHall', { plan: { sheets: [...plan.sheets, { id: id(2), name: 'B', picture: { id: id(101) } }] } }, hall).error?.code, 'Plan.TooManySheets');
    const all = (i: string) => words(g, i, 'en').join(' '); assert.match(all('agg:Site.Lamp'), /\[\[cmd:Site\.PlaceLamp\|PlaceLamp\]\] places it and moves it\. \[\[cmd:Site\.TakeLampOff\|TakeLampOff\]\] takes it off the plan\. Spot is a place on a plan, and whose plan is decided in C#\./); assert.match(all('agg:Site.Hall'), /a plan of at most 1 sheet,/); assert.match(all('agg:Site.Room'), /a plan of at most 50 sheets,/);
    assert.ok(smells(g).some(s => s.id === 'cmd:Site.SpotLamp' && s.text === 'Whose plan a place may be on is decided in C#'));
});
test('the inspector says what a plan allows, whose plans a place may be on, and what places, moves and takes off', () => {
    const g = graph(model), all = (i: string) => words(g, i, 'en').join(' ').replace(/\[\[[^|]+\|([^\]]+)\]\]/g, '$1');
    assert.match(all('agg:Rentals.Station'), /Plan is a plan of at most 12 sheets, each a name and a picture\. DrawStation changes the plan as a whole/); assert.match(all('evt:Rentals.Station.Drawn'), /Keeps the pictures of its plan: they stay as long as it does\./);
    assert.match(all('agg:Rentals.Pump'), /Place is a place on a sheet of the plan of its area, or of the plan of the station of its area\. PlacePump places it and moves it\. TakePumpOff takes it off the plan\./);
    assert.match(all('agg:Rentals.CargoBike'), /Place of a dent is a place on a sheet of the drawings of its model, as a place on this one\. NoteDent may give a new one its place\. PlaceDent places a dent and moves it\. TakeDentOff takes a dent off the plan\./);
    assert.match(all('cmd:Rentals.DrawStation'), /Refused when plan has more than 12 sheets/); assert.match(all('cmd:Rentals.DrawStation'), /the product reads from its file/); assert.match(all('cmd:Rentals.PlaceDent'), /Is about one dent of this CargoBike, named by dent: refused when it is not there any more\./); assert.match(all('cmd:Rentals.TakeDentOff'), /Takes the dent off the plan\./);
    assert.match(all('list:Rentals.Pumps'), /on one thing’s plan, or on one sheet of it \(placeOf, placeSheet\)/); assert.match(all('view:Rentals.StationDetails'), /Shows the rows of Pumps on its plan, and offers PlacePump and TakePumpOff there\./); assert.match(all('view:Rentals.CargoBikeDetails'), /Shows its dents on the plan, and offers PlaceDent and TakeDentOff there\. Offers MendDent on a row of dents\./);
    // who uses a command on a drawing uses it on a screen
    assert.ok(!smells(g).some(s => /PlaceDent|TakeDentOff|MendDent|PlacePump/.test(s.id) && s.group === 'On no screen')); const rows = (i: string) => flowPicture(g, i, { data: true, reads: true, checks: true }).cards.find(c => c.id === i)!.rows.map(r => r.id); assert.ok(rows('cmd:Rentals.PlaceDent').includes('x:place') && rows('cmd:Rentals.PlaceDent').includes('n:Dent')); assert.ok(rows('cmd:Rentals.DrawStation').includes('x:plan'));
    assert.ok(g.flows.some(f => f.from === 'field:Rentals.Pump.place' && f.to === 'col:Rentals.Pumps.placeOf'));
});

test('a recorded browser test points where somebody pointed, and says what it can’t do again', () => {
    const line = (m: object) => browserTest([{ kind: 'act', title: '', when: 0, story: 1, m: { n: 1, t: 'act', role: 'application', name: 'Place for Pump', at: 0, ...m } } as never], '/'), at = 'await page.getByRole("application", { name: "Place for Pump", exact: true })';
    assert.ok(line({ what: 'point', spot: [120, 80] }).includes(`  ${at}.click({ position: { x: 120, y: 80 } });`)); assert.ok(line({ what: 'key', value: 'ArrowLeft', times: 3 }).includes(`  for (let n = 0; n < 3; n++) ${at}.press("ArrowLeft");`)); assert.ok(line({ what: 'key', value: 'Enter', times: 1 }).includes(`  ${at}.press("Enter");`));
    const moved = line({ what: 'moves' }); assert.match(moved, /\/\/ Here somebody moved what is in "Place for Pump", by dragging or with the wheel: the lens can't do that again/); assert.doesNotMatch(moved, /getByRole/); assert.ok(line({ what: 'click', role: 'summary', name: 'Not placed yet 2' }).includes('page.locator(\'summary\', { hasText: "Not placed yet 2" }).click();'));
});

test('Changes says another rule of a plan, a place and a text', async () => {
    const at = mkdtempSync(join(tmpdir(), 'lens-plans-')), git = (...a: string[]) => execFileSync('git', ['-C', at, '-c', 'user.name=lens', '-c', 'user.email=lens@localhost', ...a]), version = (subject: string, change: (t: string) => string) => { for (const f of files) writeFileSync(join(at, basename(f.path)), change(f.text)); git('add', '-A'); git('commit', '-q', '-m', subject); };
    try {
        git('init', '-q'); version('first', t => t); version('second', t => t.replace('PlanSheets? (max 12)', 'PlanSheets? (max 5)').replace('on area, area.station', 'on area.station, area').replace('max 5000', 'max 4000'));
        const said: string[] = []; for await (const l of changesOf(at)) if ('changes' in l) said.push(...l.changes.map(c => `${c.kind} ${c.what}: ${c.from} → ${c.to}`));
        assert.deepEqual(said.filter(s => !/max 4000/.test(s)).sort(), ['~ field place: PlaceOnPlan? (on area, area.station) → PlaceOnPlan? (on area.station, area)', '~ field plan: PlanSheets? (max 12) → PlanSheets? (max 5)']); assert.equal(said.length, 3);
    } finally { rmSync(at, { recursive: true, force: true }); }
});

// ---- on the product ----
const stage = new Stage({ port: 0, pages: '', agent: '' }); let host: Running, url = '';
before(async () => {
    await stage.listen(); url = `http://127.0.0.1:${await freePort()}`;
    host = new Running('host', 'dotnet demo/Rentals.Live/bin/Debug/net11.0/Rentals.Live.dll --Logging:LogLevel:Default=Warning', root, { ...attached(`${root}/npm/dist/probe/Tarol.Lens.dll`, `http://127.0.0.1:${stage.port}`), ASPNETCORE_URLS: url }, false); await Promise.race([stage.ready(), host.ended.then(() => { throw new Error(host.tail.join('\n')); })]);
});
after(() => { host.stop(); stage.close(); });
const tenant = Stage.tenant(), sam = { user: 'sam', roles: ['staff'], tenant }, mo = { user: 'mo', roles: ['mechanic'], tenant };
/** One request as the page makes it: the lens hears of it as from a pane. */
let calls = 0;
async function ask(method: string, path: string, body?: object | Buffer, who = sam) {
    const trace = (++calls).toString(16).padStart(32, '0'), json = body !== undefined && !Buffer.isBuffer(body); stage.say({ t: 'request', at: Date.now(), by: who.user, method, path, trace, body: json ? body : null });
    const r = await fetch(url + path, { method, headers: { ...stage.signIn(who), traceparent: `00-${trace}-00000000000000a1-01`, ...(body ? { 'content-type': json ? 'application/json' : 'image/png' } : {}) }, ...(body ? { body: json ? JSON.stringify(body) : new Uint8Array(body as Buffer) } : {}) });
    let answer: any; try { answer = JSON.parse(await r.text()); } catch { /* nothing */ }
    const code = r.status < 400 ? undefined : answer?.code ?? Object.values(answer?.errors ?? {}).flat()[0]; stage.say({ t: 'response', at: Date.now(), by: who.user, method, path, trace, status: r.status, ms: 1, code, detail: r.status < 400 ? undefined : answer });
    return { status: r.status, answer, code };
}
const does = async (method: string, path: string, body?: object) => { const r = await ask(method, path, body); return r.code as string | undefined ?? r.status; }, makes = async (path: string, body: object) => { const r = await ask('POST', path, body); assert.equal(r.status, 201, JSON.stringify(r.answer)); return r.answer.id as string; };
/** A grey picture of this many points. */
const png = (w: number, h: number) => { const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); }, head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc(h * (w + 1), 90))), chunk('IEND', Buffer.alloc(0))]); };
const upload = async (path: string, w = 40, h = 30) => { const r = await ask('POST', `${path}/pictures`, png(w, h)); assert.equal(r.status, 200, JSON.stringify(r.answer)); return r.answer.file.id as string; };
/** What the lens reads of everything since. */
const read = (from: number, m = model) => { const g = graph(m), r = new Reader(g, routesOf(m)); for (const x of stage.log.filter(y => y.n > from)) r.add(x as never); return { g, steps: r.steps.sort((a, b) => a.when - b.when) }; };
const settled = async () => { await stage.ask({ what: 'sync' }); await new Promise(r => setTimeout(r, 300)); await stage.ask({ what: 'sync' }); };
const replays = async (recorded: string) => { const m = await load([{ path: 'recorded.tarol', text: `context Rentals\n\n${recorded}` }]), [t] = testsOf(m, ['Recorded']); assert.deepEqual(new World(m, standIns).test(t!.context, t!.test), { ok: true }, recorded); const r = await new Play(stage, url, m, t!.context, t!.test).all(); assert.equal(r.outcome, 'passed', `${r.why}\n${recorded}`); };

test('plans, places and dents go through the probe: compared with the model, read as words, and recorded as a test that says what it leaves out', async () => {
    await stage.ask({ what: 'work', hold: false }); const from = stage.log.at(-1)!.n, station = await makes('/stations', { name: 'North' }), area = await makes('/areas', { name: 'Yard', station }), pump = await makes('/pumps', { name: 'Pump 1', area }), [s1, s2] = [randomUUID(), randomUUID()] as [string, string];
    const at = (x: number, y: number, of = station, on = s1, kind = 'Station') => ({ place: { of, kind, sheet: on, x, y } }), picture = await upload(`/stations/${station}/plan`), draw = (sheets: object[]) => does('PUT', `/stations/${station}/plan`, { plan: { sheets } }), ground = { id: s1, name: 'Ground', picture: { id: picture } };
    assert.equal(await draw([ground]), 204); assert.equal(await draw([ground]), 204, 'the same once more'); assert.equal(await does('PUT', `/pumps/${pump}/place`, at(2500, 3750)), 204); assert.equal(await does('PUT', `/pumps/${pump}/place`, at(1, 7501)), 'Place.OffSheet'); assert.equal(await does('PUT', `/pumps/${pump}/place`, at(1, 1, area, s1, 'Area')), 'Place.NotHere');
    assert.equal(await draw([ground, { id: s2, name: 'ground', picture: { id: picture } }]), 'Plan.NameTwice'); assert.equal(await draw([{ ...ground, picture: { id: await upload(`/stations/${station}/plan`, 30, 30) } }]), 'Plan.Proportions'); assert.equal(await does('DELETE', `/pumps/${pump}/place`), 204);
    const long = await makes('/bike-models', { name: 'Long' }), bike = await makes('/cargo-bikes', { code: 'C-1', model: long }), left = await upload(`/bike-models/${long}/drawings`); assert.equal(await does('PUT', `/bike-models/${long}/drawings`, { drawings: { sheets: [{ id: s2, name: 'Left side', picture: { id: left } }] } }), 204);
    assert.equal(await does('POST', `/cargo-bikes/${bike}/note-dent`, { what: 'Scratch', place: { of: bike, sheet: s2, x: 1, y: 2 } }), 204); assert.equal(await does('POST', `/cargo-bikes/${bike}/note-dent`, { what: 'Bump' }), 204); const dents = (await ask('GET', `/cargo-bikes/${bike}`)).answer.dents as { id: string; what: string }[], [scratch, bump] = [dents.find(d => d.what === 'Scratch')!.id, dents.find(d => d.what === 'Bump')!.id];
    assert.equal(await does('PUT', `/cargo-bikes/${bike}/dents/${bump}/place`, { place: { of: bike, sheet: s2, x: 5000, y: 0 } }), 204); assert.equal(await does('DELETE', `/cargo-bikes/${bike}/dents/${scratch}/place`), 204); assert.equal(await does('POST', `/cargo-bikes/${bike}/mend-dent`, { dent: scratch }), 204); assert.equal(await does('DELETE', `/cargo-bikes/${bike}/dents/${scratch}/place`), 'Dent.NotFound'); await makes('/stations', { name: 'South' });
    assert.equal((await ask('PUT', `/pumps/${pump}/place`, at(1, 1), mo)).status, 403); await settled();

    const { g, steps } = read(from), verdict = compare(g, steps, standIns, { sam: ['staff'] }); assert.deepEqual(verdict.differs, []); assert.equal(verdict.same, verdict.of);
    assert.deepEqual(verdict.left.map(l => l.replace(/\bof “.*$/, 'of …')), ['DrawStation: plan: whether the picture of …'], 'what stands in the file of a refused picture'); assert.ok(verdict.same >= 20, `compared ${verdict.same}`);
    assert.deepEqual(verdict.told.map(t => t.replace(/, and that.*/, '')), ['Drawn: how large the picture of Ground is', 'Drawn: how large the picture of Left side is']);
    const events = steps.filter(s => s.kind === 'event'), said = (title: string) => events.filter(s => s.title === title).map(s => s.values!['place'] ?? s.values!['plan'] ?? s.values!['drawings']); assert.deepEqual(said('Drawn'), ['1 sheet: Ground', '1 sheet: Left side']);
    assert.deepEqual(said('Placed'), ['on “Ground”, 25 % from the left, 50 % from the top', 'on no plan', 'on “Left side”, 50 % from the left, 0 % from the top', 'on no plan']); assert.ok(!JSON.stringify(events.map(s => s.values)).includes('{\\"')); assert.match(events.find(s => s.title === 'Mended')!.sub!, /^Dent …[0-9a-f]{6} of CargoBike …[0-9a-f]{6}$/);
    const no = (code: string) => { const s = steps.find(x => x.kind === 'refused' && x.m['code'] === code)!; return [s.title, s.sub, s.rule]; }; assert.deepEqual(no('Place.OffSheet'), ['The place is beside the sheet', 'refused: Place.OffSheet in place', 'x:place']); assert.deepEqual(no('Plan.NameTwice'), ['Two sheets have the same name', 'refused: Plan.NameTwice in plan, at “ground”', 'x:plan']); assert.equal(no('Dent.NotFound')[2], 'n:Dent');

    // another place, another row and another rule in the model's world are noticed
    const other = async (change: (e: { [k: string]: any }) => void, type: string) => { const e = stage.log.find(m => m.n > from && m.t === 'event' && String(m['type']).endsWith(type))!, was = structuredClone(e); change(e); const x = read(from), d = compare(x.g, x.steps, standIns).differs.join('\n'); Object.assign(e, was); return d; };
    assert.match(await other(e => { e['data'].place.x = 2400; }, 'Pump+Placed'), /Placed: place is on sheet …[0-9a-f]{6}, at 2400 \| 3750, the model says on sheet …[0-9a-f]{6}, at 2500 \| 3750/);
    assert.match(await other(e => { e['data'].plan.sheets[0].name = 'First'; }, 'Station+Drawn'), /Drawn: plan is 1 sheet: First, the model says 1 sheet: Ground/); assert.match(await other(e => { e['entity'] = scratch; }, 'Dent+Placed'), /Placed: it is about Dent#CargoBike#1\/1, the model says Dent#CargoBike#1\/2/);
    const gone = stage.log.find(m => m.n > from && m.t === 'response' && m['code'] === 'Dent.NotFound')!; gone['code'] = 'CargoBike.NotFound'; const x = read(from); assert.match(compare(x.g, x.steps, standIns).differs.join('\n'), /TakeDentOff: the product refuses \(CargoBike\.NotFound\)/, 'the bike that is gone is not the dent that is gone'); gone['code'] = 'Dent.NotFound';
    const loose = read(from, await load([], t => t.replace('skip when input.plan == plan\n  emits Drawn', 'emits Drawn'))); assert.match(compare(loose.g, loose.steps, standIns).differs.join('\n'), /DrawStation: the product refuses \(nothing recorded\), the model allows it/);

    const recorded = modelTest(g, steps, { sam: ['staff'], mo: ['mechanic'] }); assert.match(recorded, /\/\/ Here sam ran DrawStation on station: it was given a plan \(1 sheet: Ground\), and a test can't give one yet\./); assert.match(recorded, /\/\/ Here sam ran PlacePump on pump, refused with Place\.OffSheet: it was given a place \(on “Ground”, 0 % from the left, 100 % from the top\), and a test can't give one yet\./);
    assert.match(recorded, /\/\/ Here sam ran TakePumpOff on pump: it follows from what is only a comment above/, 'there it would change nothing'); assert.match(recorded, /\/\/ It had a place \(on “Left side”, [^)]+\): a test can't give one yet, so here it has none\.\n {2}given NoteDent \{ what <- "Scratch" \} on cargoBike/); assert.match(recorded, /ran PlaceDent on cargoBike: it was given a place/); assert.match(recorded, /ran MendDent on cargoBike: it is about one Dent of it, and the language can't name one yet\./);
    assert.match(recorded, /given BuyCargoBike \{ code <- "C-1" {2}model <- bikeModel \}/, 'what doesn’t ask about the drawings goes on'); assert.match(recorded, /given OpenStation \{ name <- "South" \}/); await replays(recorded);
});
test('rows that come after one that is gone, and a place that is missing, are compared as the product does them', async () => {
    const from = stage.log.at(-1)!.n, long = await makes('/bike-models', { name: 'Long' }), bike = await makes('/cargo-bikes', { code: 'C-2', model: long }), on = randomUUID(), picture = await upload(`/bike-models/${long}/drawings`), sheets = (name: string) => ({ drawings: { sheets: [{ id: on, name, picture: { id: picture } }] } }), draw = (body: object) => does('PUT', `/bike-models/${long}/drawings`, body);
    assert.equal(await draw(sheets('Left')), 204); assert.equal(await draw(sheets('Left side')), 204, 'the same picture under another name');
    const note = async (what: string) => { assert.equal(await does('POST', `/cargo-bikes/${bike}/note-dent`, { what }), 204); return ((await ask('GET', `/cargo-bikes/${bike}`)).answer.dents as { id: string; what: string }[]).find(d => d.what === what)!.id; }, mend = (dent: string) => does('POST', `/cargo-bikes/${bike}/mend-dent`, { dent }), put = (dent: string, x: number | null) => does('PUT', `/cargo-bikes/${bike}/dents/${dent}/place`, { place: x === null ? null : { of: bike, sheet: on, x, y: 1 } });
    const a = await note('A'), b = await note('B'); assert.equal(await mend(a), 204); const c = await note('C'); assert.equal(await put(c, 5), 204); assert.equal(await put(b, 5), 204); assert.equal(await mend(c), 204); assert.equal(await put(b, 9), 204);
    assert.equal(await put(b, null), 'Required'); assert.equal(await draw({ drawings: null }), 'Required'); assert.equal(await does('DELETE', `/cargo-bikes/${bike}/dents/${b}/place`), 204, 'the refused one took nothing off');
    // two new pictures and one name: the product says both, and the name the lens knows
    const fresh = [{ id: randomUUID(), name: 'A', picture: { id: randomUUID() } }, { id: randomUUID(), name: 'a', picture: { id: picture } }], no = await ask('PUT', `/bike-models/${long}/drawings`, { drawings: { sheets: fresh } }); assert.deepEqual(Object.values(no.answer.errors).flat(), ['Plan.PictureUnknown', 'Plan.NameTwice']); assert.equal(await does('POST', '/stations', { name: 'x'.repeat(81) }), 'Length'); await settled();
    const { g, steps } = read(from), v = compare(g, steps, standIns, { sam: ['staff'] }); assert.deepEqual([v.differs, v.left, v.same], [[], ['OpenStation: Length in name: what one value may be the lens doesn’t check'], v.of]); assert.deepEqual(v.told.map(t => t.replace(/, and that.*/, '')), ['Drawn: how large the picture of Left is'], 'a picture that was there is no new one');
    const recorded = modelTest(g, steps, { sam: ['staff'] }); assert.match(recorded, /ran PlaceDent on cargoBike, refused with Required: what it was given is refused before anything is asked \(Required in place\)/); await replays(recorded);
});
test('a recorded test goes on with a thing whose plan it can’t give, and leaves out only what asks about it', async () => {
    const from = stage.log.at(-1)!.n, station = await makes('/stations', { name: 'East' }), sheets = [{ id: randomUUID(), name: 'Ground', picture: { id: await upload(`/stations/${station}/plan`) } }]; assert.equal(await does('PUT', `/stations/${station}/plan`, { plan: { sheets } }), 204);
    const area = await makes('/areas', { name: 'Hall', station }); await makes('/pumps', { name: 'Pump 2', area }); await settled(); const { g, steps } = read(from), recorded = modelTest(g, steps, { sam: ['staff'] });
    assert.match(recorded, /ran DrawStation on station: it was given a plan/); assert.match(recorded, /given AddArea \{ name <- "Hall" {2}station <- station \}/); assert.match(recorded, /given InstallPump \{ name <- "Pump 2" {2}area <- area \}/); await replays(recorded);
});
test('the lists are asked for what is on a plan, and on one sheet of it', async () => {
    const station = await makes('/stations', { name: 'West' }), area = await makes('/areas', { name: 'Yard', station }), pump = await makes('/pumps', { name: 'Pump 3', area }), on = randomUUID(); assert.equal(await does('PUT', `/areas/${area}/plan`, { plan: { sheets: [{ id: on, name: 'Yard', picture: { id: await upload(`/areas/${area}/plan`) } }] } }), 204); assert.equal(await does('PUT', `/pumps/${pump}/place`, { place: { of: area, kind: 'Area', sheet: on, x: 1, y: 1 } }), 204); await settled();
    const found = async (q: string) => ((await ask('GET', `/pumps?${q}`)).answer.items as { id: string }[]).map(r => r.id); assert.deepEqual([await found(`placeOf=${area}`), await found(`placeSheet=${on}`), await found(`placeOf=${station}`), await found(`placeSheet=${randomUUID()}`)], [[pump], [pump], [], []]);
});
test('an event with a place goes to its reactions as if, somewhere else or off the plan', async () => {
    const from = stage.log.at(-1)!.n, station = await makes('/stations', { name: 'Dock' }), area = await makes('/areas', { name: 'Pier', station }), pump = await makes('/pumps', { name: 'Pump 4', area }), sheets = [{ id: randomUUID(), name: 'Ground', picture: { id: await upload(`/stations/${station}/plan`) } }];
    await does('PUT', `/stations/${station}/plan`, { plan: { sheets } }); assert.equal(await does('PUT', `/pumps/${pump}/place`, { place: { of: station, kind: 'Station', sheet: sheets[0]!.id, x: 1, y: 1 } }), 204); await settled();
    const e = stage.log.findLast(m => m.t === 'event' && m['stream'] === pump)!, { g, steps } = read(from), { place } = placesSeen(g, steps, e as never); assert.equal(place!.optional, true); assert.deepEqual(place!.offers.map(o => [o.label, o.of, o.kind, o.sheets.map(s => s.name)]), [['station “Dock”', station, 'Station', ['Ground']]]);
    for (const to of [{ of: station, kind: 'Station', sheet: sheets[0]!.id, x: 9999, y: 2 }, null]) { assert.deepEqual(await stage.ask({ what: 'as-if', event: e['id'], data: { place: to } }), { ok: true }); await settled(); assert.deepEqual(stage.log.findLast(m => m.t === 'fire')!['data'].place, to); }
    const fired = read(from); assert.deepEqual(fired.steps.filter(s => s.kind === 'fire').map(s => s.values!['place']), ['on “Ground”, 100 % from the left, 0 % from the top', 'on no plan']); assert.match(modelTest(fired.g, fired.steps), /was fired as if it had happened \(\{"place":"on “Ground”, 100 % from the left/); assert.equal((await stage.ask({ what: 'as-if', event: e['id'], data: { place: 'there' } })).ok, false);
});
// last: the timer of its rental is due in a world of its own, and would be among what the others read
test('what a test can say of plans plays on the product as in the browser', async () => {
    const m = await load([own]); for (const t of testsOf(m, names)) { const r = await new Play(stage, url, m, t.context, t.test).all(); assert.equal(r.outcome, 'passed', `${r.test}: ${r.why}`); }
});
