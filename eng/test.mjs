#!/usr/bin/env node
// Bundles tests/*.test.ts (they import Tarol-Language's sources) and runs them with node's test runner. After eng/build.sh.
//   node eng/test.mjs [texts.test.ts] [--test-…]      without a name: all of them
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { build } from 'esbuild';
process.chdir(new URL('..', import.meta.url).pathname);
const args = process.argv.slice(2), all = readdirSync('tests').filter(f => f.endsWith('.test.ts')), named = args.filter(a => all.includes(a)), tests = named.length ? named : all;
await build({ entryPoints: tests.map(f => `tests/${f}`), outdir: 'artifacts/tests', bundle: true, platform: 'node', format: 'esm', target: 'node22', sourcemap: 'inline', outExtension: { '.js': '.mjs' }, logLevel: 'warning', banner: { js: "import { createRequire as __r } from 'node:module'; const require = __r(import.meta.url);" } });
process.exit(spawnSync(process.execPath, ['--enable-source-maps', '--test', ...args.filter(a => !named.includes(a)), ...tests.map(f => `artifacts/tests/${f.replace(/ts$/, 'mjs')}`)], { stdio: 'inherit' }).status ?? 1);
