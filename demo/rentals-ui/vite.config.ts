import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
const model = resolve(import.meta.dirname, '../../../Tarol-Language/examples/rentals/ui/src/lib');
// The host's routes start at its root; the app calls them under /api.
const proxy = { '/api': { target: 'http://127.0.0.1:5090', rewrite: (p: string) => p.replace(/^\/api/, '') }, '/tarol': 'http://127.0.0.1:5090' };
export default defineConfig({ plugins: [svelte()], build: { target: 'es2022' }, resolve: { alias: { $model: model }, dedupe: ['svelte', '@clorat/tarol-client', '@clorat/tarol-components', '@clorat/tarol-svelte', '@clorat/tarol-design', '@clorat/tarol-richtext'] }, preview: { port: 5174, strictPort: true, proxy } });
