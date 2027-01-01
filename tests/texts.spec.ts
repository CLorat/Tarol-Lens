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
test('what is typed into an editor of formatted text is an act, as in a field, without what the editor shows between the words', async ({ page }) => {
    await page.goto('/?as=mo:mechanic#/rentals'); await expect(page.getByText('mo', { exact: true })).toBeVisible(); const acts = async () => (await (await fetch(`${lens}/log`)).json() as { t: string; what?: string; name?: string; value?: string; rich?: string }[]).filter(m => m.t === 'act' && m.name === 'Guide').map(m => [m.what, m.value, m.rich]);
    const from = (await acts()).length, since = async () => (await acts()).slice(from);
    await page.evaluate(() => { const e = document.createElement('div'); e.innerHTML = '<div id="editor" contenteditable="true" role="textbox" aria-label="Guide"><p>One.</p></div><button id="other">Other</button>'; document.body.prepend(e); });
    const editor = page.locator('#editor'), leave = () => page.locator('#other').focus(); await editor.focus(); await leave(); await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' Two.'); await leave(); await expect.poll(since).toEqual([['fill', 'One. Two.', 'plain']]);
    // a request the editor makes for itself (a picture) says nothing of the text yet, one that sends the text does
    await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.type('!'); await page.evaluate(async () => { document.querySelector('#editor')!.insertAdjacentHTML('beforeend', '<div contenteditable="false"><button>Cancel</button></div><p><b>Three.</b></p>'); await fetch('/api/repair-guides/none/pictures', { method: 'POST', headers: { 'content-type': 'image/png' }, body: 'x' }); });
    await page.evaluate(() => fetch('/api/repair-guides', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })); await expect.poll(since).toEqual([['fill', 'One. Two.', 'plain'], ['fill', 'One. Two.!\nThree.', 'looks']]);
    // an editor that can't be used while it saves was not emptied
    await editor.focus(); await page.evaluate(() => { document.querySelector('#editor')!.setAttribute('contenteditable', 'false'); return fetch('/api/repair-guides', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); }); await leave(); await page.waitForTimeout(300); expect(await since()).toHaveLength(2);
});
test('a text that a person types into the page’s own editor is recorded as words, with its looks said', async ({ page, lens: l }) => {
    await page.request.post('/api/repair-guides', { headers: { authorization: 'Bearer dev:mo:mechanic' }, data: { title: 'True a wheel' } }); await l.recorded('Added');
    const log = async () => await (await fetch(`${lens}/log`)).json() as { t: string; type?: string; stream?: string; data?: unknown; what?: string; value?: string; rich?: string }[], id = (await log()).findLast(m => m.t === 'event' && m.type?.endsWith('RepairGuide+Added'))!.stream!;
    await page.goto(`/?as=mo:mechanic#/repair-guides/${id}`); await page.getByRole('button', { name: 'Actions', exact: true }).click(); await page.getByRole('menuitem', { name: /^Write/ }).click();
    const dialog = page.getByRole('dialog'), editor = dialog.locator('[contenteditable="true"]').first(); await editor.click(); await page.keyboard.type('Spin it. '); await page.keyboard.press('Control+b'); await page.keyboard.type('Listen.');
    await dialog.getByRole('button', { name: /^Write/ }).click(); await l.recorded('TextWritten');
    expect(JSON.stringify((await log()).findLast(m => m.t === 'event' && m.type?.endsWith('+TextWritten'))!.data)).toContain('"text":"Listen.","bold":true');
    await expect.poll(async () => (await log()).filter(m => m.t === 'act' && m.what === 'fill').map(m => [m.value, m.rich]).at(-1)).toEqual(['Spin it. Listen.', 'looks']);
});
