#!/usr/bin/env node
// Bundles tests/*.test.ts (they import Tarol-Language's sources) and runs them with node's test runner. After eng/build.sh.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { build } from 'esbuild';
process.chdir(new URL('..', import.meta.url).pathname);
const tests = readdirSync('tests').filter(f => f.endsWith('.test.ts'));
await build({ entryPoints: tests.map(f => `tests/${f}`), outdir: 'artifacts/tests', bundle: true, platform: 'node', format: 'esm', target: 'node22', sourcemap: 'inline', outExtension: { '.js': '.mjs' }, logLevel: 'warning', banner: { js: "import { createRequire as __r } from 'node:module'; const require = __r(import.meta.url);" } });
process.exit(spawnSync(process.execPath, ['--enable-source-maps', '--test', ...process.argv.slice(2), ...tests.map(f => `artifacts/tests/${f.replace(/ts$/, 'mjs')}`)], { stdio: 'inherit' }).status ?? 1);
