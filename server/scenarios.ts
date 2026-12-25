// A scenario is a test of the model: what was recorded, and corrected by hand, goes into the product's own model folder, where its other tests are.
// It is checked before it is written, it brings nothing but a test and its people, and it never replaces a file that says something else.
import { closeSync, ftruncateSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import { loadTexts, type ModelIR } from '../../Tarol-Language/packages/language/src/index.ts';

/** `line` counts in the text as it was given; without one it is about the whole. */
export interface Wrong { line?: number; message: string; severity: 'error' | 'warning' }
export interface Checked { ok: boolean; /** Why not, when it is about more than a line. */ why?: string; wrong: Wrong[]; test?: string; /** Where it goes, from the product's folder. */ file?: string }

/** What the product is built from: the model without its tests and their people. */
export const built = (m: ModelIR) => JSON.stringify(m.contexts.map(c => ({ ...c, tests: undefined, people: undefined })));

export class Scenarios {
    /** `model`: the folder of the .tarol files. */
    constructor(private readonly model: string) {}
    /** The model as it was read last, while its files say the same: a check runs at each pause of whoever writes. */
    private last?: { of: string; read: ReturnType<typeof loadTexts> };
    private others(path: string) {
        const texts = readdirSync(this.model, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tarol')).map(f => f.replaceAll(sep, '/')).filter(f => f !== path).sort().map(f => ({ path: f, text: readFileSync(join(this.model, f), 'utf8') })), of = JSON.stringify(texts);
        if (this.last?.of !== of) this.last = { of, read: loadTexts(texts) }; return { texts, read: this.last.read };
    }

    private async look(context: string, text: string): Promise<Checked & { path?: string; whole: string }> {
        const whole = `context ${context}\n\n${text.trim()}\n`, no = (why: string) => ({ ok: false, why, wrong: [], whole }), lead = text.length - text.trimStart().length, above = 2 - (text.slice(0, lead).split('\n').length - 1);
        const tests = [...text.matchAll(/^[ \t]*test[ \t]+(\w*)/gm)].map(m => m[1]!); if (tests.length !== 1) return no(tests.length ? 'Save one test at a time.' : 'There is no test in this text.');
        const test = tests[0]!; if (!/^[A-Z]\w*$/.test(test)) return no('The name of a test starts with a capital letter and has no spaces, like ReturnedLate.');
        const path = `scenarios/${test.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replaceAll('_', '-').toLowerCase()}.tarol`, file = `${basename(this.model)}/${path}`;
        const others = this.others(path), before = await others.read;
        const own = before.diagnostics.find(d => d.severity === 'error'); if (own) return no(`The model has an error of its own: ${own.file}:${own.line}: ${own.message}`);
        const of = before.model.contexts.find(c => c.name === context); if (!of) return no(`The model has no context ${context}.`);
        // the language would name them both; this says it to whoever chooses the name
        if (of.tests.some(t => t.name === test)) return no(`The model has a test ${test} already. Give this one another name.`);
        const after = await loadTexts([...others.texts, { path, text: whole }]), known = new Set(before.diagnostics.map(d => `${d.file}:${d.line}:${d.message}`));
        const wrong = after.diagnostics.filter(d => !known.has(`${d.file}:${d.line}:${d.message}`)).map((d): Wrong => d.file === path ? { line: Math.max(1, d.line - above), message: d.message, severity: d.severity } : { message: `${d.file}:${d.line}: ${d.message}`, severity: d.severity });
        if (wrong.some(w => w.severity === 'error')) return { ok: false, wrong, test, file, path, whole };
        if (built(before.model) !== built(after.model)) return no('Only a test and the people in it can be saved here: the rest of the model is written in its own files.');
        return { ok: true, wrong, test, file, path, whole };
    }
    private place(path: string) { return join(this.model, path); }

    /** Whether the text can be saved, and if not, what is wrong with it. */
    async check(context: string, text: string): Promise<Checked> { const { path: _, whole: __, ...c } = await this.look(context, text); return c; }

    /** Writes it. `was`: what the caller saved there before, which it may replace. */
    async save(context: string, text: string, was?: string): Promise<Checked> {
        const { path, whole, ...c } = await this.look(context, text); if (!c.ok) return c;
        const at = this.place(path!); mkdirSync(dirname(at), { recursive: true });
        // a new file, or none: an editor may save one of that name at this very moment
        try { writeFileSync(at, whole, { flag: 'wx' }); return c; } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
        const f = openSync(at, 'r+');
        try {
            const there = readFileSync(f, 'utf8'); if (there === whole) return c;
            if (was === undefined || there !== `context ${context}\n\n${was.trim()}\n`) return { ...c, ok: false, why: `${c.file} is there already and says something else. Give this test another name.` };
            ftruncateSync(f); writeSync(f, whole, 0); return c;
        } finally { closeSync(f); }
    }
}
