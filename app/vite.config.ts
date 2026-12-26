import { mkdirSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
/** The folders of the packages inside the viewer, for the notices in THIRD-PARTY-NOTICES.txt (eng/pack.mjs): what is bundled, not a list kept by hand. */
const bundled: Plugin = {
    name: 'bundled', apply: 'build',
    generateBundle(_, files) {
        const folders = Object.values(files).flatMap(f => f.type === 'chunk' ? f.moduleIds : []).map(id => /^\0?(.*node_modules\/(?:@[^/]+\/)?[^/]+)/.exec(id)?.[1]).filter(Boolean);
        mkdirSync('../artifacts', { recursive: true }); writeFileSync('../artifacts/viewer.json', JSON.stringify([...new Set(folders)].sort(), null, 2) + '\n');
    },
};
// Relative paths, so the build also runs below a folder. public/ holds only data of the products on this machine, private ones too:
// it must never get into the build, which is published.
export default defineConfig({ base: './', plugins: [svelte(), bundled], build: { chunkSizeWarningLimit: 900, copyPublicDir: false } });
