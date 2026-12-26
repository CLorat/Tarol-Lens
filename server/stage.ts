// The stage: the lens' own pages, the product through a proxy that puts the agent into its page, one log of what the browser and
// the host said, sent on as it comes, and one line to the host's probe for what the lens asks of it. On this machine only.
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { domain, hostOf, type OnStage } from '../app/src/people.ts';

export interface Message { n: number; s: number; t: string; [k: string]: any }
export interface Answer { ok: boolean; why?: string }
/** Somebody the lens signs in: whom, with which roles, in which tenant; none: where the product's own sign-in puts everybody. */
export interface Person { user: string; roles: string[]; tenant?: string }
export interface StageOptions {
    /** Where the lens listens; its proxy of the product's page one port further. 0: any free port. */
    port: number;
    /** The viewer's built pages, and the script for the product's page. */
    pages: string; agent: string;
    /** The product's page, when it has one. */
    page?: URL;
    /** The page signs people in itself (`page.as`). Otherwise the host hears whom the lens means, unless somebody signed in by hand. */
    signsIn?: boolean;
    /** Files the viewer reads that are made on the way: data/<product>.json. */
    data?: Map<string, string>;
    /** Answers what takes its time (how a model changed); false when the path is none of its own. */
    send?: (path: string, r: ServerResponse) => boolean;
    /** What a page that opens now has to know beside the host's state. */
    greet?: () => object[];
    /** What else the viewer may ask for (playing tests, outside systems). */
    routes?: (path: string, body: any) => Promise<unknown> | undefined;
}
const here = '127.0.0.1', header = 'tarol-lens-person', local = new RegExp(`^(127\\.0\\.0\\.1|localhost|\\[::1\\]|([a-z0-9-]+\\.)?${domain.replaceAll('.', '\\.')})(:\\d+)?$`);
const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png' };
/** What went wrong is told as text: it may repeat what was asked, and no browser is to read that as a page. */
export const asText = { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' };
const read = (q: IncomingMessage) => new Promise<string>((ok, no) => { const b: Buffer[] = []; q.on('data', (d: Buffer) => b.push(d)).on('end', () => { ok(Buffer.concat(b).toString()); }).on('error', no); });
const lines = (r: ServerResponse) => { r.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); r.write(': lens\n\n'); };

export class Stage {
    readonly log: Message[] = [];
    /** What the host said last about its clock and what waits. */
    state: Message | undefined;
    /** Where the host put the model's routes, the findings and the webhooks. */
    host: { routes: string[]; findings: string | null; webhooks: string[] } | undefined;
    /** While many tests play, only their results are told: the pages keep what they showed. */
    quiet = false;
    /** A test plays and is not over: outside systems answer at once. */
    playing = false;
    port = 0;
    /** A test's own world is on the stage, also when the test is over and somebody goes on in it by hand. */
    get inTest() { return this.signs.size > 0; }
    /** Whose pages these are, by their addresses; and while a test plays, whom the host takes them for. */
    private readonly known = new Map<string, OnStage>(); private signs = new Map<string, Person>();
    private readonly causes = new Map<string, object>(); private readonly unexplained = new Map<string, () => void>();
    private n = 0; private asked = 0; private open = new Set<ServerResponse>(); private probe: ServerResponse | undefined; private waiting = new Map<number, (a: Answer) => void>(); private servers: Server[] = []; private connected: (() => void)[] = [];
    /** Only this lens can name people: the host's probe hears the key from it, and nobody else does. */
    private readonly key = randomBytes(32).toString('base64url');
    constructor(private readonly o: StageOptions) {}

    say(m: { t: string; [k: string]: unknown }) {
        const x: Message = { n: ++this.n, s: Date.now(), ...m }; this.log.push(x); if (this.log.length > 20000) this.log.splice(0, 5000);
        if (x.t === 'state') this.state = x;
        if (!this.quiet || x.t === 'result' || x.t === 'problem') for (const r of this.open) r.write(`data: ${JSON.stringify(x)}\n\n`);
        return x;
    }
    /** What the lens asks of the host. Everything recorded before the answer is in the log when it arrives. */
    ask(m: Record<string, unknown>): Promise<Answer> {
        return new Promise(ok => {
            const probe = this.probe; if (!probe) { ok({ ok: false, why: 'No product with the probe is connected.' }); return; }
            const id = ++this.asked, late = setTimeout(() => { end({ ok: false, why: 'The product did not answer within 30 seconds.' }); }, 30_000), end = (a: Answer) => { clearTimeout(late); this.waiting.delete(id); ok(a); };
            this.waiting.set(id, end); probe.write(`data: ${JSON.stringify({ ...m, id })}\n\n`);
        });
    }
    /** Puts people on the stage: from now on the lens knows who is at which address. In a test they are signed in as the test says. */
    seat(people: OnStage[], tenant?: string) { for (const p of people) this.known.set(p.host, p); this.signs = new Map(tenant ? people.map(p => [p.host, { user: p.name, roles: p.roles, tenant }]) : []); }
    /** What made the host call somebody outside: the probe says it as the call starts, on another line than the call. */
    async because(trace: string): Promise<object | undefined> {
        if (!this.causes.has(trace)) await new Promise<void>(ok => { const late = setTimeout(ok, 400); this.unexplained.set(trace, () => { clearTimeout(late); ok(); }); });
        this.unexplained.delete(trace); return this.causes.get(trace);
    }
    /** The header that signs somebody in at the host. */
    signIn(p: Person) { return { [header]: Buffer.from(JSON.stringify({ ...p, key: this.key })).toString('base64') }; }
    /** Resolves once a host with the probe has said how it is. */
    ready() { return this.probe && this.state && this.host ? Promise.resolve() : new Promise<void>(ok => { this.connected.push(ok); }); }
    static tenant() { return randomUUID(); }

    private heard(m: any) {
        if (m.t === 'answer') { const end = this.waiting.get(Number(m.id)); if (typeof end === 'function') end({ ok: m.ok === true, ...(m.why ? { why: String(m.why) } : {}) }); return; }
        if (m.t === 'host') { this.host = m; return; }
        if (m.t === 'calls') {
            const trace = String(m.trace), explained = this.unexplained.get(trace); this.causes.set(trace, m.reaction ? { reaction: m.reaction, event: m.event } : {}); if (this.causes.size > 500) this.causes.delete(this.causes.keys().next().value!);
            if (typeof explained === 'function') explained(); return;
        }
        this.say(m); if (m.t === 'state' && this.probe) for (const f of this.connected.splice(0)) f();
    }
    /** A page elsewhere can't use the lens: it can't send JSON without asking first, and a name that only resolves to this machine isn't answered. */
    private mine(q: IncomingMessage, r: ServerResponse, json = false) {
        const ok = local.test(q.headers.host ?? ''); if (!ok) { r.writeHead(421).end(); return false; }
        // nor can it take the probe's line or read along: a browser says when another site asks (following a link is fine)
        if (q.headers['sec-fetch-site'] === 'cross-site' && q.headers['sec-fetch-mode'] !== 'navigate') { r.writeHead(403).end(); return false; }
        if (json && !(q.headers['content-type'] ?? '').startsWith('application/json')) { r.writeHead(415).end(); return false; }
        return true;
    }

    private async own(q: IncomingMessage, r: ServerResponse) {
        const path = new URL(q.url!, 'http://x').pathname, post = q.method === 'POST', answer = (x: unknown) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(x)); };
        if (!this.mine(q, r, post)) return;
        if (path === '/probe' && post) { for (const m of JSON.parse(await read(q))) this.heard(m); r.end(); return; }
        if (path === '/control') {
            this.probe?.end(); this.probe = r; lines(r); q.on('close', () => { if (this.probe === r) this.probe = undefined; }); void this.ask({ what: 'key', key: this.key }); return;
        }
        if (path === '/log') { if (q.method === 'DELETE') { this.log.splice(0); if (this.state) this.say(this.state); } answer(this.log); return; }
        if (path === '/ask' && post) {
            // what was asked is part of what happened, so it is logged before the host answers
            const m = JSON.parse(await read(q)); this.say({ at: Date.now(), ...m, t: 'lens' }); const a = await this.ask(m); if (!a.ok) this.say({ t: 'refusal', at: Date.now(), what: m.what, why: a.why }); answer(a); return;
        }
        if (path === '/stream') { lines(r); if (this.state) r.write(`data: ${JSON.stringify({ ...this.state, n: this.n, s: Date.now() })}\n\n`); for (const m of this.o.greet?.() ?? []) r.write(`data: ${JSON.stringify({ ...m, n: this.n, s: Date.now() })}\n\n`); this.open.add(r); q.on('close', () => this.open.delete(r)); return; }
        const more = post ? this.o.routes?.(path, JSON.parse(await read(q) || '{}')) : undefined; if (more) { answer(await more); return; }
        if (!post && this.o.send?.(decodeURIComponent(path), r)) return;
        const made = this.o.data?.get(decodeURIComponent(path)); if (made !== undefined) { r.setHeader('content-type', 'application/json'); r.end(made); return; }
        const file = normalize(join(this.o.pages, path === '/' ? 'index.html' : decodeURIComponent(path))); if (!file.startsWith(this.o.pages)) { r.writeHead(404).end(); return; }
        const b = await readFile(file); r.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream'); r.end(b);
    }

    private async product(page: URL, q: IncomingMessage, r: ServerResponse) {
        if (!this.mine(q, r)) return;
        if (q.url === '/__lens/agent.js') { r.setHeader('content-type', 'text/javascript'); r.end(await readFile(this.o.agent)); return; }
        const host = hostOf(q.headers.host), whose = host ? this.known.get(host) : undefined, by = whose?.name, person: Person | undefined = (host ? this.signs.get(host) : undefined) ?? (whose && !this.o.signsIn ? { user: whose.name, roles: whose.roles } : undefined), own = `http://${q.headers.host}`;
        if (q.url === '/__lens/ui') { try { /* who it was says the address, never the page */ const m = JSON.parse(await read(q)); if (['act', 'request', 'response'].includes(m.t)) this.say({ ...m, by }); } catch { /* not ours */ } r.writeHead(204).end(); return; }
        // a page never names a person itself: the header is only ever the lens' own
        const { [header]: _, ...sent } = q.headers, headers = { ...sent, host: page.host, 'accept-encoding': 'identity', ...(sent.origin === own ? { origin: page.origin } : {}), ...(person ? this.signIn(person) : {}) };
        const up = request({ host: page.hostname, port: page.port, path: q.url, method: q.method, headers }, a => {
            const h = { ...a.headers }; delete h['x-frame-options']; delete h['content-security-policy']; /* it would cut a window of the lens off from the lens */ delete h['cross-origin-opener-policy'];
            // the page is at another address here: it stays at it, and its cookies belong to it
            if (h.location && URL.canParse(h.location)) { const to = new URL(h.location); if (to.origin === page.origin) h.location = to.pathname + to.search + to.hash; } if (h['set-cookie']) h['set-cookie'] = h['set-cookie'].map(c => c.replace(/;\s*domain=[^;]*/i, ''));
            if (!(h['content-type'] ?? '').includes('text/html')) { r.writeHead(a.statusCode!, h); a.pipe(r); return; }
            const b: Buffer[] = []; a.on('data', (d: Buffer) => b.push(d)).on('end', () => { delete h['content-length']; delete h.etag; r.writeHead(a.statusCode!, h); r.end(Buffer.concat(b).toString().replace(/<head>/i, '<head><script src="/__lens/agent.js"></script>')); });
        });
        up.on('error', () => { if (!r.headersSent) r.writeHead(502); r.end('The product does not answer.'); }); q.pipe(up);
    }

    /** Listens; the port it got, when any was asked for. */
    async listen() {
        const serve = (port: number, on: (q: IncomingMessage, r: ServerResponse) => Promise<void>) => new Promise<number>((ok, no) => {
            const s = createServer((q, r) => { on(q, r).catch((e: NodeJS.ErrnoException) => { if (!r.headersSent) r.writeHead(e.code === 'ENOENT' ? 404 : 500, asText); r.end(e.code === 'ENOENT' ? 'Not here.' : e.message); }); });
            s.on('error', no).listen(port, here, () => { this.servers.push(s); ok((s.address() as { port: number }).port); });
        });
        this.port = await serve(this.o.port, (q, r) => this.own(q, r));
        const page = this.o.page; if (page) await serve(this.port + 1, (q, r) => this.product(page, q, r));
        return this.port;
    }
    close() { this.probe?.end(); for (const r of this.open) r.end(); for (const s of this.servers) { s.close(); s.closeAllConnections(); } }
}
