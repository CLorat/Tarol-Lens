// Several people and a system outside on one stage: everybody at an address of their own, every step on the line of who did it.
import { test, expect, type Lens } from './lens';
const lens = process.env['LENS'] ?? 'http://127.0.0.1:4800', viewer = lens.replace('127.0.0.1', 'lens.localhost'), port = Number(new URL(lens).port) + 1;
const log = async () => (await (await fetch(`${lens}/log`)).json()) as { n: number; t: string; [k: string]: any }[];

/** Ada brings a bike back after two hours; `asked`: and the payment service is asked for the money. */
async function returned(l: Lens) {
    const ada = await l.as('ada'); await ada.getByRole('button', { name: 'Start rental', exact: true }).click(); await ada.getByRole('dialog').getByRole('textbox', { name: /^Bike/ }).fill(`W-${Math.random().toString(36).slice(2, 8)}`); await ada.getByRole('dialog').getByRole('button', { name: 'Start rental', exact: true }).click(); await l.recorded('Started');
    await l.later(2); await l.reload(ada); await ada.getByRole('button', { name: 'Actions', exact: true }).click(); await ada.getByRole('menuitem', { name: 'Return bike' }).click(); await ada.getByRole('dialog').getByRole('button', { name: 'Return bike', exact: true }).click(); await l.recorded('Returned');
}
async function asked(l: Lens) { await returned(l); await l.run('IssueInvoice'); await l.recorded('Issued'); await l.run('effect:collect-payment'); await l.asked('payments', 'Collect a payment'); }

test('ada rents, sam takes it back, the payment service collects', async ({ page, lens: l }) => {
    await page.setViewportSize({ width: 1600, height: 950 }); await page.goto(`${viewer}/#rentals-live`); await page.getByLabel('Speed').selectOption('4'); const cast = page.locator('.cast'), of = (n: string) => page.frameLocator(`iframe[title="The running product, ${n}"]`), bike = `V-${Math.random().toString(36).slice(2, 8)}`;
    await expect(cast.getByRole('button')).toHaveText(['ada', 'ben', 'sam', 'mo', 'Payment service', 'Side by side', 'Own window', 'Reload', 'Play a test of the model']); await cast.getByRole('button', { name: 'sam' }).click(); await cast.getByRole('button', { name: 'Side by side' }).click();
    // each stays who they are, side by side
    await expect(of('ada').locator('.who')).toHaveText('ada'); await expect(of('sam').locator('.who')).toHaveText('sam');
    await of('ada').getByRole('button', { name: 'Start rental', exact: true }).click(); const d = of('ada').getByRole('dialog'); await d.getByRole('textbox', { name: /^Bike/ }).fill(bike); await d.getByRole('button', { name: 'Start rental', exact: true }).click(); await l.recorded('Started'); await l.later(2);
    await of('sam').getByRole('button', { name: 'Menu' }).click(); await of('sam').getByRole('link', { name: 'Station', exact: true }).click(); await of('sam').getByRole('row').filter({ hasText: bike }).getByRole('link', { name: 'ada' }).click();
    await of('sam').getByRole('button', { name: 'Actions' }).click(); await of('sam').getByRole('menuitem', { name: 'Return bike' }).click(); await of('sam').getByRole('dialog').getByRole('button', { name: 'Return bike', exact: true }).click(); await l.recorded('Returned');
    const all = await log(); expect(all.findLast(m => m.t === 'event' && String(m['type']).endsWith('+Returned'))!['who']).toBe('User:sam'); expect(new Set(all.filter(m => m.t === 'act' && m['by']).map(m => m['by']))).toEqual(new Set(['ada', 'sam']));
    await l.run('IssueInvoice'); await l.recorded('Issued'); await l.run('effect:collect-payment'); await l.asked('payments', 'Collect a payment');
    // the call waits for the hand, and says so where it can be answered
    // (sam's page may still read after that, and the picture goes on with it)
    await page.locator('footer ol button', { hasText: 'Collect a payment' }).last().click(); await page.getByRole('button', { name: 'Answer it' }).click(); await expect(cast.getByLabel('1 waiting')).toBeVisible();
    // the newest call: tests before this one have left calls of their own
    const pay = page.locator('.outside > ul > li').first(); await expect(pay).toContainText('amount 6'); await pay.getByRole('button', { name: 'Accepted', exact: true }).click(); await expect(pay).toContainText('Answered “Accepted”');
    await pay.getByRole('button', { name: 'Send “Paid”' }).click(); await l.recorded('Settled'); await expect(pay.locator('.sent li').first()).toContainText('taken');
    await pay.getByRole('button', { name: 'Send “Declined”' }).click(); await l.told('payments', 202); await expect(pay.locator('.sent li.no').first()).toContainText('does not read “payment.failed”');
    const lanes = page.locator('footer ol.lanes'); await expect(lanes.locator('.lane')).toHaveText(['ada', 'sam', 'Payment service', 'Lens', 'Product']); await expect(lanes.locator('.call')).toHaveText(/Collect a payment/); await expect(page.locator('.node.sys')).toContainText('Payment service');
    await expect(page.locator('.agree')).toHaveText('Product and model agree: 5 of 5', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Model test' }).click(); await expect(page.getByLabel('The test')).toHaveValue(/given ReturnBike on rental by sam[^]*then emits Issued \{[^\n]*\} -> invoice\n[^]*PaymentReceived is written by hand; SettleInvoice records the same\.\n {2}given SettleInvoice on invoice at/);
});
test('somebody without the role is refused, and the log says who it was', async ({ lens: l }) => {
    // somebody without the role is refused by the product, and the log says who it was
    const ben = await l.as('ben'), r = await ben.evaluate(async () => (await fetch('/api/invoices', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer dev:ben:rider' }, body: '{"rental":"0193f5a0-0000-7000-8000-000000000009","amount":6}' })).status); expect(r).toBe(403); await l.refused('Auth.Forbidden');
    expect((await log()).findLast(m => m.t === 'response' && m['status'] === 403)!['by']).toBe('ben'); await expect(l.as('eve')).rejects.toThrow('eve is not on the stage: ada, ben, sam, mo are.');
});
test('what was there before the page was opened is not held against the product', async ({ page, lens: l }) => {
    await returned(l); await l.waits('IssueInvoice'); await page.goto(`${viewer}/#rentals-live`); await page.getByLabel('Speed').selectOption('4'); await l.run('IssueInvoice'); await l.recorded('Issued');
    const left = page.locator('.ctl .left'); await expect(left).toHaveText('1 change not compared. IssueInvoice: it follows from something that happened before', { timeout: 15_000 }); await expect(page.locator('.agree')).toHaveCount(0);
    // nothing stays behind for the next test: its "Run all" would take this payment along
    await l.run('effect:collect-payment'); await l.asked('payments', 'Collect a payment'); await l.answer('payments', 'Accepted'); await expect.poll(async () => (await l.waiting()).filter(w => w.reaction === 'effect:collect-payment').length).toBe(0);
});

test('a test does not start while the product waits for somebody outside', async ({ page, lens: l }) => {
    await asked(l);
    await page.goto(`${viewer}/#rentals-live`); await page.getByRole('button', { name: 'Play a test of the model' }).click(); await page.locator('.testlist li button').first().click(); await expect(page.getByRole('alert')).toContainText('still waits for Payment service to answer');
    // the line is cut: the attempt failed, and the work waits to be tried again
    await l.hangUp('payments'); expect((await l.waits('effect:collect-payment')).reaction).toBe('effect:collect-payment');
    // and it is, once its pause is over
    await l.run('effect:collect-payment'); await l.asked('payments', 'Collect a payment'); await l.answer('payments', 'Accepted'); await expect.poll(async () => (await l.waiting()).filter(w => w.reaction === 'effect:collect-payment').length).toBe(0);
});
test('everything else goes on while calls wait', async ({ page, lens: l }) => {
    const calls = async (running: boolean) => (await l.waiting()).filter(w => w.reaction === 'effect:collect-payment' && !!w.running === running).length, bikes = 6;
    for (let n = 0; n < bikes; n++) { await returned(l); await l.run('IssueInvoice'); await l.recorded('Issued'); } await expect.poll(() => calls(false)).toBe(bikes);
    // all are asked for at once: four of the same run, the others wait for room, and "Run all" waits for none of them
    const before = Date.now(); await l.runAll(); expect(Date.now() - before).toBeLessThan(10_000); await expect.poll(() => calls(true)).toBe(4);
    // another reaction runs meanwhile
    await returned(l); await l.run('IssueInvoice'); await l.recorded('Issued');
    await page.goto(`${viewer}/#rentals-live`); const more = page.locator('.tray li').filter({ hasText: 'as soon as there is room beside the running ones' }); await expect(more).toHaveCount(2); expect(await calls(true)).toBe(4);
    // one is answered: the next gets its place
    await l.answer('payments', 'Accepted'); await expect(more).toHaveCount(1); await expect.poll(() => calls(true)).toBe(4);
    for (let n = 1; n < bikes; n++) await l.answer('payments', 'Accepted'); await expect.poll(() => calls(true)).toBe(0); expect(await calls(false)).toBe(1);
});
test('what happens to an invoice from before is said in the recording, not left out', async ({ page, lens: l }) => {
    await asked(l); await l.answer('payments', 'Accepted'); await page.goto(`${viewer}/#rentals-live`); await page.getByRole('button', { name: 'Clear' }).click(); await page.locator('.cast').getByRole('button', { name: 'Payment service' }).click();
    await page.locator('.outside > ul > li').first().getByRole('button', { name: 'Send “Paid”' }).click(); await l.recorded('Settled');
    await page.getByRole('button', { name: 'Model test' }).click(); await expect(page.getByLabel('The test')).toHaveValue(/PaymentReceived is written by hand; SettleInvoice records the same, on an Invoice that no step of this test created\.\n/);
});
test('a page says only what a page can say, and only on this machine', async ({ request, lens: l }) => {
    const at = (host: string, path: string, data: object) => request.post(`http://127.0.0.1:${port}${path}`, { headers: { host, 'content-type': 'application/json' }, data }), before = (await log()).at(-1)!.n;
    expect((await at(`ada.lens.localhost:${port}`, '/__lens/ui', { t: 'event', type: 'X', by: 'sam' })).status()).toBe(204); expect((await at(`ada.lens.localhost:${port}`, '/__lens/ui', { t: 'act', name: 'from ada', by: 'sam' })).status()).toBe(204); expect((await at(`eve.lens.localhost:${port}`, '/__lens/ui', { t: 'act', name: 'from nobody', by: 'sam' })).status()).toBe(204);
    const told = (await log()).filter(m => m.n > before); expect(told.filter(m => m.t === 'event')).toEqual([]); expect(told.filter(m => m.t === 'act').map(m => [m['name'], m['by']])).toEqual([['from ada', 'ada'], ['from nobody', undefined]]);
    for (const host of ['ada.lens.localhost.evil.example', 'lens.example', 'ada.localhost']) expect((await at(host, '/__lens/ui', { t: 'act' })).status(), host).toBe(421);
});
