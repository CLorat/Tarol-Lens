// A text that may be absent, in the lens' own forms: the example has none, so this is the model of tests/sheets.tarol, with a host that only says what one would.
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from 'playwright/test';

const folder = mkdtempSync(join(tmpdir(), 'lens-sheets-')); let lens: ChildProcess, url = '';
test.beforeAll(async () => {
    mkdirSync(join(folder, 'model')); cpSync('tests/sheets.tarol', join(folder, 'model', 'sheets.tarol')); writeFileSync(join(folder, 'tarol.json'), JSON.stringify({ model: 'model' }));
    writeFileSync(join(folder, 'tarol-lens.json'), JSON.stringify({ title: 'Sheets', host: { url: 'http://127.0.0.1:1', run: `node "${resolve('tests/sheets-host.mjs')}"` } }));
    lens = spawn(process.execPath, ['npm/dist/tarol-lens.js', 'live', folder, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] }); let said = '';
    url = await new Promise<string>((ok, no) => { for (const s of [lens.stdout!, lens.stderr!]) s.on('data', d => { said += d; const at = /(http:\/\/\S+)\/#(\S+)-live/.exec(said); if (at) ok(`http://127.0.0.1:${new URL(at[1]!).port}/#${at[2]}`); }); lens.on('exit', () => { no(new Error(said)); }); });
});
test.afterAll(async () => { const over = new Promise(ok => lens.on('exit', ok)); lens.kill(); await over; rmSync(folder, { recursive: true, force: true }); });

test('a text nobody gave is an empty field and is sent as none, in the model’s own play', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 950 }); await page.goto(`${url}-play`); await page.getByLabel('Test', { exact: true }).selectOption({ label: 'Start from nothing' });
    const turn = page.locator('.turn'), does = async (command: string, values: Record<string, string>) => { await turn.getByRole('button', { name: command }).click(); for (const [k, v] of Object.entries(values)) await turn.getByLabel(new RegExp(`^${k}`)).fill(v); await turn.getByRole('button', { name: 'Do it' }).click(); await expect(page.locator('.verdict')).toContainText('Allowed'); };
    await turn.getByLabel('You are').fill('cleo'); await does('StartSheet', { title: 'A' }); await turn.getByRole('button', { name: 'WriteSheet' }).click(); await expect(turn.getByRole('textbox', { name: /^back/ })).toHaveValue(''); await turn.getByRole('button', { name: 'Cancel' }).click();
    await does('WriteSheet', { front: 'One.' }); await expect(page.locator('.happened li', { hasText: /^Written/ })).toHaveText(/^Written\s*Sheet#1\s*front\s*One\.$/);
    // an empty text would be one that is there
    await does('TurnSheet', { words: 'Back.' });
});
test('as if an event had another text: an absent one is an empty field, and an emptied one is none', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 950 }); await page.goto(`${url}-live`); await expect(page.locator('.bar .clock')).toBeVisible();
    const at = Date.now(), stream = '00000000-0000-4000-8000-000000000001', one = { v: 1, parts: [{ id: 'aaaaaa', kind: 'paragraph', runs: [{ text: 'One.' }] }] }, recorded = { t: 'event', at: new Date(at).toISOString(), change: 'one', id: '00000000-0000-4000-8000-000000000002', stream, version: 2, type: 'Sheets.Sheet+Written', data: { front: one, back: null }, who: 'User:cleo', causation: null };
    await page.request.post(`${new URL(url).origin}/probe`, { data: [recorded, { t: 'span', at, ms: 1, span: 'one', trace: 'one', now: recorded.at, loaded: { [stream]: 1 }, tags: { 'tarol.change': 'WriteSheet', 'tarol.outcome': 'committed' } }] });
    const field = (name: string) => page.locator('.fire').getByRole('textbox', { name: new RegExp(`^${name}`) }), open = async () => { await page.locator('.live ol button', { hasText: 'Written' }).last().click(); await page.getByRole('button', { name: 'As if …' }).click(); await expect(field('back')).toHaveValue(''); await expect(page.locator('.fire')).not.toContainText('null'); };
    const fired = async () => { const sent = page.waitForRequest('**/ask'); await page.getByRole('button', { name: 'Fire', exact: true }).click(); return (await sent).postDataJSON().data; };
    await open(); expect(await fired()).toEqual({ front: one, back: null });
    await open(); await field('back').fill('Two.'); expect(await fired()).toMatchObject({ front: one, back: { v: 1, parts: [{ kind: 'paragraph', runs: [{ text: 'Two.' }] }] } });
    await open(); await field('back').fill('Two.'); await field('back').fill(' '); await field('front').fill(''); expect(await fired(), 'one that has to be there is empty').toEqual({ front: { v: 1, parts: [] }, back: null });
});
