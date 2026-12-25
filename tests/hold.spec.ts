// The lens holds the host's time, workers and lists: nothing happens until it is let.
import { test, expect, type Lens } from './lens';
import type { Page } from 'playwright/test';
const invoices = async (page: Page, bike: string) => { const r = await page.request.get('/api/invoices', { headers: { authorization: 'Bearer dev:sam:staff' } }); return ((await r.json()).items as { rentalBike: string }[]).filter(i => i.rentalBike === bike).length; };
const start = async (page: Page, lens: Lens, bike: string) => {
    await page.goto('/?as=ada:rider#/rentals'); await page.getByRole('button', { name: 'Start rental', exact: true }).click(); const d = page.getByRole('dialog', { name: 'Start rental' });
    await d.getByRole('textbox', { name: /^Bike/ }).fill(bike); await d.getByRole('button', { name: 'Start rental', exact: true }).click(); await lens.recorded('Started');
    // the host's answer takes the page to the new rental: who goes elsewhere before that is taken there all the same
    await expect(page).toHaveURL(/#\/rentals\/[0-9a-f-]{36}$/);
};
const giveBack = async (page: Page, lens: Lens) => {
    await lens.reload(page); await page.getByRole('button', { name: 'Actions', exact: true }).click(); await page.getByRole('menuitem', { name: 'Return bike', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Return bike', exact: true }).click(); await lens.recorded('Returned');
};
const bike = () => `H-${Math.random().toString(36).slice(2, 8)}`;

test('a timer waits for its time, and then for a click', async ({ page, lens }) => {
    await start(page, lens, bike()); const w = await lens.waits('MarkRentalOverdue');
    expect(await lens.ask({ what: 'run', event: w.id, reaction: w.reaction })).toMatchObject({ ok: false, why: expect.stringContaining('is due at') });
    await lens.later(25); await page.waitForTimeout(1200); // longer than the worker needs to find it by itself
    expect((await lens.waiting()).map(x => x.reaction)).toContain('MarkRentalOverdue');
    await lens.run('MarkRentalOverdue'); await lens.recorded('MarkedOverdue'); await expect.poll(() => lens.waiting()).toEqual([]);
});
test('time stands still, and never goes back', async ({ page, lens }) => {
    const b = bike(); await start(page, lens, b); await page.waitForTimeout(300); const first = await lens.waits('MarkRentalOverdue');
    await start(page, lens, bike()); await expect.poll(async () => (await lens.waiting()).length).toBe(2);
    expect((await lens.waiting()).map(w => w.dueAt)).toEqual([first.dueAt, first.dueAt]);
    expect(await lens.ask({ what: 'time', ms: -1000 })).toMatchObject({ ok: false, why: 'Time never goes back.' });
});
test('an event delivered twice is billed once, an invented one is billed', async ({ page, lens }) => {
    const b = bike(); await start(page, lens, b); await lens.later(2); await giveBack(page, lens); await lens.waits('IssueInvoice'); expect(await invoices(page, b)).toBe(0);
    await lens.run('IssueInvoice'); await lens.recorded('Issued'); await expect.poll(() => invoices(page, b)).toBe(1);
    await lens.again('Returned'); await lens.answered('IssueInvoice', 'replayed'); await page.waitForTimeout(500); expect(await invoices(page, b)).toBe(1);
    await lens.asIf('Returned', { amountDue: 500 }); await lens.recorded('Issued'); await expect.poll(() => invoices(page, b)).toBe(2);
});
test('lists that stand still show what they knew', async ({ page, lens }) => {
    const b = bike(); await start(page, lens, b); await lens.later(2); await giveBack(page, lens); await lens.holdLists(true);
    await lens.run('IssueInvoice'); await lens.recorded('Issued'); await page.waitForTimeout(700); expect(await invoices(page, b)).toBe(0);
    await lens.updateLists(); await expect.poll(() => invoices(page, b)).toBe(1);
});
test('workers that are let run do it by themselves', async ({ page, lens }) => {
    await lens.always('payments', 'Accepted'); await lens.holdWork(false); await start(page, lens, bike()); await lens.later(2); await giveBack(page, lens); await lens.recorded('Issued');
    await lens.later(25); await expect.poll(async () => (await lens.waiting()).length).toBe(0); // the timer finds the bike back and changes nothing
});
test('all that is due, and what follows', async ({ page, lens }) => {
    await lens.always('payments', 'Accepted'); const b = bike(); await start(page, lens, b); await lens.later(2); await giveBack(page, lens); await lens.later(25); await lens.runAll();
    expect(await lens.waiting()).toEqual([]); await expect.poll(() => invoices(page, b)).toBe(1);
});
