// A formatted text in the lens' own forms: written as plain paragraphs, and read as words wherever it was recorded.
import { test, expect } from './lens';
const lens = process.env['LENS'] ?? 'http://127.0.0.1:4800';

test('a text is written in the model’s own play, line by line, and goes on from the one that is there', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 950 }); await page.goto(`${lens}/#rentals-play`); await page.getByLabel('Test', { exact: true }).selectOption({ label: 'Start from nothing' });
    const turn = page.locator('.turn'), does = async (command: string) => { await turn.getByRole('button', { name: command }).click(); }, done = async () => { await turn.getByRole('button', { name: 'Do it' }).click(); };
    await turn.getByLabel('You are').fill('mo'); await turn.getByLabel('Role').selectOption('Rentals.Mechanic'); await does('AddRepairGuide'); await turn.getByLabel('title').fill('Change a tube'); await done(); await expect(page.locator('.verdict')).toContainText('Allowed');
    await does('WriteRepairGuide'); const text = turn.getByRole('textbox', { name: /^text/ }), from = turn.getByLabel(/^startedFrom/); await expect(turn.getByText('Each line is a paragraph. On the product it may have headings 1 to 2, lists, pictures, bold, italic, links to guide too.')).toBeVisible(); await expect(from).toHaveValue('81643a8cb1b8d458');
    await text.fill('Take the wheel off.\n\nLift the tyre.'); await done(); await expect(page.locator('.rules')).toContainText('text holds what text allows'); await expect(page.locator('.verdict')).toContainText('Allowed');
    const written = page.locator('.happened li').first(); await expect(written).toContainText('TextWritten'); await expect(written).toContainText('Take the wheel off.'); await expect(written).not.toContainText('{'); await expect(written).not.toContainText('parts');
    // the same lines are the same text: nothing to do. Another mark is somebody else's
    await does('WriteRepairGuide'); await expect(text).toHaveValue('Take the wheel off.\nLift the tyre.'); await done(); await expect(page.locator('.verdict')).toContainText('Nothing to do');
    await does('WriteRepairGuide'); await text.fill('Lift the tyre.'); await from.fill('81643a8cb1b8d458'); await done(); await expect(page.locator('.verdict')).toContainText('Refused'); await expect(page.locator('.verdict')).toContainText('has saved the text meanwhile');
    await does('WriteRepairGuide'); await text.fill('x'.repeat(5001)); await done(); await expect(page.locator('.verdict')).toContainText('The text is longer than its field allows');
});
test('a text that was recorded is read as words, and fired as another one', async ({ page, lens: l }) => {
    const as = { authorization: 'Bearer dev:mo:mechanic' }, post = async (path: string, data: object) => { const r = await page.request.post(`/api${path}`, { headers: as, data }); expect(r.ok(), await r.text()).toBe(true); return r; };
    await page.setViewportSize({ width: 1500, height: 950 }); await page.goto(`${lens}/#rentals-live`); await expect(page.locator('.bar .clock')).toBeVisible(); await page.getByLabel('Speed').selectOption('4');
    await post('/repair-guides', { title: 'Change a tube' }); await l.recorded('Added'); const log = await (await fetch(`${lens}/log`)).json() as { t: string; type?: string; stream?: string }[], id = log.findLast(m => m.t === 'event' && m.type?.endsWith('RepairGuide+Added'))!.stream!;
    await post(`/repair-guides/${id}/write-repair-guide`, { text: { v: 1, parts: [{ id: 'aaaaaa', kind: 'number', level: 1, runs: [{ text: 'Take the ' }, { text: 'wheel', bold: true }, { text: ' off.' }] }] }, startedFrom: '81643a8cb1b8d458' }); await l.recorded('TextWritten');
    const event = page.locator('.live ol button', { hasText: 'TextWritten' }).last(); await expect(event).toBeVisible({ timeout: 15_000 }); await event.click(); await expect(page.locator('.easel')).toContainText('1. Take the wheel off.');
    await page.getByRole('button', { name: 'As if …' }).click(); const field = page.locator('.fire').getByRole('textbox'); await expect(field).toHaveValue('1. Take the wheel off.'); await expect(page.locator('.fire')).toContainText('It stays as it is, unless you write here');
    await field.fill('Put it on.\nPump it up.'); await page.getByRole('button', { name: 'Fire', exact: true }).click();
    await expect.poll(async () => (await (await fetch(`${lens}/log`)).json() as { t: string; data?: { text: unknown } }[]).findLast(m => m.t === 'fire')?.data?.text).toMatchObject({ v: 1, parts: [{ kind: 'paragraph', runs: [{ text: 'Put it on.' }] }, { kind: 'paragraph', runs: [{ text: 'Pump it up.' }] }] });
});
