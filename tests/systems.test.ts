// A system outside, played by the lens, against the running example: what it is asked, what it answers, what it sends, and what goes wrong.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { attached, freePort, Running } from '../server/product.ts';
import { Stage, type Message } from '../server/stage.ts';
import { filled, Systems, wrongIn, type SystemConfig } from '../server/systems.ts';
import { readFileSync } from 'node:fs';

const root = process.cwd(), config = (JSON.parse(readFileSync(`${root}/demo/tarol-lens.json`, 'utf8')) as { systems: Record<string, SystemConfig> }).systems, tenant = '0193f5a0-0000-7000-8000-000000000001';
let stage: Stage, host: Running, url = '', outside: Systems;
before(async () => {
    url = `http://127.0.0.1:${await freePort()}`; stage = new Stage({ port: 0, pages: '', agent: '' }); outside = new Systems(stage, config, url); await stage.listen(); await outside.listen(0);
    host = new Running('host', 'dotnet demo/Rentals.Live/bin/Debug/net11.0/Rentals.Live.dll --Logging:LogLevel:Default=Warning', root, { ...attached(`${root}/npm/dist/probe/Tarol.Lens.dll`, `http://127.0.0.1:${stage.port}`), ASPNETCORE_URLS: url, ...outside.env }, false);
    await Promise.race([stage.ready(), host.ended.then(() => { throw new Error(host.tail.join('\n')); })]);
    await stage.ask({ what: 'work', hold: true }); await stage.ask({ what: 'clock', run: false });
});
after(() => { host.stop(); stage.close(); outside.close(); });
const until = async <T>(what: string, of: () => T | undefined): Promise<T> => { for (let i = 0; i < 400; i++) { const x = of(); if (x !== undefined) return x; await new Promise(r => setTimeout(r, 20)); } throw new Error(`${what} did not happen; the log ends with\n${stage.log.slice(-8).map(m => JSON.stringify(m).slice(0, 200)).join('\n')}`); };
const since = (n: number, t: string, of: (m: Message) => boolean = () => true) => stage.log.find(m => m.n > n && m.t === t && of(m)), now = () => stage.log.at(-1)?.n ?? 0, named = (e: string) => (m: Message) => String(m['type']).endsWith(`+${e}`);
const waiting = (reaction: string) => ((stage.state?.['waiting'] ?? []) as { id: string; reaction: string; error: string | null; running: boolean }[]).find(w => w.reaction === reaction);
/** An invoice of 6 €, whose payment waits to be collected; the event that asked for it. */
async function invoiced(): Promise<Message> {
    const post = async (path: string, body: string | FormData, as: string) => { const r = await fetch(url + path, { method: 'POST', headers: { authorization: `Bearer dev:${as}`, ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}) }, body }); assert.ok(r.ok, `${path}: ${r.status} ${await r.clone().text()}`); };
    const n = now(), form = new FormData(); form.set('input', new Blob([JSON.stringify({ bike: `S-${Math.random().toString(36).slice(2, 8)}` })], { type: 'application/json' })); await post('/rentals', form, 'ada:rider');
    const rental = (await until('Started', () => since(n, 'event', named('Started'))))['stream']; await stage.ask({ what: 'time', ms: 72e5 }); await post(`/rentals/${rental}/return-bike`, '{}', 'ada:rider');
    const back = await until('Returned', () => since(n, 'event', named('Returned'))); await until('the waiting reaction', () => waiting('IssueInvoice')); await stage.ask({ what: 'run', event: back['id'], reaction: 'IssueInvoice' });
    const e = await until('Issued', () => since(n, 'event', named('Issued'))); await until('the waiting effect', () => waiting('effect:collect-payment')); return e;
}
const collect = async (e: Message) => { const n = now(), a = await stage.ask({ what: 'run', event: e['id'], reaction: 'effect:collect-payment' }); assert.deepEqual(a, { ok: true }); return until('the call', () => since(n, 'call')); };

test('the host hears where the system is and with what it signs, and nothing else', () => {
    assert.deepEqual(Object.keys(outside.env).sort(), ['Payments__Url', 'Webhooks__Senders__payments__Secrets__0']); assert.ok(outside.env['Webhooks__Senders__payments__Secrets__0']!.length >= 32);
    assert.notEqual(new Systems(stage, config, url).env['Webhooks__Senders__payments__Secrets__0'], outside.env['Webhooks__Senders__payments__Secrets__0']);
});
test('the product asks, waits for the answer, and is told that it was paid', async () => {
    const e = await invoiced(), call = await collect(e);
    assert.equal(call['what'], 'Collect a payment'); assert.deepEqual(call['body'], { invoice: e['stream'], amount: 6 }); assert.equal(call['event'], e['id'], 'the call says which event it is because of'); assert.equal(call['reaction'], 'effect:collect-payment');
    assert.equal(outside.missing, 'Payment service'); assert.equal(waiting('effect:collect-payment')?.running, true); assert.deepEqual(outside.answer(call['call'], 'Accepted'), { ok: true }); await until('the end of the effect', () => waiting('effect:collect-payment') ? undefined : true);
    assert.deepEqual(outside.answer(call['call'], 'Accepted'), { ok: false, why: 'This call does not wait any more.' });
    // time was moved on by days: the signature is as old as the host's clock says, not as this machine's
    await stage.ask({ what: 'time', ms: 3 * 864e5 }); const n = now(); assert.deepEqual(await outside.send('payments', 'Paid', call['call']), { ok: true });
    const settled = await until('Settled', () => since(n, 'event', named('Settled'))); assert.equal(settled['stream'], e['stream']); assert.equal(settled['who'], 'Service:webhook:payments'); assert.equal(since(n, 'sent')?.['status'], 200);
    // the same once more: taken, and nothing happens twice
    const m = now(); assert.deepEqual(await outside.again(since(n, 'send')!['message']), { ok: true }); assert.equal(since(m, 'sent')?.['status'], 200); assert.equal(since(m, 'event'), undefined); assert.equal(since(m, 'send')!['id'], since(n, 'send')!['id']);
});
test('what goes wrong is said', async () => {
    const e = await invoiced(), down = await collect(e); outside.answer(down['call'], 'Out of order'); await until('the reason', () => waiting('effect:collect-payment')?.error?.includes('answers 503') || undefined);
    // the pause before the next attempt is over by the host's own clock, or by a click
    const again = await until('the second attempt', () => { void stage.ask({ what: 'run', event: e['id'], reaction: 'effect:collect-payment' }); return since(down.n, 'call'); }); outside.answer(again['call']); await until('the cut line', () => since(again.n, 'reply', m => m['answer'] === 'hangs up'));
    // a call tarol-lens.json doesn't name, a message the product doesn't read, one with another secret, and one for a product without that webhook
    let n = now(); assert.equal((await fetch(`${outside.env['Payments__Url']}/refunds`, { method: 'POST', body: '{}' })).status, 404); assert.equal(since(n, 'reply')?.['why'], 'POST /refunds is not in tarol-lens.json');
    n = now(); await outside.send('payments', 'Declined', down['call']); assert.equal(since(n, 'sent')?.['status'], 202); assert.match(since(n, 'sent')!['code'], /does not read “payment\.failed”/);
    n = now(); const stranger = new Systems(stage, config, url); await stranger.send('payments', 'Declined').then(a => assert.match(a.why!, /needs a call of the product/)); const asked = { payments: { ...config['payments']!, sends: { Paid: { webhook: 'payments', type: 'payment.succeeded', version: 1, data: {} } } } }; await new Systems(stage, asked, url).send('payments', 'Paid'); assert.equal(since(n, 'sent')?.['status'], 401);
    assert.match((await new Systems(stage, { bank: { sends: { Moved: { webhook: 'bank', type: 'moved' } } } }, url).send('bank', 'Moved')).why!, /no webhook “bank”/);
    assert.equal((await fetch(outside.env['Payments__Url']! + '/payments', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' }, body: '{}' })).status, 421, 'a page of another site is not answered');
    // what is told may repeat what was asked: a browser gets it as text, never as a page
    const odd = await fetch(new URL('/<b>bank', outside.env['Payments__Url'])); assert.equal(odd.status, 404); assert.match(odd.headers.get('content-type') ?? '', /^text\/plain/); assert.equal(odd.headers.get('x-content-type-options'), 'nosniff');
});
test('while a test plays the system answers at once, and what a left test asked is dropped', async () => {
    stage.playing = true; const e = await invoiced(), n = now(), call = await collect(e); await until('the answer', () => since(n, 'reply', m => m['answer'] === 'Accepted')); stage.playing = false; assert.equal(outside.missing, undefined);
    stage.seat([{ name: 'rita', roles: ['rider'], host: 'rita' }], tenant); const own = await collect(await invoiced()); assert.equal(outside.missing, 'Payment service'); outside.drop(); assert.equal(outside.missing, undefined); assert.ok(own.n > call.n); stage.seat([]);
});
test('a system is described so that it can work', () => {
    assert.deepEqual(filled({ a: '{call.x}', b: 'no {call.x}!', c: ['{id}'] }, { call: { x: 7 }, id: 'i' }), { a: 7, b: 'no 7!', c: ['i'] }); assert.throws(() => filled('{call.y}', { call: { x: 7 }, id: 'i' }), /the call has no y/); assert.throws(() => filled('{who}', { id: 'i' }), /\{who\} is not known/);
    const ok = config['payments']!; assert.equal(wrongIn('payments', ok), undefined);
    for (const [s, says] of [[{ ...ok, adress: 'X' }, 'unknown: adress'], [{ ...ok, secret: 'very secret!' }, 'never the value itself'], [{ receives: ok.receives }, 'address is missing'], [{ sends: ok.sends }, 'secret is missing'], [{ address: 'A', receives: { '/payments': { answers: { A: {} } } } }, 'has to be like “POST /payments”'], [{ address: 'A', receives: { 'POST /payments': { answers: {} } } }, 'name at least one answer'], [{ address: 'A', receives: { 'POST /payments': { answers: { A: { status: 99 } } } } }, 'has a status'], [{ secret: 'S', sends: { Paid: { type: 'x' } } }, 'has a webhook']] as const) assert.ok(wrongIn('payments', s as SystemConfig)?.includes(says), `${says}: ${wrongIn('payments', s as SystemConfig)}`);
    assert.match(wrongIn('Pay Ments', ok)!, /a name is small letters/);
});
