// Runs every test of every model through the prototype's interpreter: how much of Tarol it really runs.
import { loadFolder } from '../../../Tarol-Language/packages/language/src/index.ts';
import { World } from '../src/interp.ts';
import { standIns } from '../src/standins.ts';
import { products } from './products.mts';
const root = new URL('../../../', import.meta.url).pathname;
let total = 0, passed = 0, code = 0;
for (const { repo, model: folder, title: p } of Object.values(products)) {
    const { model } = await loadFolder(`${root}${repo}/${folder}`);
    let n = 0, ok = 0, needs = 0; const failed: string[] = [];
    for (const c of model.contexts) for (const t of c.tests) {
        n++;
        let r: { ok: boolean, why?: string, code?: boolean };
        try { r = new World(model, standIns).test(c.name, t); } catch (e) { r = { ok: false, why: `threw ${(e as Error).message}` }; }
        if (r.ok) ok++; else if (r.code) needs++; else failed.push(`  ${t.name}: ${r.why}`);
    }
    total += n; passed += ok; code += needs;
    console.log(`${p}: ${ok}/${n} pass, ${needs} need C#, ${failed.length} fail`);
    console.log(failed.slice(0, 25).join('\n'));
}
console.log(`total: ${passed}/${total} pass, ${code} need C#, ${total - passed - code} fail`);
