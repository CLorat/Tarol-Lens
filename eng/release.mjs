#!/usr/bin/env node
// Release steps of the two packages, the model of Tarol-Language's eng/release.mjs:
//   node eng/release.mjs version <tag>                 print the version a tag v<x.y.z>[-pre] stands for
//   node eng/release.mjs set-version <version>         write it everywhere it stands
//   node eng/release.mjs check <version> [--dry-run]   fail unless this can be released as that version
//   node eng/release.mjs notes <version> [--dry-run]   print the release notes (the CHANGELOG section, how to install)
// Lockstep: the version is the Tarol version the lens is built with. --dry-run (no tag): problems are warnings, and the notes fall back to
// "## [Unreleased]".
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const pattern = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z.-]+))?$/, registry = 'https://npm.pkg.github.com';
const manifests = ['package.json', 'npm/package.json'], props = 'Directory.Build.props', readmes = ['npm/README.md', 'probe/Tarol.Lens/README.md'];
/** The folders whose pages use tarol-svelte's packages, in lockstep too; `npm install` there writes the lockfile, once that version is out. */
const pages = ['app', 'demo/rentals-ui'], ours = /("@clorat\/tarol-[a-z]+": ")([^"]+)/g;
export function versionOf(tag) { const v = tag.replace(/^refs\/tags\//, '').replace(/^v/, ''); if (!pattern.test(v)) throw new Error(`not a release tag: ${tag}`); return v; }
const baseOf = v => pattern.exec(v)[1];
/** The version in the lines that say what to install. */
const installs = /(@clorat\/tarol-lens@|Include="Tarol\.Lens" Version=")(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]*[0-9A-Za-z])?)/g;

export function section(root, heading) {
    const m = new RegExp(`^## \\[${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\][^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')); return m ? m[1].trim() : null;
}
export function setVersion(root, version) {
    versionOf(version); const edit = (f, change) => writeFileSync(join(root, f), change(readFileSync(join(root, f), 'utf8')));
    for (const f of manifests) edit(f, t => t.replace(/("version": ")[^"]+/, `$1${version}`));
    edit('package-lock.json', t => { const j = JSON.parse(t); j.version = j.packages[''].version = version; return JSON.stringify(j, null, 2) + '\n'; });
    edit(props, t => t.replace(/(<TarolVersion>)[^<]+/, `$1${version}`)); for (const f of readmes) edit(f, t => t.replace(installs, `$1${version}`)); for (const f of pages) edit(`${f}/package.json`, t => t.replace(ours, `$1${version}`));
}
export function problems(root, version, { dryRun = false } = {}) {
    const found = [], text = f => readFileSync(join(root, f), 'utf8'), pkg = JSON.parse(text('npm/package.json'));
    for (const f of [...manifests, 'package-lock.json']) { const v = JSON.parse(text(f)).version; if (v !== version) found.push(`${f}: version ${v}, the release is ${version}`); }
    const tarol = /<TarolVersion>([^<]*)</.exec(text(props))?.[1]; if (tarol !== version) found.push(`${props}: TarolVersion ${tarol}, the release is ${version}`);
    for (const f of readmes) for (const [, , v] of text(f).matchAll(installs)) if (v !== version) found.push(`${f}: tells to install ${v}, the release is ${version}`);
    for (const f of pages) for (const l of ['package.json', 'package-lock.json']) { const old = new Set([...text(`${f}/${l}`).matchAll(ours)].map(m => m[2]).filter(v => v !== version)); if (old.size) found.push(`${f}/${l}: uses tarol-svelte ${[...old].join(', ')}, the release is ${version}${l === 'package.json' ? '' : ' (npm install there)'}`); }
    if (pkg.publishConfig?.registry !== registry) found.push(`npm/package.json: publishConfig.registry must be ${registry}`);
    if (pkg.dependencies || pkg.scripts) found.push('npm/package.json: has dependencies or scripts');
    const built = 'npm/dist/tarol-lens.js'; if (!existsSync(join(root, built))) found.push(`${built}: missing (eng/build.sh)`);
    if (!dryRun && section(root, baseOf(version)) === null) found.push(`CHANGELOG.md has no "## [${baseOf(version)}]" section`);
    return found;
}
export function notes(root, version, { dryRun = false } = {}) {
    const text = section(root, baseOf(version)) ?? (dryRun ? section(root, 'Unreleased') : null); if (text === null) throw new Error(`CHANGELOG.md has no "## [${baseOf(version)}]" section`);
    return [`## Tarol Lens ${version}`, '', `For products on Tarol \`${version}\`.`, '', text, '', '### Install', '', '```bash', `npm install --save-dev --save-exact @clorat/tarol-lens@${version}   # the command: show, live, test`,
        `dotnet add package Tarol.Lens --version ${version}                  # only for a host the lens doesn't start (Aspire, the IDE)`, '```', ''].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [command, arg = '', ...rest] = process.argv.slice(2), dryRun = rest.includes('--dry-run'), root = new URL('..', import.meta.url).pathname;
    try {
        if (command === 'version') console.log(versionOf(arg));
        else if (command === 'set-version') setVersion(root, arg);
        else if (command === 'check') { const l = problems(root, versionOf(arg), { dryRun }); for (const p of l) console.log(`${dryRun ? '::warning::' : '::error::'}${p}`); console.log(`release check ${arg}: ${l.length} problem(s)`); if (l.length && !dryRun) process.exit(1); }
        else if (command === 'notes') process.stdout.write(notes(root, versionOf(arg), { dryRun }));
        else { console.error('usage: release.mjs version <tag> | set-version <v> | check <v> [--dry-run] | notes <v> [--dry-run]'); process.exit(2); }
    } catch (e) { console.error(`::error::${e instanceof Error ? e.message : String(e)}`); process.exit(1); }
}
