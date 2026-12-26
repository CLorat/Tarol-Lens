// How a model changed in git is read once somebody looks at it, and shown version by version.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from 'playwright/test';

const model = (back: boolean, list = '') => `context Library

value Title: String (length 1..200) en "Title"

aggregate Loan {
  title: Title
  states Lent initial${back ? ', Returned' : ''}
  event Lent { title: Title  -> Lent }
  ${back ? 'event Returned { -> Returned }' : ''}
}

command LendBook creates Loan { title: Title  emits Lent from input }
${back ? 'command ReturnBook on Loan { transitions Lent -> Returned  emits Returned }' : ''}
${list}
role Reader { can execute LendBook  ${back ? 'can execute ReturnBook  ' : ''}can read Loan }
`;

test('Changes shows every version of the model, the newest first, and reads them only then', async ({ page }) => {
    const at = mkdtempSync(join(tmpdir(), 'lens-history-')), git = (...a: string[]) => execFileSync('git', ['-C', at, '-c', 'user.name=lens', '-c', 'user.email=lens@localhost', ...a], { encoding: 'utf8' });
    const version = (subject: string, text: string) => { writeFileSync(join(at, 'model', 'library.tarol'), text); git('add', '-A'); git('commit', '-q', '-m', subject); };
    mkdirSync(join(at, 'model')); writeFileSync(join(at, 'tarol.json'), '{}'); writeFileSync(join(at, 'tarol-lens.json'), JSON.stringify({ title: 'Library' })); git('init', '-q');
    version('the first model', model(false)); version('nothing the model says', `${model(false)}// a remark\n`); version('half a sentence', 'context Library\naggregate {'); version('bring a book back', model(true));
    version('a list of loans', model(true, 'list Loans of Loan { columns title, state }'));
    const lens = spawn(process.execPath, ['npm/dist/tarol-lens.js', 'show', at, '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
    try {
        const url = await new Promise<string>((ok, no) => { lens.on('close', () => { no(new Error('the lens stopped')); }); let t = ''; lens.stdout.setEncoding('utf8').on('data', (d: string) => { t += d; const u = /http:\S+#/.exec(t)?.[0]; if (u) ok(u); }); });
        const asked: string[] = []; page.on('request', r => { asked.push(new URL(r.url()).pathname); }); const past = () => asked.filter(p => p.endsWith('-history.ndjson')).length;
        await page.setViewportSize({ width: 1400, height: 850 }); await page.goto(`${url}library-map`); await expect(page.getByRole('application')).toContainText('Loan'); expect(past()).toBe(0);
        await page.getByRole('button', { name: 'Changes', exact: true }).click(); const list = page.locator('.revs button');
        // the remark changes nothing, the half sentence can't be read, the first version has nothing before it
        await expect(list).toHaveText([/^a list of loans/, /^bring a book back/]); await expect(page.getByRole('status')).toHaveCount(0);
        await expect(page.locator('.what li')).toContainText(['list', 'column title', 'column state']); await list.nth(1).click(); await expect(page.locator('.what')).toContainText('Lent → Returned');
        // a second look reads nothing again, and another page gets all of it too
        await page.getByRole('button', { name: 'Map', exact: true }).click(); await page.getByRole('button', { name: 'Changes', exact: true }).click(); await expect(list).toHaveCount(2); expect(past()).toBe(1);
        const again = (await (await page.request.get(`${url.slice(0, -1)}data/library-history.ndjson`)).text()).trim().split('\n').map(l => JSON.parse(l) as { rev?: string }); expect(again.filter(l => l.rev)).toHaveLength(2);
    } finally { lens.kill(); rmSync(at, { recursive: true, force: true }); }
});
