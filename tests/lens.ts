// What a browser test can ask about the host behind the page, and ask of it: the lens' log, read in order, and its controls.
import { test as base, expect, type Page } from 'playwright/test';
const lensUrl = process.env['LENS'] ?? 'http://127.0.0.1:4800';
interface Msg { n: number; t: string; [k: string]: any }
const name = (m: Msg) => String(m['type']).split(/[.+]/).at(-1);
export class Lens {
    private after = 0; private began = 0;
    private async all() { return (await (await fetch(`${lensUrl}/log`)).json()) as Msg[]; }
    private async log(since = this.after) { return (await this.all()).filter(m => m.n > since); }
    /** Every test begins the same way: time stands still, workers wait, lists follow. What earlier tests left waiting stays theirs. */
    async start() { this.after = this.began = (await this.all()).at(-1)?.n ?? 0; await this.holdWork(true); await this.runClock(false); await this.holdLists(false); }
    private async next(what: string, of: (m: Msg) => boolean) { let seen: string[] = []; await expect.poll(async () => { const l = await this.log(), m = l.find(of); seen = l.filter(x => x.t === 'event' || x['code'] || x.t === 'fired').map(x => x.t === 'fired' ? `${x['reaction']} ${x['outcome']}` : x.t === 'event' ? name(x)! : x['code']); if (m) this.after = m.n; return !!m; }, { message: `the host should ${what}`, timeout: 8000 }).toBe(true).catch(e => { throw new Error(`${(e as Error).message}\nsince then: ${seen.join(', ') || 'nothing'}`); }); }
    /** Asks the host for something; it refuses with a reason. */
    async ask(m: Record<string, unknown>) { return (await (await fetch(`${lensUrl}/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) })).json()) as { ok: boolean; why?: string }; }
    private async does(m: Record<string, unknown>) { const a = await this.ask(m); if (!a.ok) throw new Error(`The host did not do “${m['what']}”: ${a.why}`); }
    /** What waits on the host because of this test's events. */
    async waiting() { const l = await this.all(), mine = new Set(l.filter(m => m.n > this.began && m.t === 'event').map(m => m['id'])); return ((l.findLast(m => m.t === 'state')?.['waiting'] ?? []) as { id: string; reaction: string; dueAt: string; timer: boolean }[]).filter(w => mine.has(w.id)); }
    /** This reaction waits, because of something this test did. */
    async waits(reaction: string) { await expect.poll(async () => (await this.waiting()).map(w => w.reaction), { message: `${reaction} should wait`, timeout: 8000 }).toContain(reaction); return (await this.waiting()).find(w => w.reaction === reaction)!; }

    /** The host recorded this event, after everything asked for so far. */
    recorded(event: string) { return this.next(`record ${event}`, m => m.t === 'event' && name(m) === event); }
    /** The host refused with this error code. */
    refused(code: string) { return this.next(`refuse with ${code}`, m => m.t === 'response' && m['code'] === code); }
    /** A fired event's reaction answered: replayed (it knew the event), nothing, refused. */
    answered(reaction: string, outcome: string) { return this.next(`have ${reaction} answer ${outcome}`, m => m.t === 'fired' && m['reaction'] === reaction && m['outcome'] === outcome); }

    /** A person comes back later, and the page reads again: after it has finished what it was doing, or it would come back to the wrong page. */
    async reload(page: Page) {
        await expect.poll(async () => { const all = (await this.all()).filter(m => m.n > this.began && (m.t === 'request' || m.t === 'response' || m.t === 'act')), l = all.slice(Math.max(0, all.findLastIndex(m => m.t === 'act'))); return l.filter(m => m.t === 'request').length === l.filter(m => m.t === 'response').length && Date.now() - (l.at(-1)?.['s'] ?? 0) > 300; }, { message: 'the page should come to rest', timeout: 8000, intervals: [100] }).toBe(true);
        await page.reload();
    }

    /** Time passes on the host. */
    later(hours: number) { return this.does({ what: 'time', ms: Math.round(hours * 36e5) }); }
    /** Lets one waiting reaction or timer run. */
    async run(reaction: string) { const w = await this.waits(reaction); await this.does({ what: 'run', event: w.id, reaction }); }
    /** Runs what is due, and what follows from it, until nothing is due. */
    runAll() { return this.does({ what: 'run-all' }); }
    holdWork(hold: boolean) { return this.does({ what: 'work', hold }); }
    holdLists(hold: boolean) { return this.does({ what: 'lists', hold }); }
    updateLists() { return this.does({ what: 'update-lists' }); }
    runClock(run: boolean) { return this.does({ what: 'clock', run }); }
    private async last(event: string) { const e = (await this.log(this.began)).findLast(m => m.t === 'event' && name(m) === event); if (!e) throw new Error(`This test recorded no ${event}.`); return e; }
    /** Delivers the last such event to its reactions a second time. */
    async again(event: string) { await this.does({ what: 'again', event: (await this.last(event))['id'] }); }
    /** Gives the reactions a copy of the last such event with other values, as if it had happened. */
    async asIf(event: string, values: Record<string, unknown>) { const e = await this.last(event); await this.does({ what: 'as-if', event: e['id'], data: { ...e['data'], ...values } }); }
}
export const test = base.extend<{ lens: Lens }>({ lens: async ({}, use) => { const l = new Lens(); await l.start(); await use(l); } });
export { expect };
