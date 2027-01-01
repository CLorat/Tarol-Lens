// What the command says when it is used wrongly, and that a release that doesn't fit is stopped.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
const run = (file: string, args: string[], cwd = '.') => { const r = spawnSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8', timeout: 20_000 }); return { code: r.status, text: r.stdout + r.stderr }; };
const lens = (...args: string[]) => run('npm/dist/tarol-lens.js', args);

test('the command says what is wrong, and ends with 2 or 1', () => {
    assert.deepEqual(lens('--version'), { code: 0, text: `${version}\n` });
    for (const [args, says] of [[['--prot', '1'], 'unknown option --prot'], [['--port'], '--port needs a value'], [['--port', 'x'], '--port needs a port'], [['show', 'nowhere'], 'nowhere is no folder'], [['demoo'], 'demoo is no folder'], [['test', 'demoo'], 'demoo is no folder']] as const) {
        const r = lens(...args); assert.equal(r.code, 2, r.text); assert.ok(r.text.includes(says), r.text);
    }
    for (const [args, says] of [[['test', 'docs'], 'tarol.json'], [['test', '../Tarol-Language/examples/rentals'], 'tarol-lens.json'], [['test', 'demo', 'NoSuchTest'], 'no test NoSuchTest']] as const) {
        const r = lens(...args); assert.equal(r.code, 1, r.text); assert.ok(r.text.includes(says), r.text); assert.ok(!/\n\s+at /.test(r.text), `a stack trace: ${r.text}`);
    }
});

test('a product runs on this machine, or not at all', () => {
    const at = mkdtempSync(join(tmpdir(), 'lens-product-'));
    try {
        writeFileSync(join(at, 'tarol.json'), '{}');
        for (const [url, says] of [['http://192.168.1.9:5000', 'has to be on this machine'], ['http://127.0.0.1.example.com', 'has to be on this machine'], ['5000', 'has to be an address']]) {
            writeFileSync(join(at, 'tarol-lens.json'), JSON.stringify({ host: { url } })); const r = lens('test', at); assert.equal(r.code, 1); assert.ok(r.text.includes(says!), r.text);
        }
        // who is on the stage, and what is played outside: a mistake there is said before anything starts
        for (const [more, says] of [[{ people: { sam: 'staff' } }, 'people.sam is a list of roles'], [{ peple: {} }, 'unknown: peple'], [{ systems: { payments: {} } }, 'systems.payments neither receives nor sends'], [{}, 'there is no such folder']] as const) {
            writeFileSync(join(at, 'tarol-lens.json'), JSON.stringify({ host: { url: 'http://127.0.0.1:5000' }, ...more })); const r = lens('test', at); assert.equal(r.code, 1, r.text); assert.ok(r.text.includes(says), r.text); assert.ok(!/\n\s+at /.test(r.text), r.text);
        }
    } finally { rmSync(at, { recursive: true, force: true }); }
});

test('stopped while the product starts, the lens ends what it started', async () => {
    const at = mkdtempSync(join(tmpdir(), 'lens-stop-')), until = async (what: () => boolean) => { for (let i = 0; i < 150 && !what(); i++) await new Promise(ok => setTimeout(ok, 100)); assert.ok(what()); };
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    let end = () => { /* nothing runs yet */ };
    try {
        // a host that never connects
        writeFileSync(join(at, 'host.mjs'), "import { writeFileSync } from 'node:fs'; writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000);");
        mkdirSync(join(at, 'model')); writeFileSync(join(at, 'model', 'a.tarol'), 'context Empty\n'); writeFileSync(join(at, 'tarol.json'), '{}'); writeFileSync(join(at, 'tarol-lens.json'), JSON.stringify({ host: { run: 'node host.mjs', url: 'http://127.0.0.1:5099' } }));
        const p = spawn(process.execPath, ['npm/dist/tarol-lens.js', 'live', at, '--port', '0'], { stdio: 'inherit' }), over = new Promise<number | null>(ok => { p.on('close', ok); setTimeout(() => { ok(null); }, 5000).unref(); }); end = () => { p.kill('SIGKILL'); };
        await until(() => existsSync(join(at, 'pid')) && readFileSync(join(at, 'pid'), 'utf8') !== ''); const host = Number(readFileSync(join(at, 'pid'), 'utf8')); assert.ok(alive(host)); const lensOnly = end; end = () => { lensOnly(); if (alive(host)) process.kill(host, 'SIGKILL'); };
        p.kill('SIGINT'); assert.equal(await over, 130); await until(() => !alive(host));
    } finally { end(); rmSync(at, { recursive: true, force: true }); }
});

test('a release whose version, notes or build do not fit is stopped', () => {
    const at = mkdtempSync(join(tmpdir(), 'lens-release-')), release = (...args: string[]) => run(join(at, 'eng/release.mjs'), args);
    try {
        for (const f of ['eng/release.mjs', 'package.json', 'package-lock.json', 'npm/package.json', 'npm/README.md', 'probe/Tarol.Lens/README.md', 'Directory.Build.props', 'CHANGELOG.md', ...['app', 'demo/rentals-ui'].flatMap(d => [`${d}/package.json`, `${d}/package-lock.json`])]) { mkdirSync(join(at, f, '..'), { recursive: true }); cpSync(f, join(at, f)); }
        mkdirSync(join(at, 'npm/dist')); writeFileSync(join(at, 'npm/dist/tarol-lens.js'), '');
        // between a release of Tarol and the lens' own it is built with a version of its own (docs/release.md): what is checked here begins as a release is
        release('set-version', version); for (const f of ['app', 'demo/rentals-ui'].map(d => join(at, d, 'package-lock.json'))) writeFileSync(f, readFileSync(f, 'utf8').replace(/("@clorat\/tarol-[a-z]+": ")[^"]+/g, `$1${version}`));
        assert.equal(release('check', version).code, 0, release('check', version).text);
        const other = release('check', '9.9.9'); assert.equal(other.code, 1);
        for (const says of ['npm/package.json: version', 'package-lock.json: version', 'TarolVersion', 'npm/README.md: tells to install', 'app/package.json: uses tarol-svelte', 'demo/rentals-ui/package-lock.json: uses tarol-svelte', 'CHANGELOG.md has no "## [9.9.9]"']) assert.ok(other.text.includes(says), `${says} is missing in ${other.text}`);
        assert.equal(release('set-version', '9.9.9').code, 0); assert.deepEqual([...release('check', '9.9.9').text.matchAll(/::error::(\S+)/g)].map(m => m[1]), ['app/package-lock.json:', 'demo/rentals-ui/package-lock.json:', 'CHANGELOG.md'], 'only the changelog is left, and the lockfiles, which need the released packages');
        rmSync(join(at, 'npm/dist/tarol-lens.js')); assert.match(release('check', '9.9.9').text, /missing \(eng\/build\.sh\)/);
        assert.equal(release('version', 'v1.2').code, 1);
    } finally { rmSync(at, { recursive: true, force: true }); }
});
