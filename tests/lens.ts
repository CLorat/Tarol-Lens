// What a browser test can ask about the host behind the page: the lens' log, read in order.
import { test as base, expect } from 'playwright/test';
const lensUrl = process.env['LENS'] ?? 'http://127.0.0.1:4800';
interface Msg { n: number; t: string; [k: string]: any }
export class Lens {
    private after = 0;
    private async log() { return ((await (await fetch(`${lensUrl}/log`)).json()) as Msg[]).filter(m => m.n > this.after); }
    async start() { const l = await this.log(); this.after = l.at(-1)?.n ?? 0; }
    private async next(what: string, of: (m: Msg) => boolean) { let seen: string[] = []; await expect.poll(async () => { const l = await this.log(), m = l.find(of); seen = l.filter(x => x.t === 'event' || x['code']).map(x => x['type'] ?? x['code']); if (m) this.after = m.n; return !!m; }, { message: `the host should ${what}`, timeout: 8000 }).toBe(true).catch(e => { throw new Error(`${(e as Error).message}\nsince then: ${seen.join(', ') || 'nothing'}`); }); }
    /** The host recorded this event, after everything asked for so far. */
    recorded(event: string) { return this.next(`record ${event}`, m => m.t === 'event' && String(m['type']).split(/[.+]/).at(-1) === event); }
    /** The host refused with this error code. */
    refused(code: string) { return this.next(`refuse with ${code}`, m => m.t === 'response' && m['code'] === code); }
    /** Time passes on the host. */
    async later(hours: number) { await fetch(`${lensUrl}/clock?hours=${hours}`, { method: 'POST' }); }
}
export const test = base.extend<{ lens: Lens }>({ lens: async ({}, use) => { const l = new Lens(); await l.start(); await use(l); } });
export { expect };
