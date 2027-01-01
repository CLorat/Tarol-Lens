// Plans and places in the lens' own forms and on the product's own pages: a plan is a name for each sheet, a place is pointed at, a row is chosen.
import { deflateSync, crc32 } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from 'playwright/test';
import { browserTest, Reader } from '../app/src/live';
import { Graph, type Project } from '../app/src/model';
import { routesOf } from '../server/project';
import { test, expect } from './lens';
const lens = process.env['LENS'] ?? 'http://127.0.0.1:4800', as = { authorization: 'Bearer dev:sam:staff' };
interface Msg { t: string; type?: string; stream?: string; data?: any; what?: string; name?: string; spot?: number[]; value?: string; times?: number }
const log = async () => await (await fetch(`${lens}/log`)).json() as Msg[];
/** A grey picture of this many points. */
const png = (w: number, h: number) => { const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]); }, head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc(h * (w + 1), 200))), chunk('IEND', Buffer.alloc(0))]); };

/** A station with a pump and, when asked for, a plan of one sheet. */
async function station(request: APIRequestContext, name: string, drawn = true) {
    const post = async (path: string, data: object) => { const r = await request.post(`/api${path}`, { headers: as, data }); expect(r.ok(), await r.text()).toBe(true); return (await r.json()).id as string; };
    const id = await post('/stations', { name }), area = await post('/areas', { name: `${name} yard`, station: id }), pump = await post('/pumps', { name: `${name} pump`, area }), sheet = randomUUID();
    if (drawn) { const up = await request.post(`/api/stations/${id}/plan/pictures`, { headers: { ...as, 'content-type': 'image/png' }, data: png(400, 300) }); expect((await request.put(`/api/stations/${id}/plan`, { headers: as, data: { plan: { sheets: [{ id: sheet, name: 'Ground', picture: { id: (await up.json()).file.id } }] } } })).status()).toBe(204); }
    return { id, area, pump, sheet, place: (x: number, y: number) => request.put(`/api/pumps/${pump}/place`, { headers: as, data: { place: { of: id, kind: 'Station', sheet, x, y } } }), off: () => request.delete(`/api/pumps/${pump}/place`, { headers: as }) };
}

test('a plan is drawn, and things are placed on it and taken off, in the model’s own play', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 950 }); await page.goto(`${lens}/#rentals-play`); await page.getByLabel('Test', { exact: true }).selectOption({ label: 'Start from nothing' });
    const turn = page.locator('.turn'), does = async (command: string) => { await turn.getByRole('button', { name: command, exact: true }).click(); }, done = async () => { await turn.getByRole('button', { name: 'Do it' }).click(); }, verdict = page.locator('.verdict'), happened = page.locator('.happened li').first();
    await turn.getByLabel('You are').fill('sam'); await turn.getByLabel('Role').selectOption('Rentals.StationStaff'); const makes = async (command: string, values: Record<string, string>) => { await does(command); for (const [k, v] of Object.entries(values)) await turn.getByLabel(k).fill(v); await done(); await expect(verdict).toContainText('Allowed'); };
    await makes('ListBikeModel', { name: 'Long' }); await does('DrawBikeModel'); const drawings = turn.getByRole('textbox', { name: /^drawings/ }); await expect(turn.getByText(/Each line is a sheet/)).toBeVisible(); await drawings.fill('Left side\nleft side'); await done(); await expect(verdict).toContainText('Two sheets have the same name');
    await does('DrawBikeModel'); await drawings.fill('Left side\nRight side'); await done(); await expect(page.locator('.rules')).toContainText('drawings holds what drawings allows'); await expect(happened).toContainText('2 sheets: Left side, Right side'); await expect(happened).not.toContainText('{');
    await does('DrawBikeModel'); await expect(drawings).toHaveValue('Left side\nRight side'); await done(); await expect(verdict).toContainText('Nothing to do');
    // a dent with a place, and one without
    await turn.getByLabel('with').selectOption({ label: 'something new' }); await turn.getByRole('button', { name: /^\d+ more$/ }).click(); await makes('BuyCargoBike', { code: 'C-1' }); await does('NoteDent'); await turn.getByLabel('what').fill('Scratch'); const which = turn.getByLabel('On which sheet'); await which.selectOption({ label: 'Right side' }); await turn.getByRole('spinbutton', { name: '% from the left' }).fill('25'); await turn.getByRole('spinbutton', { name: '% from the top' }).fill('50'); await done(); await expect(happened).toContainText('on “Right side”, 25 % from the left, 50 % from the top');
    await does('NoteDent'); await turn.getByLabel('what').fill('Bump'); await expect(which).toHaveValue(''); await done(); await expect(verdict).toContainText('Allowed');
    // a command on a row: the row is chosen, its place is the one it has
    await does('PlaceDent'); const row = turn.getByLabel(/^dent/); await expect(turn.getByRole('spinbutton', { name: '% from the left' })).toHaveValue('25'); await row.selectOption({ label: 'Bump' }); await expect(which).toHaveValue(''); await which.selectOption({ label: 'Left side' });
    const sheet = turn.getByRole('button', { name: 'Place on Left side' }), box = (await sheet.boundingBox())!; await sheet.click({ position: { x: box.width * .75, y: box.height * .25 } }); await expect(turn.getByRole('spinbutton', { name: '% from the left' })).toHaveValue(/^7[456]/); const bump = await row.inputValue(); await done(); await expect(happened).toContainText(/on “Left side”, 7[456](\.\d)? % from the left/);
    await does('TakeDentOff'); await row.selectOption(bump); await done(); await expect(happened).toContainText('on no plan'); await does('TakeDentOff'); await row.selectOption(bump); await done(); await expect(verdict).toContainText('Nothing to do');
});
test('a place that was recorded is read as words, and fired as another one or as none; a click beside the form keeps it', async ({ page, lens: l }) => {
    await page.setViewportSize({ width: 1500, height: 950 }); await page.goto(`${lens}/#rentals-live`); await expect(page.locator('.bar .clock')).toBeVisible(); await page.getByLabel('Speed').selectOption('4'); const north = await station(page.request, 'North'); expect((await north.place(2500, 3750)).status()).toBe(204); await l.recorded('Placed');
    const event = page.locator('.live ol button', { hasText: new RegExp(`Placed.*…${north.pump.slice(-6)}`) }), fired = async () => (await log()).findLast(m => m.t === 'fire')?.data?.place; await expect(event).toBeVisible({ timeout: 15_000 }); await event.click(); await expect(page.locator('.easel')).toContainText('on “Ground”, 25 % from the left, 50 % from the top');
    const open = async () => { await page.getByRole('button', { name: 'As if …' }).click(); }, form = page.locator('.fire'), fire = page.getByRole('button', { name: 'Fire', exact: true }); await open(); await expect(form.getByLabel('On which sheet').locator('option:checked')).toHaveText('Ground'); await form.getByLabel('% from the left').fill('90');
    // what was changed stays there until somebody closes it
    await page.locator('.bar .clock').click(); await page.mouse.click(5, 940); await expect(form.getByLabel('% from the left')).toHaveValue('90'); await fire.click(); await expect.poll(fired).toEqual({ of: north.id, kind: 'Station', sheet: north.sheet, x: 9000, y: 3750 });
    await event.click(); await open(); await form.getByLabel('On which sheet').selectOption({ label: 'on no plan' }); await fire.click(); await expect.poll(fired).toBe(null);
    await page.getByRole('button', { name: 'Model test' }).click(); const name = page.getByLabel('Name', { exact: true }); await name.fill('PumpOnItsPlan'); await page.mouse.click(5, 940); await page.keyboard.press('Escape'); await expect(name).toHaveValue('PumpOnItsPlan');
});
test('a person places a pump on the product’s own plan, and the recorded browser test does it again', async ({ request, lens: l }) => {
    const east = await station(request, 'East'); await l.recorded('Drawn'); const from = (await log()).length, sam = await l.as('sam', { width: 1100, height: 900 }); sam.setDefaultTimeout(8000);
    await sam.getByRole('link', { name: 'Stations' }).click(); await sam.getByRole('link', { name: 'East', exact: true }).click(); await sam.getByText('Not placed yet').click(); await sam.getByRole('button', { name: 'Place East pump' }).click();
    const plan = sam.getByRole('application'); await expect(plan).toBeVisible(); const box = (await plan.boundingBox())!; await plan.press('ArrowRight'); await plan.press('ArrowRight'); await plan.click({ position: { x: Math.round(box.width / 4), y: Math.round(box.height / 2) } }); await l.recorded('Placed');
    const placed = async () => (await log()).filter(m => m.t === 'event' && m.type?.endsWith('Pump+Placed') && m.stream === east.pump).map(m => m.data.place), [first] = await placed(); expect(Math.abs(first.x - 2500)).toBeLessThan(600); await sam.getByRole('button', { name: 'Done' }).click();
    const acts = async () => (await log()).slice(from).filter(m => m.t === 'act').map(m => [m.what, m.spot ?? m.value, m.times]); await expect.poll(acts).toContainEqual(['key', 'ArrowRight', 2]); expect(await acts()).toContainEqual(['point', [Math.round(box.width / 4), Math.round(box.height / 2)], undefined]);
    const project = await (await fetch(`${lens}/data/rentals.json`)).json() as Project, reader = new Reader(new Graph(project), routesOf(project.model)); for (const m of (await log()).slice(from)) reader.add(m as never); const text = browserTest(reader.steps.sort((a, b) => a.when - b.when));
    expect(text).toMatch(/getByRole\("application", \{ name: "[^"]+", exact: true \}\)\.click\(\{ position: \{ x: \d+, y: \d+ \} \}\)/); expect(text).toContain('for (let n = 0; n < 2; n++) await'); expect((await east.off()).status()).toBe(204); await l.recorded('Placed');
    await new (Object.getPrototypeOf(async () => { /* only its constructor */ }).constructor)('lens', text.slice(text.indexOf('=> {\n') + 5, text.lastIndexOf('});')))(l); expect((await placed()).at(-1)).toEqual(first);
    // dragging is no click, and what can't be done again is said
    expect((await east.off()).status()).toBe(204); await l.recorded('Placed'); const moved = (await log()).length, again = await l.as('sam', { width: 1100, height: 900 }); again.setDefaultTimeout(8000); await again.goto(again.url().replace(/#.*$/, '') + `#/stations/${east.id}`); await again.getByText('Not placed yet').click(); await again.getByRole('button', { name: 'Place East pump' }).click(); await again.getByRole('application').hover(); await again.mouse.down(); await again.mouse.move(700, 500, { steps: 5 }); await again.mouse.up(); await again.mouse.wheel(0, -200);
    await expect.poll(async () => (await log()).slice(moved).filter(m => m.t === 'act').map(m => m.what)).toEqual(['click', 'click', 'moves']);
});
