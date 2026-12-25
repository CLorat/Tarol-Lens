// Tarol Lens beside a running product: the product through a proxy that puts the agent into its page, the lens' own pages, and
// one log of what the browser and the host said, sent on as it comes.   PRODUCT=http://127.0.0.1:5174 node server/lens.mjs
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const here = import.meta.dirname, product = new URL(process.env.PRODUCT ?? 'http://127.0.0.1:5174'), port = Number(process.env.LENS_PORT ?? 4800), host = '127.0.0.1';
const pages = join(here, '../app/dist'), types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
let log = [], n = 0; const open = new Set();
const say = m => { const x = { n: ++n, s: Date.now(), ...m }; log.push(x); if (log.length > 20000) log.splice(0, 5000); for (const r of open) r.write(`data: ${JSON.stringify(x)}\n\n`); };
const read = q => new Promise((ok, no) => { const b = []; q.on('data', d => b.push(d)).on('end', () => ok(Buffer.concat(b).toString())).on('error', no); });

createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x');
    try {
        if (u.pathname === '/probe' && q.method === 'POST') { for (const m of JSON.parse(await read(q))) say(m); r.end(); return; }
        if (u.pathname === '/log') { if (q.method === 'DELETE') log = []; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(log)); return; }
        if (u.pathname === '/clock' && q.method === 'POST') {
            // Only where the host has a clock that can jump (docs/live.md): the demo's, not the framework's.
            const hours = Number(u.searchParams.get('hours')); if (!(hours > 0)) { r.writeHead(400).end(); return; }
            say({ t: 'clock', hours, at: Date.now() }); const a = await fetch(new URL(`/api/demo/clock?hours=${hours}`, product), { method: 'POST' }); r.writeHead(a.status).end(); return;
        }
        if (u.pathname === '/stream') { r.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); r.write(': lens\n\n'); open.add(r); q.on('close', () => open.delete(r)); return; }
        const file = normalize(join(pages, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname))); if (!file.startsWith(pages)) { r.writeHead(404).end(); return; }
        const b = await readFile(file); r.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream'); r.end(b);
    } catch (e) { r.writeHead(e.code === 'ENOENT' ? 404 : 500).end(String(e.message)); }
}).listen(port, host, () => { console.log(`lens    http://${host}:${port}/#rentals-live`); });

createServer(async (q, r) => {
    if (q.url === '/__lens/agent.js') { r.setHeader('content-type', 'text/javascript'); r.end(await readFile(join(here, 'agent.js'))); return; }
    if (q.url === '/__lens/ui') { try { say(JSON.parse(await read(q))); } catch { /* not ours */ } r.writeHead(204).end(); return; }
    const up = request({ host: product.hostname, port: product.port, path: q.url, method: q.method, headers: { ...q.headers, host: product.host, 'accept-encoding': 'identity' } }, a => {
        const h = { ...a.headers }; delete h['x-frame-options']; delete h['content-security-policy'];
        if (!(h['content-type'] ?? '').includes('text/html')) { r.writeHead(a.statusCode, h); a.pipe(r); return; }
        const b = []; a.on('data', d => b.push(d)).on('end', () => { delete h['content-length']; delete h.etag; r.writeHead(a.statusCode, h); r.end(Buffer.concat(b).toString().replace(/<head>/i, '<head><script src="/__lens/agent.js"></script>')); });
    });
    up.on('error', () => { if (!r.headersSent) r.writeHead(502); r.end('The product does not answer.'); }); q.pipe(up);
}).listen(port + 1, host, () => { console.log(`product http://${host}:${port + 1} (${product.href})`); });
