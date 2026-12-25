#!/usr/bin/env node
// The software bill of materials of a release: CycloneDX 1.6, JSON.
//   node eng/sbom.mjs <folder of the packed files> <version>     prints it (after eng/verify-packages.sh)
// Two packages: @clorat/tarol-lens has no dependencies, so what is inside it is listed (artifacts/bundled.json, written by eng/pack.mjs) at the
// lockfiles' versions and hashes, with Tarol-Language, whose sources are bundled; Tarol.Lens depends on Tarol. The same commit and files give
// the same bytes.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { versionOf } from './release.mjs';

const npm = (name, version) => `pkg:npm/${name.replaceAll('@', '%40')}@${version}`;
const licences = l => l ? { licenses: [/^[\w.+-]+$/.test(l) ? { license: { id: l } } : { expression: l }] } : {};
const AGPL = licences('AGPL-3.0-only');

/** `files`: the SHA-512 of the two packed files; `bundled`: folders of packages; `locks`: a folder's prefix → its package-lock.json. */
export function sbom({ files, bundled, locks, version, timestamp }) {
    if (!bundled.length) throw new Error('artifacts/bundled.json names no package (node eng/pack.mjs)');
    const top = `pkg:github/clorat/tarol-lens@v${version}`, own = npm('@clorat/tarol-lens', version), probe = `pkg:nuget/Tarol.Lens@${version}`, tarol = `pkg:nuget/Tarol@${version}`, language = `pkg:github/clorat/tarol-language@v${version}`;
    const hash = content => [{ alg: 'SHA-512', content }], components = new Map(), edges = new Map([[top, new Set([own, probe])], [own, new Set([language])], [probe, new Set([tarol])], [tarol, new Set()], [language, new Set()]]);
    components.set(own, { type: 'application', 'bom-ref': own, name: '@clorat/tarol-lens', version, hashes: hash(files.npm), ...AGPL, purl: own });
    components.set(probe, { type: 'library', 'bom-ref': probe, name: 'Tarol.Lens', version, hashes: hash(files.nuget), ...AGPL, purl: probe });
    components.set(tarol, { type: 'library', 'bom-ref': tarol, name: 'Tarol', version, ...AGPL, purl: tarol });
    components.set(language, { type: 'library', 'bom-ref': language, name: 'Tarol-Language', version, ...AGPL, purl: language });
    const refs = new Map();
    for (const path of bundled) {
        const [prefix, lock] = Object.entries(locks).find(([p]) => path.startsWith(p)) ?? [], folder = prefix && path.slice(prefix.length), p = lock?.packages[folder];
        if (!p?.integrity?.startsWith('sha512-')) throw new Error(`${path} has no sha512 integrity in its package-lock.json`);
        const name = folder.slice(folder.lastIndexOf('node_modules/') + 'node_modules/'.length), ref = npm(name, p.version); refs.set(path, { ref, prefix, p });
        components.set(ref, { type: 'library', 'bom-ref': ref, name, version: p.version, hashes: hash(Buffer.from(p.integrity.slice(7), 'base64').toString('hex')), ...licences(p.license), purl: ref });
        edges.set(ref, new Set()); edges.get(own).add(ref);
    }
    for (const { ref, prefix, p } of refs.values()) for (const name of Object.keys(p.dependencies ?? {})) { const on = refs.get(`${prefix}node_modules/${name}`); if (on) edges.get(ref).add(on.ref); }
    const byKey = ([a], [b]) => a < b ? -1 : 1;
    const body = {
        metadata: { timestamp, component: { type: 'application', 'bom-ref': top, name: 'Tarol Lens', version, ...AGPL, purl: top, externalReferences: [{ type: 'vcs', url: 'https://github.com/CLorat/tarol-lens' }] } },
        components: [...components].sort(byKey).map(([, c]) => c), dependencies: [...edges].sort(byKey).map(([ref, on]) => ({ ref, dependsOn: [...on].sort() })),
    };
    // a UUID (version 8, "custom") of the content: the same content, the same serial number
    const h = createHash('sha256').update(JSON.stringify(body)).digest('hex'), serial = `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
    return { $schema: 'http://cyclonedx.org/schema/bom-1.6.schema.json', bomFormat: 'CycloneDX', specVersion: '1.6', serialNumber: `urn:uuid:${serial}`, version: 1, ...body };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    try {
        const [feed, wanted] = process.argv.slice(2); if (!feed || !wanted) throw new Error('usage: sbom.mjs <folder of the packed files> <version>');
        const root = new URL('..', import.meta.url).pathname, version = versionOf(wanted), read = p => JSON.parse(readFileSync(join(root, p), 'utf8')), sha = f => createHash('sha512').update(readFileSync(join(feed, f))).digest('hex');
        process.stdout.write(`${JSON.stringify(sbom({
            files: { npm: sha(`clorat-tarol-lens-${version}.tgz`), nuget: sha(`Tarol.Lens.${version}.nupkg`) }, bundled: read('artifacts/bundled.json'),
            locks: { '../Tarol-Language/': read('../Tarol-Language/package-lock.json'), 'app/': read('app/package-lock.json') }, version,
            timestamp: new Date(Number(execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: root, encoding: 'utf8' })) * 1000).toISOString().replace('.000', ''),
        }), null, 2)}\n`);
    } catch (e) { console.error(`::error::sbom: ${e instanceof Error ? e.message : String(e)}`); process.exit(1); }
}
