// What a browser test can ask about the host behind the page, and ask of it: the lens' log, read in order, and its controls.
import { test as base, expect, type Browser, type BrowserContext, type Page } from 'playwright/test';
import { domain, type OnStage } from '../app/src/people';
const lensUrl = process.env['LENS'] ?? 'http://127.0.0.1:4800';
interface Msg { n: number; t: string; [k: string]: any }
const name = (m: Msg) => String(m['type']).split(/[.+]/).at(-1);
export class Lens {
    private after = 0; private began = 0; private readonly people: BrowserContext[] = [];
    constructor(private readonly browser: Browser) { }
    private async all() { return (await (await fetch(`${lensUrl}/log`)).json()) as Msg[]; }
    private async log(since = this.after) { return (await this.all()).filter(m => m.n > since); }
    /** Every test begins the same way: beside the product's own data, not in the world of a test that played before; time stands still, workers wait, lists follow. What earlier tests left waiting stays theirs, but nobody answers their calls any more. */
    async start() { await this.tell('/play/end', {}); this.after = this.began = (await this.all()).at(-1)?.n ?? 0; await this.holdWork(true); await this.runClock(false); await this.holdLists(false); for (const s of await this.systems()) { await this.tell('/system/always', { system: s.name }); for (const c of s.calls) if (c.waits) await this.tell('/system/answer', { call: c.n }); } }
    async end() { for (const c of this.people) await c.close(); }
    private async next(what: string, of: (m: Msg) => boolean) { let seen: string[] = []; await expect.poll(async () => { const l = await this.log(), m = l.find(of); seen = l.filter(x => x.t === 'event' || x['code'] || x.t === 'fired').map(x => x.t === 'fired' ? `${x['reaction']} ${x['outcome']}` : x.t === 'event' ? name(x)! : x['code']); if (m) this.after = m.n; return !!m; }, { message: `the host should ${what}`, timeout: 8000 }).toBe(true).catch(e => { throw new Error(`${(e as Error).message}\nsince then: ${seen.join(', ') || 'nothing'}`); }); }
    private async tell(path: string, body: object) { return (await (await fetch(lensUrl + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()) as { ok: boolean; why?: string }; }
    /** Asks the host for something; it refuses with a reason. */
    ask(m: Record<string, unknown>) { return this.tell('/ask', m); }
    private async does(m: Record<string, unknown>) { const a = await this.ask(m); if (!a.ok) throw new Error(`The host did not do “${m['what']}”: ${a.why}`); }
    /** What waits on the host because of this test's events. */
    async waiting() { const l = await this.all(), mine = new Set(l.filter(m => m.n > this.began && m.t === 'event').map(m => m['id'])); return ((l.findLast(m => m.t === 'state')?.['waiting'] ?? []) as { id: string; reaction: string; dueAt: string; timer: boolean; running?: boolean }[]).filter(w => mine.has(w.id)); }
    /** This reaction waits, because of something this test did. */
    async waits(reaction: string) { let work: Awaited<ReturnType<Lens['waiting']>>[number] | undefined; await expect.poll(async () => { work = (await this.waiting()).find(w => w.reaction === reaction && !w.running); return work?.reaction; }, { message: `${reaction} should wait`, timeout: 8000 }).toBe(reaction); return work!; }

    /** The host recorded this event, after everything asked for so far. */
    recorded(event: string) { return this.next(`record ${event}`, m => m.t === 'event' && name(m) === event); }
    /** The host refused with this error code. */
    refused(code: string) { return this.next(`refuse with ${code}`, m => m.t === 'response' && m['code'] === code); }
    /** A fired event's reaction answered: replayed (it knew the event), nothing, refused. */
    answered(reaction: string, outcome: string) { return this.next(`have ${reaction} answer ${outcome}`, m => m.t === 'fired' && m['reaction'] === reaction && m['outcome'] === outcome); }

    /** A person comes back later, and the page reads again: after it has finished what it was doing, or it would come back to the wrong page. */
    async reload(page: Page) {
        await expect.poll(async () => { const all = (await this.all()).filter(m => m.n > this.began && (m.t === 'request' || m.t === 'response' || m.t === 'act')), l = all.slice(Math.max(0, all.findLastIndex(m => m.t === 'act'))); const answered = new Set(l.filter(m => m.t === 'response').map(m => m['trace'])); return l.every(m => m.t !== 'request' || answered.has(m['trace'])) && Date.now() - (l.at(-1)?.['s'] ?? 0) > 300; }, { message: 'the page should come to rest', timeout: 8000, intervals: [100] }).toBe(true);
        await page.reload();
    }

    /** Opens the product as one of the people on the stage: each has a browser of their own, and an address by which the lens knows them. */
    async as(name: string, viewport = { width: 760, height: 800 }): Promise<Page> {
        const of = async (path: string) => (await fetch(`${lensUrl}/data/${path}.json`)).json(), [[key]] = await of('products') as [[string, string]], { people, page } = await of(key) as { people: OnStage[]; page: { open: string; as?: string } };
        const who = people.find(p => p.name === name); if (!who) throw new Error(`${name} is not on the stage: ${people.map(p => p.name).join(', ')} are.`);
        const context = await this.browser.newContext({ viewport }), p = await context.newPage(); this.people.push(context);
        await p.goto(`http://${who.host}.${domain}:${Number(new URL(lensUrl).port) + 1}${page.as ? page.as.replace('{user}', name).replace('{roles}', who.roles.join(',')).replace('{screen}', '/') : page.open}`); return p;
    }

    // ---- the systems outside, played by the test ----
    private async systems() { return ((await this.all()).findLast(m => m.t === 'systems')?.['systems'] ?? []) as { name: string; calls: { n: number; waits: boolean }[] }[]; }
    private async calls(system: string) { const l = (await this.all()).filter(m => m.n > this.began && m['system'] === system), done = new Set(l.filter(m => m.t === 'reply').map(m => m['call'])); return l.filter(m => m.t === 'call').map(m => ({ call: m['call'] as number, waits: !done.has(m['call']) })); }
    private async must(path: string, body: object, what: string) { const a = await this.tell(path, body); if (!a.ok) throw new Error(`${what}: ${a.why}`); }
    /** The product called this system, after everything asked for so far. */
    asked(system: string, what: string) { return this.next(`ask ${system}: ${what}`, m => m.t === 'call' && m['system'] === system && m['what'] === what); }
    private async reply(system: string, answer?: string) {
        await expect.poll(async () => (await this.calls(system)).some(c => c.waits), { message: `the product should wait for ${system}`, timeout: 8000 }).toBe(true);
        await this.must('/system/answer', { call: (await this.calls(system)).find(c => c.waits)!.call, answer }, `${system} can't answer ${answer}`);
    }
    /** Answers the call that waits longest, with one of the answers in tarol-lens.json. */
    answer(system: string, answer: string) { return this.reply(system, answer); }
    /** From now on this system answers by itself, for a test that is about something else. */
    async always(system: string, answer: string) { await this.must('/system/always', { system, answer }, `${system} can't answer ${answer}`); }
    /** Cuts the line instead, as when the system dies. */
    hangUp(system: string) { return this.reply(system); }
    /** The product stopped waiting for the answer. */
    gaveUp(system: string) { return this.next(`give up on ${system}`, m => m.t === 'reply' && m['system'] === system && !m['status']); }
    /** The system sends one of its messages, about its last call or the nth. */
    async send(system: string, what: string, nth?: number) { const c = (await this.calls(system)).at(nth === undefined ? -1 : nth - 1)?.call; await this.must('/system/send', { system, what, ...(c === undefined ? {} : { call: c }) }, `${system} can't send ${what}`); }
    /** The last message once more, as a system does that didn't hear the answer. */
    async sendAgain(system: string) { const m = (await this.log(this.began)).findLast(x => x.t === 'send' && x['system'] === system); if (!m) throw new Error(`${system} has sent nothing.`); await this.must('/system/again', { message: m['message'] }, `${system} can't send it again`); }
    /** What the product answered the last message: 200 when it was taken. */
    told(system: string, status: number) { return this.next(`answer ${system} with ${status}`, m => m.t === 'sent' && m['system'] === system && m['status'] === status); }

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
export const test = base.extend<{ lens: Lens }>({ lens: async ({ browser }, use) => { const l = new Lens(browser); await l.start(); await use(l); await l.end(); } });
export { expect };
