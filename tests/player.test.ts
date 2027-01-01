// The player against the running example: what it can play passes, and each kind of expectation is proven to fail when it is wrong.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { loadFolder, loadTexts } from '../../Tarol-Language/packages/language/src/index.ts';
import type { ModelIR } from '../../Tarol-Language/packages/language/src/ir.ts';
import { World } from '../app/src/interp.ts';
import { compare, Reader } from '../app/src/live.ts';
import { Graph, type Project } from '../app/src/model.ts';
import { standIns } from '../app/src/standins.ts';
import { Play, testsOf, type Result } from '../server/player.ts';
import { attached, freePort, Running } from '../server/product.ts';
import { routesOf } from '../server/project.ts';
import { Stage, type Message } from '../server/stage.ts';

const root = process.cwd(), folder = `${root}/../Tarol-Language/examples/rentals/model`, dll = 'dotnet demo/Rentals.Live/bin/Debug/net11.0/Rentals.Live.dll --Logging:LogLevel:Default=Warning', probe = `${root}/npm/dist/probe/Tarol.Lens.dll`;
const files = (await loadFolder(folder)).files.map(path => ({ path, text: readFileSync(`${folder}/${path}`, 'utf8') })), { model } = await loadFolder(folder);
const stage = new Stage({ port: 0, pages: '', agent: '' }); let host: Running, url = '';
before(async () => { await stage.listen(); url = `http://127.0.0.1:${await freePort()}`; host = new Running('host', dll, root, { ...attached(probe, `http://127.0.0.1:${stage.port}`), ASPNETCORE_URLS: url }, false); await Promise.race([stage.ready(), host.ended.then(() => { throw new Error(host.tail.join('\n')); })]); });
after(() => { host.stop(); stage.close(); });
const play = async (m: ModelIR, names: string[]) => { const out: Result[] = []; for (const t of testsOf(m, names)) out.push(await new Play(stage, url, m, t.context, t.test).all()); return out; };
/** The example's model with other texts in it. */
const changed = async (more: { path: string; text: string }[], change = (t: string) => t) => { const r = await loadTexts([...files.map(f => ({ ...f, text: change(f.text) })), ...more]); assert.deepEqual(r.diagnostics.filter(d => d.severity === 'error'), []); return r.model; };

test('every test of the example passes or says why it can’t play', async () => {
    const r = await play(model, []); assert.deepEqual(r.filter(x => x.outcome === 'failed'), []);
    assert.deepEqual(r.filter(x => x.outcome === 'unplayable').map(x => x.test).sort(), ['AccessoryLoansCountTheirRidesOpenInvoices', 'DamageStoredAsNoted', 'DutyStoredAsNamed', 'DutyStoredWithoutASign', 'OverdueAfterADay', 'OverdueStoredWithItsTimeAsAt', 'OverdueStoredWithoutAFee']); assert.equal(r.length, 51);
});
test('a wrong expectation fails, and says what the product did', async () => {
    const wrong = await changed([{ path: 'wrong.tarol', text: readFileSync(`${root}/tests/wrong.tarol`, 'utf8') }]);
    const says: Record<string, RegExp> = {
        WrongValue: /Returned\.amountDue is 6, the test expects 7/, WrongEvent: /no RodeLong; recorded: .*Returned/, WrongState: /the state is Returned, the test expects Active/, AnErrorThatDoesNotCome: /BikeOut expected, the product allowed it/,
        AnotherError: /ReturnTooEarly expected, the product says Rental\.BikeOut/, OkButRefused: /it was refused: Rental\.BikeOut/, GivenIsRefused: /StartRental was refused: Rental\.BikeOut/, NothingButSomething: /it recorded .*Started/, WrongCount: /Invoices has 1 such rows, the test expects 2/,
        AFindingThatIsNot: /the product has no finding rental-out-long/, WrongRow: /StationRentals\.bike is B-1, the test expects B-2/, AReactionIsRefused: /no MarkedOverdue; recorded: nothing|refused/,
        ATextThatIsTaken: /Text\.TooLong expected, the product allowed it/, ATextThatIsNotTaken: /it was refused: RepairGuide\.TextChanged/, TheSameWordsAreAnotherText: /it was refused: RepairGuide\.TextChanged/,
        WrongDent: /Found\.what is Scratch, the test expects Bump/, APumpOnAPlanThatIsNot: /Pumps has 0 such rows, the test expects 1/,
    };
    const r = await play(wrong, Object.keys(says)); assert.equal(r.length, Object.keys(says).length);
    for (const x of r) { assert.equal(x.outcome, 'failed', `${x.test}: ${x.outcome} ${x.why ?? ''}`); assert.match(x.why!, says[x.test]!, x.test); }
});
test('a wrong word about who waits or may do something fails too', async () => {
    const wrong = await changed([{ path: 'wrong.tarol', text: readFileSync(`${root}/tests/wrong-people.tarol`, 'utf8') }]);
    const says: Record<string, RegExp> = {
        NothingWaits: /IssueInvoice does not wait; nothing does|IssueInvoice does not wait; MarkRentalOverdue/, ATimerIsNotDueYet: /MarkRentalOverdue is due at 2026-11-03 10:00, and not before/, NothingToRun: /IssueInvoice does not wait/, RunsTheOther: /no MarkedOverdue; recorded: .*Issued/,
        SomebodyMayNot: /Rental\.NotYourRental/, NoRoleAllowsIt: /Auth\.Forbidden/,
        ANamedInvoiceIsStillOpen: /the state is Open, the test expects Paid/, TheOtherTestsNames: /SettleInvoice was refused: Auth\.Forbidden/,
    };
    const r = await play(wrong, Object.keys(says)); assert.equal(r.length, Object.keys(says).length);
    for (const x of r) { assert.equal(x.outcome, 'failed', `${x.test}: ${x.outcome} ${x.why ?? ''}`); assert.match(x.why!, says[x.test]!, x.test); }
    // the browser's own play says no to the same ones
    for (const c of wrong.contexts) for (const t of c.tests) if (t.name in says) assert.equal(new World(wrong, standIns).test(c.name, t).ok, false, t.name);
});
test('the lens compares what the product recorded with the model, and notices another rule', async () => {
    const from = stage.log.length; await play(model, ['OverdueByItselfAfterADay']); const log = stage.log.slice(from);
    const read = (m: ModelIR, people = {}) => { const g = new Graph({ key: 'rentals', title: 'Rentals', model: m, files: [], at: {}, uses: [], steps: {}, coverage: { total: 0, pass: 0, code: 0, hits: {}, results: {} }, csharp: {} } as Project), r = new Reader(g, routesOf(m)); for (const x of log) r.add(x as never); return compare(g, r.steps.sort((a, b) => a.when - b.when), standIns, people); };
    const same = read(model); assert.deepEqual(same.differs, []); assert.ok(same.of >= 3, `compared ${same.of}`);
    const other = read(await changed([], t => t.replace(/fee <- 50/g, 'fee <- 60'))); assert.match(other.differs.join(), /MarkedOverdue: fee is 50, the model says 60/);
    // whom the lens signed in as what is asked of the model too
    assert.deepEqual(read(model, { rita: ['rider'] }).differs, []); assert.match(read(model, { rita: ['mechanic'] }).differs.join(), /the model does not record Started \(Forbidden\)/);
});
test('what was there before the lens looked, and what follows from it, is not compared, and said', async () => {
    const from = stage.log.length; await play(model, ['TheWrittenInvoiceIsPaidOnce']); const log = stage.log.slice(from).filter(m => m.t !== 'test'); // as if somebody had done it by hand
    const read = (m: ModelIR, seen: Message[]) => { const g = new Graph({ key: 'rentals', title: 'Rentals', model: m, files: [], at: {}, uses: [], steps: {}, coverage: { total: 0, pass: 0, code: 0, hits: {}, results: {} }, csharp: {} } as Project), r = new Reader(g, routesOf(m)); for (const x of seen) r.add(x as never); return { ...compare(g, r.steps.sort((a, b) => a.when - b.when), standIns), steps: r.steps }; };
    /** What a page sees that is opened after this change. */
    const after = (change: string) => log.slice(log.findIndex(m => m.t === 'span' && m['tags']['tarol.change'] === change) + 1);
    const whole = read(model, log); assert.deepEqual([whole.differs, whole.left], [[], []]); assert.ok(whole.of >= 4, `compared ${whole.of}`);
    const rented = read(model, after('StartRental')); assert.deepEqual(rented.differs, []); assert.match(rented.left[0]!, /^ReturnBike: its Rental was there before$/); assert.match(rented.left[1]!, /^IssueInvoice: it follows from Returned, which was not compared$/); assert.match(rented.left[2]!, /^SettleInvoice: its Invoice began in a change that was not compared$/);
    const returned = read(model, after('ReturnBike')); assert.deepEqual(returned.differs, []); assert.match(returned.left[0]!, /^IssueInvoice: it follows from something that happened before$/);
    assert.ok(!returned.steps.some(s => s.sub?.endsWith('changes nothing')), 'a reaction that recorded something is not shown as one that did not');
    // what was seen from its beginning is compared as before
    const other = read(await changed([], t => t.replace('amount <- event.amountDue', 'amount <- event.amountDue + 1')), log); assert.match(other.differs.join(), /Issued: amount is/);
});
test('the probe stays out of a host in production, and away from another machine', async () => {
    for (const [env, why] of [[{ ASPNETCORE_ENVIRONMENT: 'Production', DOTNET_ENVIRONMENT: 'Production', ConnectionStrings__Rentals: 'Host=127.0.0.1;Port=1;Username=x;Database=x' }, /not attached: .*Development/], [{ TAROL_LENS_URL: 'http://192.0.2.1:4800' }, /not attached: .*(127\.0\.0\.1|this machine|loopback)/i]] as const) {
        const h = new Running('host', dll, root, { ...attached(probe, `http://127.0.0.1:${stage.port}`), ASPNETCORE_URLS: `http://127.0.0.1:${await freePort()}`, ...env }, false);
        for (let i = 0; i < 60 && !why.test(h.tail.join('\n')); i++) await new Promise(r => setTimeout(r, 100)); h.stop(); assert.match(h.tail.join('\n'), why);
    }
});
test('the browser’s own play of the tests notices a broken rule', async () => {
    const failed = (m: ModelIR) => m.contexts.flatMap(c => c.tests.filter(t => { const r = new World(m, standIns).test(c.name, t); return !r.ok && !r.code; }).map(t => t.name)); assert.deepEqual(failed(model), []);
    const code = model.contexts.flatMap(c => c.tests.map(t => ({ t, r: new World(model, standIns).test(c.name, t) }))).find(x => x.t.name === 'DutyStoredAsNamed')!.r; assert.equal(code.code, true); assert.match(code.why!, /how Named 1 reads is written in C#/);
    for (const [from, to] of [[/startedAt \+ 1 d/, 'startedAt + 9 d'], [/fee <- 50/, 'fee <- 51'], [/transitions Active, Overdue -> Returned/, 'transitions Overdue -> Returned'],
        [/not isRole\(input/, 'isRole(input'], [/sign <- event.badge/, 'sign <- event.name'], [/kind <- Other  description <- event.words/, 'kind <- Brakes  description <- event.words'], [/description <- event.words/, 'description <- ""']] as const) assert.notDeepEqual(failed(await changed([], t => t.replace(from, to))), [], `${from}`);
});
