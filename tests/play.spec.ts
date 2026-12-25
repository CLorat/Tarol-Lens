// The model's tests play on the running product, and are watched doing it.
import { test, expect } from './lens';
const lens = process.env['LENS'] ?? 'http://127.0.0.1:4800', host = process.env['HOST_URL'] ?? 'http://127.0.0.1:5090';
const row = (name: string) => `.testlist li:has(b:text-is("${name}")) button`;

test('a test plays step by step beside the product, and leaves its world for the hand', async ({ page, lens: l }) => {
    await page.setViewportSize({ width: 1400, height: 850 }); await page.goto(`${lens}/#rentals-live`); await page.getByRole('button', { name: 'Play a test of the model' }).click();
    await page.getByLabel('Speed').selectOption('4'); await page.getByLabel('Find a test').fill('returning issues'); await page.locator(row('returning issues the invoice')).click();
    const lines = page.locator('.playing li'); await expect(lines).toHaveCount(5); await expect(page.locator('.playing em')).toHaveText('passed', { timeout: 25_000 }); await expect(page.locator('.playing li.ok')).toHaveCount(5);
    // the product's own page shows the test's rental, at the test's time, to the test's rider
    const product = page.frameLocator('iframe'); await expect(product.getByRole('heading', { name: 'B-4' })).toBeVisible(); await expect(product.locator('.who')).toHaveText('rita'); await expect(product.getByText('Returned', { exact: true }).first()).toBeVisible();
    await expect(page.locator('.bar .clock')).toContainText('2 Nov, 10:30');
    // it goes on by hand: the timer that waits is the test's
    await expect(page.locator('.tray li')).toHaveCount(1); await page.getByRole('button', { name: /To the next timer/ }).click(); await page.getByRole('button', { name: 'Run MarkRentalOverdue' }).click(); await expect(page.locator('.tray li')).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to the product' }).click(); await expect(page.locator('.playing')).toHaveCount(0); await expect(product.getByRole('heading', { name: /^My rentals/ })).toBeVisible(); await expect(page.locator('.bar .clock')).not.toContainText('Nov');
});
test('what a test does stays in its own world', async ({ page, lens: l }) => {
    const bikes = async () => ((await (await page.request.get('/api/station-rentals?limit=200', { headers: { authorization: 'Bearer dev:sam:staff' } })).json()) as { items: { bike: string }[] }).items.map(x => x.bike).sort();
    const before = await bikes(), clock = async () => ((await (await fetch(`${lens}/log`)).json()) as { t: string; clock?: { now: string } }[]).findLast(m => m.t === 'state')!.clock!.now, then = await clock();
    const tell = async (path: string, body = {}) => (await fetch(lens + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as Promise<{ ok: boolean; more?: boolean; why?: string }>;
    expect(await tell('/play', { context: 'Rentals', test: 'BikeOutOnce' })).toEqual({ ok: true }); while ((await tell('/play/step')).more) { /* next */ }
    await tell('/play/end'); expect(await bikes()).toEqual(before); expect(await clock()).toBe(then);
    expect(await tell('/play', { context: 'Rentals', test: 'NoSuchTest' })).toMatchObject({ ok: false });
});
test('all tests play, and the page says which could not', async ({ page, lens: l }) => {
    await page.goto(`${lens}/#rentals-live`); await page.getByRole('button', { name: 'Play a test of the model' }).click(); await page.getByRole('button', { name: 'Play all' }).click();
    await expect(page.getByRole('button', { name: /^3[58] passed$/ })).toBeVisible({ timeout: 30_000 }); await page.getByRole('button', { name: '4 not playable' }).click(); await expect(page.locator('.testlist li')).toHaveCount(4); await expect(page.locator('.testlist')).toContainText('only the .NET test does');
});
test('only the lens names people', async ({ request, lens: l }) => {
    const as = (key: string) => ({ 'tarol-lens-person': Buffer.from(JSON.stringify({ user: 'mallory', roles: ['staff'], tenant: '3f1c0f4e-0000-4000-8000-000000000001', key })).toString('base64') });
    for (const url of [host, 'http://127.0.0.1:4801/api']) for (const key of ['', 'guess', 'A'.repeat(43)]) expect((await request.get(`${url}/invoices`, { headers: as(key) })).status(), `${url} with the key “${key}”`).toBe(401);
    // a page on another name that points to this machine is not answered (DNS rebinding), nor one that can't send JSON
    expect((await request.get(`${lens}/log`, { headers: { host: 'evil.example:4800' } })).status()).toBe(421); expect((await request.post(`${lens}/ask`, { headers: { 'content-type': 'text/plain' }, data: '{"what":"clock","run":true}' })).status()).toBe(415);
    for (const path of ['control', 'stream', 'log']) expect((await request.get(`${lens}/${path}`, { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' } })).status(), path).toBe(403);
});
