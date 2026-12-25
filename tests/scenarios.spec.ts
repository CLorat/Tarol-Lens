// What happened becomes a test of the product's model: corrected, saved, played, red until the product does it. On a copy of the example's model (eng/stage.mjs).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Page } from 'playwright/test';
import { test, expect } from './lens';
const viewer = 'http://lens.localhost:4800', model = 'artifacts/stage/model';
test.skip(!!process.env['LENS'], 'it writes into the model: only on the copy that the tests start themselves');
const outcome = (page: Page) => page.locator('.playing em'), box = (page: Page) => page.getByLabel('The test'), told = (page: Page) => page.locator('.scenario .wrong');
/** Plays a test of the model to its end, in the page. */
async function play(page: Page, find: string) { await page.goto(`${viewer}/#rentals-live`); await page.getByLabel('Speed').selectOption('4'); await page.getByRole('button', { name: 'Play a test of the model' }).click(); await page.getByLabel('Find a test').fill(find); await page.locator('.testlist li button').first().click(); await expect(outcome(page)).toHaveText('passed', { timeout: 20_000 }); }

test('go on from where a test ended, say what should have happened, and play it', async ({ page, lens: _ }) => {
    await page.setViewportSize({ width: 1600, height: 950 }); await play(page, 'bike out once'); const file = `${model}/scenarios/returned-for-nine.tarol`; rmSync(file, { force: true });
    const f = page.frameLocator('iframe[title="The running product"]'); await page.locator('.cast').getByRole('button', { name: 'rita' }).click(); await page.getByRole('button', { name: '+1 h' }).click();
    await f.getByRole('link', { name: 'B-1' }).click(); await f.getByRole('button', { name: 'Actions', exact: true }).click(); await f.getByRole('menuitem', { name: 'Return bike' }).click(); await f.getByRole('dialog').getByRole('button', { name: 'Return bike', exact: true }).click();
    // the beginning is the test's, the end was done by hand
    await expect(page.locator('footer ol')).toContainText('RodeShort'); await expect(page.locator('footer ol li.todo')).toHaveCount(0, { timeout: 15_000 }); await page.getByRole('button', { name: 'Model test' }).click();
    await expect(box(page)).toHaveValue(/test Recorded \{\n {2}from BikeOutOnce\n {2}given ReturnBike on rental by rita at 2026-11-02T11:05\n {2}then emits Returned \{ amountDue <- 3 \}/);
    // a mistake while writing is said, and can't be saved
    await page.getByLabel('Name').fill('ReturnedForNine'); const happened = await box(page).inputValue(); expect(happened).toContain('test ReturnedForNine {'); const save = page.getByRole('button', { name: 'Save in the model' });
    await box(page).fill(happened.replace('amountDue <- 3', 'amountDew <- 9')); await expect(told(page)).toContainText('Returned has no field amountDew'); await expect(save).toBeDisabled(); expect(existsSync(file)).toBe(false);
    await box(page).fill(happened.replace('amountDue <- 3', 'amountDue <- 9')); await save.click(); await expect(page.locator('.scenario')).toContainText('model/scenarios/returned-for-nine.tarol'); expect(readFileSync(file, 'utf8')).toMatch(/^context Rentals\n\n[^]*amountDue <- 9/);
    // the product doesn't do it: red, with both
    await page.getByRole('button', { name: 'Play it' }).click(); await expect(outcome(page)).toHaveText('failed', { timeout: 20_000 }); await expect(page.locator('.playing li.no')).toContainText('Returned.amountDue is 3, the test expects 9');
    // the lines of the test it starts from stand before its own
    await expect(page.locator('.playing li')).toHaveCount(6); await expect(page.locator('.playing li').first()).toContainText('given StartRental { bike <- "B-1" } by rita');
    // and it is among the model's tests from now on
    await page.getByRole('button', { name: 'Back to the product' }).click(); await page.getByRole('button', { name: 'Play a test of the model' }).click(); await page.getByLabel('Find a test').fill('returned for nine'); await expect(page.locator('.testlist li')).toHaveCount(1); await expect(page.locator('.testlist li')).toContainText('Returned.amountDue is 3'); rmSync(file);
});
test('a model that changed since the product started is saved to, but not played', async ({ page, lens: _ }) => {
    await page.setViewportSize({ width: 1600, height: 950 }); await play(page, 'bike out once'); const other = `${model}/context.tarol`, was = readFileSync(other, 'utf8'), file = `${model}/scenarios/late-to-the-party.tarol`; rmSync(file, { force: true });
    try {
        writeFileSync(other, `${was}\nenum Season: Summer en "Summer" de "Sommer"\n`); await page.getByRole('button', { name: 'Model test' }).click(); await page.getByLabel('Name').fill('LateToTheParty'); await page.getByRole('button', { name: 'Save in the model' }).click();
        await expect(page.locator('.scenario')).toContainText('The rest of the model has changed since the product started'); await expect(page.getByRole('button', { name: 'Play it' })).toBeDisabled(); expect(existsSync(file)).toBe(true);
    } finally { writeFileSync(other, was); rmSync(file, { force: true }); }
});
