// A product as the lens starts it: tarol.json says where the model is, tarol-lens.json beside it how the product runs.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { wrongIn, type SystemConfig } from './systems.ts';

/** One part of the product: a command to start it (in the product's folder), or nothing when somebody else starts it. */
export interface Part { run?: string; url: string; env?: Record<string, string> }
/**
 * tarol-lens.json. `product`: the folder with tarol.json when it is another one. `page.as`: the page's
 * address for a person, with {user}, {roles} and {screen}, when its own sign-in can be told so. `people`: who is on the stage, each
 * with their roles; without it the people of the model, or one for each role. `systems`: what the lens plays outside the product.
 */
export interface LensConfig { product?: string; title?: string; host?: Part; page?: Part & { open?: string; as?: string }; people?: Record<string, string[]>; systems?: Record<string, SystemConfig>; start?: unknown }
export interface Product { key: string; title: string; folder: string; model: string; config: LensConfig }
export class ProductProblem extends Error {}
const here = /^(127\.0\.0\.1|localhost|\[::1\]|[a-z0-9-]+\.localhost)$/;
const json = (path: string) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new ProductProblem(`${path}: ${(e as Error).message}`); } };

export function productIn(at: string): Product {
    const folder = resolve(at), own = join(folder, 'tarol-lens.json'), config: LensConfig = existsSync(own) ? json(own) : {}, model = resolve(folder, config.product ?? '.'), file = join(model, 'tarol.json');
    if (!existsSync(file)) throw new ProductProblem(`${folder} is no Tarol product: there is no ${config.product ? join(config.product, 'tarol.json') : 'tarol.json'}.`);
    const unknown = Object.keys(config).filter(k => !['$schema', 'product', 'title', 'host', 'page', 'people', 'systems', 'start'].includes(k)); if (unknown.length) throw new ProductProblem(`${own}: unknown: ${unknown.join(', ')}`);
    for (const part of ['host', 'page'] as const) if (config[part]) {
        if (!URL.canParse(config[part].url)) throw new ProductProblem(`${own}: ${part}.url has to be an address like http://127.0.0.1:5000`);
        // the lens signs people in there with its key: that stays on this machine
        if (!here.test(new URL(config[part].url).hostname)) throw new ProductProblem(`${own}: ${part}.url has to be on this machine (127.0.0.1 or localhost), not ${new URL(config[part].url).hostname}`);
    }
    for (const [name, roles] of Object.entries(config.people ?? {})) if (!name || !Array.isArray(roles) || roles.some(r => typeof r !== 'string')) throw new ProductProblem(`${own}: people.${name} is a list of roles, as the sign-in names them: ["staff"]`);
    for (const [name, s] of Object.entries(config.systems ?? {})) { const wrong = wrongIn(name, s); if (wrong) throw new ProductProblem(`${own}: ${wrong}`); }
    const title = config.title ?? basename(model), sources = join(model, (json(file) as { model?: string }).model ?? 'model');
    if (!existsSync(sources)) throw new ProductProblem(`${file} says the model is in ${sources}, and there is no such folder.`);
    return { key: title.toLowerCase().replace(/[^a-z0-9]/g, '') || 'product', title, folder, model: sources, config };
}
export const freePort = () => new Promise<number>((ok, no) => { const s = createServer(); s.on('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => { ok(port); }); }); });

/** The variables that attach the probe to a Tarol host. */
export const attached = (probe: string, lens: string) => ({ DOTNET_STARTUP_HOOKS: probe, TAROL_LENS_URL: lens, ASPNETCORE_ENVIRONMENT: 'Development', DOTNET_ENVIRONMENT: 'Development' });

/** A part of the product that runs; its last lines are kept for when it stops. */
export class Running {
    readonly tail: string[] = []; readonly ended: Promise<number | null>; private readonly p: ChildProcess;
    constructor(readonly name: string, run: string, cwd: string, env: Record<string, string>, private readonly loud: boolean) {
        // a group of its own, so that what the command starts ends with it
        this.p = spawn(run, { cwd, shell: true, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
        const keep = (b: Buffer) => { for (const l of b.toString().split('\n').filter(x => x.trim())) { this.tail.push(l); if (this.tail.length > 40) this.tail.shift(); if (this.loud) console.log(`${name}: ${l}`); } };
        this.p.stdout!.on('data', keep); this.p.stderr!.on('data', keep); this.ended = new Promise(ok => { this.p.on('close', ok); this.p.on('error', () => { ok(1); }); });
    }
    stop() { if (this.p.exitCode !== null || !this.p.pid) return; try { if (process.platform === 'win32') this.p.kill(); else process.kill(-this.p.pid, 'SIGTERM'); } catch { /* it is gone */ } }
}
