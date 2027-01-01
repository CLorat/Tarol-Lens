// A product without reactions: the lens says so when somebody fires an event, and shows none as fired.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { attached, freePort, Running } from '../server/product.ts';
import { Stage } from '../server/stage.ts';

const root = process.cwd(), stage = new Stage({ port: 0, pages: '', agent: '' }); let host: Running, url = '';
before(async () => {
    await stage.listen(); url = `http://127.0.0.1:${await freePort()}`;
    host = new Running('host', 'dotnet demo/Rentals.Live/bin/Debug/net11.0/Rentals.Live.dll --Logging:LogLevel:Default=Warning', root, { ...attached(`${root}/npm/dist/probe/Tarol.Lens.dll`, `http://127.0.0.1:${stage.port}`), ASPNETCORE_URLS: url, Reactions: 'false' }, false); await Promise.race([stage.ready(), host.ended.then(() => { throw new Error(host.tail.join('\n')); })]);
});
after(() => { host.stop(); stage.close(); });

test('an event goes to nobody where nothing reacts, and that is said', async () => {
    const r = await fetch(`${url}/stations`, { method: 'POST', headers: { ...stage.signIn({ user: 'sam', roles: ['staff'], tenant: Stage.tenant() }), 'content-type': 'application/json' }, body: '{"name":"North"}' }); assert.equal(r.status, 201);
    const opened = () => stage.log.find(m => m.t === 'event' && String(m['type']).endsWith('Station+Opened')); for (let i = 0; i < 200 && !opened(); i++) await new Promise(ok => setTimeout(ok, 20));
    for (const what of ['again', 'as-if']) assert.deepEqual(await stage.ask({ what, event: opened()!['id'], ...(what === 'as-if' ? { data: { name: 'South' } } : {}) }), { ok: false, why: 'This product has no reactions: nothing would hear of it.' }); assert.ok(!stage.log.some(m => m.t === 'fire'));
});
