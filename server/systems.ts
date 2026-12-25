// The systems outside the product that the lens plays: what the product asks them arrives here and waits for an answer, and what they send
// the product goes through its webhooks, signed as the real one signs it. The product can't tell the difference.
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { asText, type Stage } from './stage.ts';

export interface AnswerConfig { status?: number; body?: unknown }
export interface SendConfig { webhook: string; type: string; version?: string | number; data?: unknown }
/** A system in tarol-lens.json. `address` and `secret` name the variables of the host that say where it is and with what it signs. */
export interface SystemConfig { title?: string; address?: string; secret?: string; receives?: Record<string, { title?: string; answers: Record<string, AnswerConfig> }>; sends?: Record<string, SendConfig> }

/** What is wrong with a system in tarol-lens.json. */
export function wrongIn(name: string, s: SystemConfig): string | undefined {
    const object = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x), unknown = (x: object, known: string[]) => Object.keys(x).find(k => !known.includes(k));
    if (!/^[a-z][a-z0-9-]*$/.test(name)) return `systems.${name}: a name is small letters, digits and -`;
    if (!object(s)) return `systems.${name} has to be an object`;
    const more = unknown(s, ['title', 'address', 'secret', 'receives', 'sends']); if (more) return `systems.${name}: unknown: ${more}`;
    for (const k of ['address', 'secret'] as const) if (s[k] !== undefined && !/^\w+$/.test(String(s[k]))) return `systems.${name}.${k} is the name of a variable of the host, like Payments__Url, never the value itself`;
    if (![s.receives, s.sends].some(x => object(x) && Object.keys(x).length)) return `systems.${name} neither receives nor sends anything: name a call or a message`;
    if (s.receives && !s.address) return `systems.${name}.address is missing: the host has to hear where the system is`;
    if (s.sends && !s.secret) return `systems.${name}.secret is missing: the host has to hear with what the system signs`;
    for (const [route, r] of Object.entries(s.receives ?? {})) {
        if (!/^[A-Z]+ \/\S*$/.test(route)) return `systems.${name}.receives: “${route}” has to be like “POST /payments”`;
        if (!object(r) || !object(r.answers) || !Object.keys(r.answers).length) return `systems.${name}.receives["${route}"].answers: name at least one answer`;
        for (const [a, x] of Object.entries(r.answers)) if (!object(x) || unknown(x, ['status', 'body']) || x['status'] !== undefined && !(Number.isInteger(x['status']) && x['status'] >= 200 && x['status'] < 600)) return `systems.${name}: the answer “${a}” has a status (200 to 599) and a body`;
    }
    for (const [n, x] of Object.entries(s.sends ?? {})) if (!object(x) || typeof x['webhook'] !== 'string' || typeof x['type'] !== 'string' || unknown(x, ['webhook', 'type', 'version', 'data'])) return `systems.${name}.sends["${n}"] has a webhook (the sender's name in the product), a type, and if need be a version and data`;
    return undefined;
}

/** A call of the product. `waits`: it has no answer yet. */
export interface Call { n: number; system: string; what: string; method: string; path: string; body: unknown; answers: string[]; waits: boolean; answer?: string }
export interface Sent { n: number; system: string; what: string; id: string; data: unknown; /** The call it is about. */ call?: number; answer?: string; ok?: boolean }
interface Open { reply?: ServerResponse; route?: string; trace: string | undefined; /** A call from a test's own world. */ test: boolean }

/** Fills {call.invoice} from the call it belongs to, {id} with a new id; a text that is only a placeholder keeps the value's type. */
export function filled(x: unknown, from: { call?: unknown; id: string }): unknown {
    const at = (path: string) => { const v = path.split('.').reduce<any>((o, k) => o?.[k], from); if (v === undefined) throw new Error(path.startsWith('call.') ? from.call === undefined ? `it needs a call of the product to answer to: {${path}}` : `the call has no ${path.slice(5)}` : `{${path}} is not known: {call.…} and {id} are`); return v; };
    if (typeof x === 'string') { const only = /^\{([\w.]+)\}$/.exec(x); return only ? at(only[1]!) : x.replace(/\{([\w.]+)\}/g, (_, p: string) => String(at(p))); }
    return Array.isArray(x) ? x.map(y => filled(y, from)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, filled(v, from)])) : x;
}

export class Systems {
    readonly calls: Call[] = []; readonly sent: Sent[] = [];
    private readonly open = new Map<number, Open>(); private readonly bodies = new Map<number, string>(); private readonly always = new Map<string, string>(); private readonly secrets = new Map<string, string>(); private server: Server | undefined; private n = 0; port = 0;
    /** `url`: where the host is. */
    constructor(private readonly stage: Stage, private readonly config: Record<string, SystemConfig>, private readonly url: string) { for (const k of Object.keys(config)) this.secrets.set(k, randomBytes(32).toString('base64url')); }
    get any() { return Object.keys(this.config).length > 0; }
    title(name: string) { return this.config[name]?.title ?? name; }

    /** What the host has to be started with. The secret is made for this run: none stands in a file. */
    get env(): Record<string, string> {
        return Object.fromEntries(Object.entries(this.config).flatMap(([name, s]) => [...(s.address ? [[s.address, `http://127.0.0.1:${this.port}/${name}`]] : []), ...(s.secret ? [[s.secret, this.secrets.get(name)!]] : [])]));
    }
    async listen(port: number) {
        const s = createServer((q, r) => { this.on(q, r).catch((e: Error) => { if (!r.headersSent) r.writeHead(500, asText); r.end(e.message); }); });
        this.port = await new Promise<number>((ok, no) => { s.on('error', no).listen(port, '127.0.0.1', () => { ok((s.address() as { port: number }).port); }); }); this.server = s;
    }
    close() { this.server?.close(); this.server?.closeAllConnections(); }

    /** The systems as their panes show them: all of it each time, so a page that opens later sees the same. */
    get state() { return Object.keys(this.config).map(name => ({ name, always: this.always.get(name) ?? null, calls: this.calls.filter(c => c.system === name).slice(-12), sent: this.sent.filter(c => c.system === name).slice(-12) })); }
    tell() { if (this.any) this.stage.say({ t: 'systems', systems: this.state }); }
    private keep<T>(list: T[], x: T) { list.push(x); if (list.length > 200) list.splice(0, 100); }

    private async on(q: IncomingMessage, r: ServerResponse) {
        const b: Buffer[] = []; for await (const d of q) b.push(d as Buffer); const text = Buffer.concat(b).toString();
        // only programs on this machine ask here, never a page of another site
        if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(q.headers.host ?? '') || q.headers['sec-fetch-site']) { r.writeHead(421).end(); return; }
        const [, system = '', ...rest] = new URL(q.url!, 'http://x').pathname.split('/'), path = `/${rest.join('/')}`, s = this.config[system]; if (!s) { r.writeHead(404, asText).end(`The lens plays no system ${system}.`); return; }
        const route = Object.keys(s.receives ?? {}).find(k => { const [m, p] = k.split(' ') as [string, string]; return m === q.method && new RegExp(`^${p.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '[^/]+')}$`).test(path); }), known = route ? s.receives![route]! : undefined;
        let body: unknown; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
        const trace = String(q.headers['traceparent'] ?? '').split('-')[1], n = ++this.n, c: Call = { n, system, what: known?.title ?? `${q.method} ${path}`, method: q.method!, path, body, answers: Object.keys(known?.answers ?? {}), waits: !!known };
        this.keep(this.calls, c); const because = trace ? await this.stage.because(trace) : undefined;
        this.stage.say({ t: 'call', at: Date.now(), system, title: this.title(system), call: n, what: c.what, method: c.method, path, trace, body, ...because });
        // a call its file doesn't name is said and refused, never quietly fine
        if (!route || !known) { r.writeHead(404).end(); c.answer = '404'; this.stage.say({ t: 'reply', at: Date.now(), system, title: this.title(system), call: n, answer: 'does not know this call', why: `${q.method} ${path} is not in tarol-lens.json`, status: 404, trace }); this.tell(); return; }
        this.open.set(n, { reply: r, route, trace, test: this.stage.inTest }); r.on('close', () => { if (this.open.get(n)?.reply === r && !r.writableEnded) { this.done(c, 'came too late', undefined, 'the product did not wait any longer'); } });
        const auto = this.stage.playing ? c.answers[0]! : this.always.get(system); if (auto && c.answers.includes(auto)) this.answer(n, auto); else this.tell();
    }
    private done(c: Call, answer: string, status?: number, why?: string) {
        const o = this.open.get(c.n); this.open.delete(c.n); c.waits = false; c.answer = answer; this.stage.say({ t: 'reply', at: Date.now(), system: c.system, title: this.title(c.system), call: c.n, answer, ...(status ? { status } : {}), ...(why ? { why } : {}), trace: o?.trace }); this.tell();
    }
    /** Gives a waiting call one of its answers; none: the line is cut, as when the system dies. */
    answer(n: number, answer?: string): { ok: boolean; why?: string } {
        const c = this.calls.find(x => x.n === n), o = this.open.get(n); if (!c || !o?.reply) return { ok: false, why: 'This call does not wait any more.' };
        if (answer === undefined) { const r = o.reply; delete o.reply; this.done(c, 'hangs up'); r.destroy(); return { ok: true }; }
        const a = this.config[c.system]!.receives![o.route!]!.answers[answer]; if (!a) return { ok: false, why: `${this.title(c.system)} has no answer “${answer}”.` };
        let body: unknown; try { body = filled(a.body, { call: c.body, id: randomUUID() }); } catch (e) { return { ok: false, why: `“${answer}”: ${(e as Error).message}` }; }
        // said first: what the product does with the answer comes after it
        const status = a.status ?? 200, r = o.reply; delete o.reply; this.done(c, answer, status); r.writeHead(status, body === undefined ? {} : { 'content-type': 'application/json' }); r.end(body === undefined ? undefined : JSON.stringify(body)); return { ok: true };
    }
    /** The system whose answer the product waits for: its worker does nothing else until then. */
    get missing(): string | undefined { const c = this.calls.find(x => x.waits); return c && this.title(c.system); }
    /** A test's own world is left: nobody will answer what was asked in it. */
    drop() { for (const [n, o] of [...this.open]) if (o.test) this.answer(n); }
    /** What this system answers from now on by itself; nothing: every call waits. What waits already gets it too. */
    answerAlways(system: string, answer: string | null): { ok: boolean; why?: string } {
        if (!this.config[system]) return { ok: false, why: `The lens plays no system ${system}.` };
        if (answer === null) this.always.delete(system); else this.always.set(system, answer);
        for (const c of this.calls) if (answer !== null && c.system === system && c.waits && c.answers.includes(answer)) this.answer(c.n, answer); this.tell(); return { ok: true };
    }

    /** The host's time: a signature is good for five minutes of it. */
    private get now() { const c = this.stage.state?.['clock']; return c?.now ? Date.parse(c.now) : Date.now() + (c?.ahead ?? 0) * 1000; }
    /** Sends the product one of the system's messages; `call`: the one it is about. */
    async send(system: string, what: string, call?: number): Promise<{ ok: boolean; why?: string }> {
        const x = this.config[system]?.sends?.[what]; if (!x) return { ok: false, why: `${this.title(system)} does not send “${what}”.` };
        const id = randomUUID(); let data: unknown; try { data = filled(x.data ?? {}, { call: this.calls.find(c => c.n === call)?.body, id }); } catch (e) { return { ok: false, why: `“${what}”: ${(e as Error).message}` }; }
        return this.deliver({ n: ++this.n, system, what, id, data, ...(call === undefined ? {} : { call }) }, x.webhook, JSON.stringify({ id, type: x.type, ...(x.version === undefined ? {} : { version: x.version }), data }));
    }
    /** The same message once more, with the same id: what a system does that didn't hear the answer. */
    async again(n: number): Promise<{ ok: boolean; why?: string }> {
        const s = this.sent.find(x => x.n === n), body = this.bodies.get(n); if (!s || !body) return { ok: false, why: 'The lens does not know this message any more.' };
        return this.deliver({ n: ++this.n, system: s.system, what: s.what, id: s.id, data: s.data, ...(s.call === undefined ? {} : { call: s.call }) }, this.config[s.system]!.sends![s.what]!.webhook, body, n);
    }
    private async deliver(s: Sent, webhook: string, body: string, again?: number): Promise<{ ok: boolean; why?: string }> {
        const route = this.stage.host?.webhooks.find(w => w.endsWith(`/webhooks/${webhook}`))?.split(' ')[1]; if (!route) return { ok: false, why: `The product has no webhook “${webhook}”.` };
        const trace = randomBytes(16).toString('hex'), time = String(Math.floor(this.now / 1000)), signature = createHmac('sha256', this.secrets.get(s.system)!).update(`${time}.${body}`).digest('hex'), type = (JSON.parse(body) as { type: string }).type;
        this.keep(this.sent, s); this.bodies.set(s.n, body); this.stage.say({ t: 'send', at: Date.now(), system: s.system, title: this.title(s.system), message: s.n, what: s.what, type, id: s.id, data: s.data, path: route, trace, ...(s.call === undefined ? {} : { call: s.call }), ...(again ? { again } : {}) }); this.tell();
        const began = performance.now(); let status = 0, error = '';
        try {
            const r = await fetch(this.url + route, { method: 'POST', headers: { 'content-type': 'application/json', 'webhook-timestamp': time, 'webhook-signature': `sha256=${signature}`, traceparent: `00-${trace}-${randomBytes(8).toString('hex')}-01` }, body, redirect: 'manual' });
            status = r.status; error = r.headers.get('webhook-error') ?? (status === 401 ? 'does not accept the signature or its time' : status === 404 ? 'has no secret for this sender' : status === 202 ? `does not read “${type}”` : status === 422 ? 'does not understand the message' : ''); await r.arrayBuffer();
        } catch (e) { error = (e as Error).message; }
        s.ok = status === 200; s.answer = s.ok ? 'taken' : `${status || 'no answer'}${error ? `: ${error}` : ''}`;
        this.stage.say({ t: 'sent', at: Date.now(), system: s.system, title: this.title(s.system), message: s.n, what: s.what, status, ...(error ? { code: error } : {}), trace, ms: Math.round(performance.now() - began) }); this.tell(); return { ok: true };
    }
}
