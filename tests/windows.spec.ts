// Parts of the stage in browser windows of their own, which are real ones here, and the dividers between those that stay.
import { test, expect, type Lens } from './lens';
import type { Locator, Page } from 'playwright/test';
const lens = process.env['LENS'] ?? 'http://127.0.0.1:4800', viewer = `${lens.replace('127.0.0.1', 'lens.localhost')}/#rentals-live`;
const log = async () => (await (await fetch(`${lens}/log`)).json()) as { t: string; [k: string]: any }[];
test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1600, height: 950 }); await page.goto(viewer); await page.getByLabel('Speed').selectOption('4'); });
const opened = async (page: Page, by: Locator) => (await Promise.all([page.context().waitForEvent('page'), by.click()]))[0];
const people = (page: Page) => page.getByRole('navigation', { name: 'On the stage' }), windows = (page: Page) => page.getByRole('navigation', { name: 'In windows of their own' });
const out = (page: Page, part: 'Picture' | 'Waiting work' | 'Timeline') => opened(page, part === 'Timeline' ? page.getByRole('button', { name: part, exact: true }) : page.getByRole('button', { name: `${part} in a window of its own` }));
const pane = (page: Page, who: string) => page.locator(`iframe[title="The running product, ${who}"]`);
async function rent(product: { getByRole: Page['getByRole'] }, l: Lens) { await product.getByRole('button', { name: 'Start rental', exact: true }).click(); const d = product.getByRole('dialog'); await d.getByRole('textbox', { name: /^Bike/ }).fill(`X-${Math.random().toString(36).slice(2, 8)}`); await d.getByRole('button', { name: 'Start rental', exact: true }).click(); await l.recorded('Started'); }

test('a person goes on in a window of their own where the pane was, and the other way round', async ({ page, lens: l }) => {
    await people(page).getByRole('button', { name: 'sam' }).click(); await people(page).getByRole('button', { name: 'ada' }).click(); await rent(pane(page, 'ada').contentFrame(), l); await expect(pane(page, 'ada').contentFrame().getByRole('button', { name: 'Actions', exact: true })).toBeVisible();
    await page.waitForTimeout(600); // the page says twice a second where it is
    const w = await opened(page, page.getByRole('button', { name: 'Own window' })); expect(w.url()).toMatch(/^http:\/\/ada\.lens\.localhost:.*#\/rentals\/[0-9a-f-]{36}$/); await expect(w.locator('.who')).toHaveText('ada');
    // nobody is twice on the stage: sam's page is in front now
    await expect(pane(page, 'ada')).toHaveCount(0); await expect(pane(page, 'sam')).toBeVisible(); await expect(windows(page).locator('span')).toHaveText('ada✕');
    // what is done there is ada's, and counts like before
    await w.getByRole('link', { name: 'My rentals' }).click(); await rent(w, l); await expect(w).toHaveURL(/#\/rentals\/[0-9a-f-]{36}$/); expect((await log()).findLast(m => m.t === 'act')!['by']).toBe('ada'); await expect(page.locator('footer ol .event').first()).toContainText('Started');
    await w.waitForTimeout(1100); const at = new URL(w.url()).hash; await w.close(); await expect(windows(page)).toHaveCount(0); await people(page).getByRole('button', { name: 'ada' }).click(); await expect(pane(page, 'ada')).toBeVisible(); expect(await pane(page, 'ada').getAttribute('src')).toContain(at);
});

test('the parts of the lens work in windows of their own, and what stays gets the space', async ({ page, lens: l }) => {
    const width = async (of: Locator) => (await of.boundingBox())!.width, ada = pane(page, 'ada'); await rent(ada.contentFrame(), l); await l.later(2); const before = await width(ada);
    const picture = await out(page, 'Picture'); await expect(picture).toHaveTitle('Picture · Tarol Lens'); await expect(picture.locator('.node').first()).toBeVisible(); await expect(page.locator('.node')).toHaveCount(0); expect(await width(ada)).toBeGreaterThan(before + 200);
    // what is picked there is told there, and the picture sees the size of its own window
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible(); /* it has shown everything, and rests at what waits */ await picture.getByRole('button', { name: 'Fit' }).click(); await picture.locator('.node').filter({ hasText: 'StartRental' }).first().click(); await expect(picture.locator('.inspector h2')).toHaveText('StartRental'); await expect(page.locator('.inspector')).toHaveCount(0); await picture.getByRole('button', { name: 'Close details' }).click();
    await picture.setViewportSize({ width: 700, height: 500 }); const eye = picture.locator('.mini .eye'); await expect.poll(async () => (Number(await eye.getAttribute('width')) / Number(await eye.getAttribute('height'))).toFixed(2), { message: 'the small map shows how much of the picture its window shows' }).toBe('1.40'); await expect(async () => { await picture.getByRole('button', { name: 'Fit' }).click(); for (const n of await picture.locator('.node').all()) { const b = (await n.boundingBox())!; expect(b.x + b.width).toBeLessThanOrEqual(701); } }).toPass({ timeout: 10_000 });
    const waiting = await out(page, 'Waiting work'); expect(await width(ada)).toBeGreaterThan(1550); await expect(page.locator('.host')).toBeVisible();
    const line = await out(page, 'Timeline'), cards = await line.locator('ol li:not(.sep) button').all(), tops = await Promise.all(cards.slice(0, 3).map(async c => (await c.boundingBox())!)); await expect(page.locator('footer ol')).toHaveCount(0); expect(new Set(tops.map(b => Math.round(b.y))).size).toBe(1); expect(tops[0]!.height).toBeLessThan(60);
    // the test of the model is written where its button is, and the picture stays where it is
    await page.getByRole('button', { name: 'Model test' }).click(); await expect(page.getByLabel('The test')).toBeVisible(); await expect(picture.locator('.node').first()).toBeVisible(); await page.getByRole('button', { name: 'Model test' }).click();
    // work let go in the window of the waiting work is done
    await ada.contentFrame().getByRole('button', { name: 'Actions', exact: true }).click(); await ada.contentFrame().getByRole('menuitem', { name: 'Return bike' }).click(); await ada.contentFrame().getByRole('dialog').getByRole('button', { name: 'Return bike', exact: true }).click(); await l.recorded('Returned');
    await l.waits('IssueInvoice'); await waiting.getByRole('button', { name: 'Run IssueInvoice', disabled: false }).first().click(); await l.recorded('Issued'); await expect(line.locator('ol')).toContainText('Issued');
    // the payment service answers from its own
    await people(page).getByRole('button', { name: 'Payment service' }).click(); const pays = await opened(page, page.getByRole('button', { name: 'Own window' })); await l.run('effect:collect-payment'); await l.asked('payments', 'Collect a payment'); await pays.locator('.outside > ul > li').first().getByRole('button', { name: 'Accepted', exact: true }).click(); await expect(pays.locator('.outside > ul > li').first()).toContainText('Answered “Accepted”');
    // everything is out: the main window says what is where
    await opened(page, page.getByRole('button', { name: 'Own window' })); await expect(page.locator('.split').first()).toBeHidden(); await expect(windows(page).locator('span')).toHaveText(['ada✕', 'Picture✕', 'Waiting✕', 'Timeline✕', 'Payment service✕']);
    for (const p of ['ada', 'Picture', 'Waiting', 'Timeline', 'Payment service']) await windows(page).getByRole('button', { name: `Bring back: ${p}` }).click();
    await expect(windows(page)).toHaveCount(0); for (const x of [page.locator('.node').first(), page.locator('.tray'), page.locator('footer ol'), page.locator('.outside')]) await expect(x).toBeVisible(); expect(page.context().pages()).toHaveLength(1);
});

test('the windows stay while the main window shows the map', async ({ page, lens: l }) => {
    // other tests left work behind: it is counted
    await expect(page.locator('.tray header span')).toBeVisible(); const waiting = await out(page, 'Waiting work'), work = waiting.locator('.tray li'), before = await work.count(); await page.getByRole('button', { name: 'Map', exact: true }).click(); await expect(page.locator('.canvas')).toBeVisible(); await rent(await l.as('ben'), l); await expect(work).toHaveCount(before + 1);
    await page.getByRole('button', { name: 'Live', exact: true }).click(); await expect(pane(page, 'ada')).toBeVisible(); expect(waiting.isClosed()).toBe(false);
});

test('after a reload the lens knows the windows that are still open, and opens the others again', async ({ page }) => {
    const ada = await opened(page, page.getByRole('button', { name: 'Own window' })); await expect(ada.locator('.who')).toHaveText('ada'); const [picture, waiting] = [await out(page, 'Picture'), await out(page, 'Waiting work')];
    await page.reload(); await expect.poll(() => [picture.isClosed(), waiting.isClosed(), ada.isClosed()]).toEqual([true, true, false]);
    await expect(windows(page).locator('span')).toHaveText('ada✕'); await expect(pane(page, 'ada')).toHaveCount(0);
    // a browser that opens one window for each click: the first opens, the rest is offered again
    await page.evaluate(() => { const real = window.open.bind(window); let left = 0; document.addEventListener('click', () => { left = 1; }, true); window.open = (...a) => left-- > 0 ? real(...a) : null; });
    const first = await opened(page, page.getByRole('button', { name: 'Open my 2 windows again' })); await expect(first).toHaveTitle('Picture · Tarol Lens'); await expect(page.getByRole('alert')).toContainText('often allows one for each click'); await expect(page.locator('.tray')).toBeVisible();
    const second = await opened(page, page.getByRole('button', { name: 'Open my window again' })); await expect(second).toHaveTitle('Waiting · Tarol Lens'); await expect(page.getByRole('alert')).toHaveCount(0); await expect(page.locator('.windows .again')).toHaveCount(0);
    // what was brought back is not offered another time
    for (const p of ['Picture', 'Waiting', 'ada']) await windows(page).getByRole('button', { name: `Bring back: ${p}` }).click(); await page.reload(); await expect(pane(page, 'ada')).toBeVisible(); await expect(page.locator('.windows')).toHaveCount(0);
});

test('a divider moves over the product’s page, and stays where it was put', async ({ page }) => {
    const divider = page.getByRole('separator', { name: 'Size of the product' }), left = page.locator('.product'), width = async () => Math.round((await left.boundingBox())!.width), before = await width(), at = (await divider.boundingBox())!;
    await expect(pane(page, 'ada').contentFrame().locator('.who')).toHaveText('ada'); await page.mouse.move(at.x + 4, at.y + 300); await page.mouse.down(); for (let i = 1; i <= 10; i++) await page.mouse.move(at.x + 4 - 25 * i, at.y + 300); await page.mouse.up();
    expect(await width()).toBeLessThan(before - 230); const moved = await width(); await page.reload(); await expect(left).toBeVisible(); await expect.poll(width).toBe(moved);
    // on a narrow screen they stand below each other
    await page.setViewportSize({ width: 600, height: 900 }); await expect(divider).toHaveAttribute('aria-orientation', 'horizontal'); const [p, b] = [(await left.boundingBox())!, (await page.locator('.behind').boundingBox())!]; expect(p.width).toBe(600); expect(b.y).toBeGreaterThanOrEqual(p.y + p.height);
});
