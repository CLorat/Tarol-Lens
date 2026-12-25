#!/usr/bin/env node
// Builds npm/ (@clorat/tarol-lens): the command with the language bundled into one file, the viewer's pages, the script for the
// product's page, and the probe, the same assembly as in the NuGet package Tarol.Lens. The copied files are not committed.
//   node eng/pack.mjs [--server]      --server: only the command, when nothing else changed
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { notices } from './notices.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), pkg = join(root, 'npm'), dist = join(pkg, 'dist');
const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')), all = !process.argv.includes('--server');
const run = (cwd, command, ...args) => {
    try { execFileSync(command, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' }); } catch (e) { console.error(`${e.stdout ?? ''}\n${[command, ...args].join(' ')} failed`); process.exit(1); }
};
if (all) rmSync(dist, { recursive: true, force: true });
mkdirSync(join(root, 'artifacts'), { recursive: true });
const { metafile } = await build({
    absWorkingDir: root, metafile: true, entryPoints: [join(root, 'server', 'cli.ts')], outfile: join(dist, 'tarol-lens.js'), bundle: true, platform: 'node', format: 'esm', target: 'node22',
    legalComments: 'none', // the licences are in THIRD-PARTY-NOTICES.txt
    define: { LENS_VERSION: JSON.stringify(version) }, logLevel: 'warning',
    // a bundled CommonJS dependency calls require(): give the ES module one
    banner: { js: "#!/usr/bin/env node\nimport { createRequire as __lensRequire } from 'node:module';\nconst require = __lensRequire(import.meta.url);" },
});
cpSync(join(root, 'server', 'agent.js'), join(dist, 'agent.js'));
if (all) {
    if (!existsSync(join(root, 'app', 'node_modules'))) run(join(root, 'app'), 'npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund');
    run(join(root, 'app'), 'npx', 'vite', 'build', '--outDir', join(dist, 'pages'), '--emptyOutDir');
    run(root, 'dotnet', 'build', 'probe/Tarol.Lens', '-c', 'Release', '-v', 'q', '--nologo', '--no-incremental');
    mkdirSync(join(dist, 'probe'), { recursive: true }); cpSync(join(root, 'probe', 'Tarol.Lens', 'bin', 'Release', 'net11.0', 'Tarol.Lens.dll'), join(dist, 'probe', 'Tarol.Lens.dll'));
    // what the package contains of others: the bundle's packages, and the viewer's
    const bundled = new Set(); for (const [file, { bytesInOutput }] of Object.values(metafile.outputs).flatMap(o => Object.entries(o.inputs))) { const folder = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file)?.[0]; if (folder && bytesInOutput > 0) bundled.add(folder); }
    for (const p of ['svelte', '@fontsource-variable/ibm-plex-sans', '@fontsource/ibm-plex-mono']) bundled.add(join('app', 'node_modules', p));
    writeFileSync(join(root, 'artifacts', 'bundled.json'), JSON.stringify([...bundled].sort(), null, 2) + '\n');
    writeFileSync(join(pkg, 'THIRD-PARTY-NOTICES.txt'), notices(root, [...bundled].sort()));
    for (const f of ['LICENSE', 'NOTICE']) cpSync(join(root, f), join(pkg, f));
    rmSync(join(pkg, 'skills'), { recursive: true, force: true }); cpSync(join(root, 'skills'), join(pkg, 'skills'), { recursive: true });
}
console.log(`npm: @clorat/tarol-lens ${version}`);
