// Who the host takes a pane's person for, when the product signs everybody in as one: whom the lens names, in the product's own tenant.
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { attached, Running } from '../server/product.ts';
import { Stage } from '../server/stage.ts';
import { freePair } from './ports.ts';

const root = process.cwd(), tenant = '0193f5a0-0000-7000-8000-000000000001', hosts: Running[] = [], stages: Stage[] = [];
/** The example, which takes every request for desk, a mechanic; its own page is not needed, so the host stands in for it. */
async function started(signsIn: boolean, more: Record<string, string> = {}): Promise<Stage> {
    const url = `http://127.0.0.1:${await freePair()}`, port = await freePair(), stage = new Stage({ port, pages: '', agent: '', page: new URL(url), signsIn }); stages.push(stage); await stage.listen();
    const host = new Running('host', 'dotnet demo/Rentals.Live/bin/Debug/net11.0/Rentals.Live.dll --Logging:LogLevel:Default=Warning', root, { ...attached(`${root}/npm/dist/probe/Tarol.Lens.dll`, `http://127.0.0.1:${stage.port}`), ASPNETCORE_URLS: url, DevSignIn__Everybody: 'desk:mechanic', ...more }, false); hosts.push(host);
    await Promise.race([stage.ready(), host.ended.then(() => { throw new Error(host.tail.join('\n')); })]); stage.seat([{ name: 'ada', host: 'ada', roles: ['rider'] }, { name: 'mo', host: 'mo', roles: ['mechanic'] }]); return stage;
}
/** `fresh`: a rental asks for a security key within the last five minutes. `old`: the product's own sign-in also says when it was, long ago. */
let lens: Stage, page: Stage, fresh: Stage, old: Stage;
before(async () => { [lens, page, fresh, old] = await Promise.all([started(false), started(true), started(false, { FreshSignIn: 'true' }), started(false, { FreshSignIn: 'true', DevSignIn__SignedInAt: '1000000000' })]); });
after(() => { for (const x of hosts) x.stop(); for (const x of stages) x.close(); });
/** Starts a rental in this person's pane: what the host answers, and who it says it was. */
async function rents(stage: Stage, pane: string, headers: Record<string, string> = {}) {
    const n = stage.log.at(-1)?.n ?? 0, mark = '----lens', body = `--${mark}\r\ncontent-disposition: form-data; name="input"\r\ncontent-type: application/json\r\n\r\n{"bike":"N-${Math.random().toString(36).slice(2, 8)}"}\r\n--${mark}--\r\n`;
    const status = (await at(stage, pane, 'POST', '/rentals', { 'content-type': `multipart/form-data; boundary=${mark}`, ...headers }, body)).status; if (status !== 201) return { status };
    for (let i = 0; i < 400; i++) { const e = stage.log.find(m => m.n > n && m.t === 'event' && String(m['type']).endsWith('+Started')); if (e) return { status, who: e['who'], tenant: e['tenant'] }; await new Promise(r => setTimeout(r, 20)); }
    throw new Error('Nothing was recorded.');
}
const at = (stage: Stage, pane: string, method: string, path: string, headers: Record<string, string> = {}, body = '') => new Promise<{ status: number; cookie: string }>((ok, no) => {
    request({ host: '127.0.0.1', port: stage.port + 1, method, path, headers: { host: `${pane}.lens.localhost:${stage.port + 1}`, ...headers, 'content-length': Buffer.byteLength(body) } }, r => { r.resume(); ok({ status: r.statusCode!, cookie: (r.headers['set-cookie'] ?? []).map(c => c.split(';')[0]).join('; ') }); }).on('error', no).end(body);
});

test('each pane is its person, with their roles, in the tenant the product gives', async () => {
    assert.deepEqual(await rents(lens, 'ada'), { status: 201, who: 'User:ada', tenant });
    assert.deepEqual(await rents(lens, 'mo'), { status: 403 }); // a mechanic doesn't rent: the model's roles decide
    assert.deepEqual(await rents(lens, 'eve'), { status: 403 }); // nobody on the stage: the product's own desk
});
test('who signed in in a pane stays who they are', async () => {
    assert.deepEqual(await rents(lens, 'mo', { authorization: 'Bearer dev:ben:rider' }), { status: 201, who: 'User:ben', tenant });
    const { status, cookie } = await at(lens, 'mo', 'GET', '/dev/sign-in?as=sue:rider'); assert.equal(status, 200); assert.match(cookie, /^\.AspNetCore\.Cookies=/);
    assert.deepEqual(await rents(lens, 'mo', { cookie }), { status: 201, who: 'User:sue', tenant });
});
test('a page that signs its people in is left alone', async () => {
    assert.deepEqual(await rents(page, 'ada'), { status: 403 }); assert.deepEqual(await rents(page, 'mo', { authorization: 'Bearer dev:ben:rider' }), { status: 201, who: 'User:ben', tenant });
});
test('a page can name nobody by itself', async () => {
    const forged = Buffer.from(JSON.stringify({ user: 'ada', roles: ['rider'], tenant, key: 'guessed' })).toString('base64'); assert.deepEqual(await rents(page, 'mo', { 'tarol-lens-person': forged }), { status: 403 });
});
test('a command that asks for a fresh sign-in takes the people of the lens', async () => {
    assert.deepEqual(await rents(fresh, 'ada'), { status: 201, who: 'User:ada', tenant });
    assert.equal((await fresh.ask({ what: 'time', ms: 3 * 3_600_000 })).ok, true); // the lens moved the host's clock on: they signed in at that time, too
    assert.deepEqual(await rents(fresh, 'ada'), { status: 201, who: 'User:ada', tenant });
    assert.deepEqual(await rents(fresh, 'mo', { authorization: 'Bearer dev:ben:rider' }), { status: 403 }); // signed in by hand, and the product doesn't know when
    const own = Stage.tenant(); fresh.seat([{ name: 'ada', host: 'ada', roles: ['rider'] }], own); // as in a test of the model
    assert.deepEqual(await rents(fresh, 'ada'), { status: 201, who: 'User:ada', tenant: own });
});
test('a product that says when its person signed in is believed', async () => {
    assert.deepEqual(await rents(old, 'ada'), { status: 401 });
});
