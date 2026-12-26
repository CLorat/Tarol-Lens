// The product's page through the lens' proxy: it can stand in a pane and in a window of the lens, whatever the product tells browsers about frames and openers.
import assert from 'node:assert/strict';
import { createServer, get, type IncomingMessage } from 'node:http';
import { test } from 'node:test';
import { freePort } from '../server/product.ts';
import { Stage } from '../server/stage.ts';

test('a page may stand in a pane and in a window, and keeps its other headers', async t => {
    const product = createServer((_, r) => { r.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'", 'cross-origin-opener-policy': 'same-origin', 'referrer-policy': 'no-referrer' }).end('<head><title>Shop</title></head>'); });
    const url = new URL(`http://127.0.0.1:${await freePort()}`), stage = new Stage({ port: await freePort(), pages: '', agent: '', page: url, signsIn: false }); t.after(() => { product.close(); stage.close(); });
    await new Promise<void>(ok => { product.listen(+url.port, '127.0.0.1', ok); }); await stage.listen();
    const r = await new Promise<IncomingMessage>((ok, no) => { get({ host: '127.0.0.1', port: stage.port + 1, headers: { host: `ada.lens.localhost:${stage.port + 1}` } }, ok).on('error', no); }); let body = ''; for await (const b of r) body += b;
    // a window whose opener is cut off could neither say where it is nor be found again
    for (const h of ['x-frame-options', 'content-security-policy', 'cross-origin-opener-policy']) assert.equal(r.headers[h], undefined, h); assert.equal(r.headers['referrer-policy'], 'no-referrer'); assert.match(body, /^<head><script src="\/__lens\/agent.js"><\/script><title>/);
});
