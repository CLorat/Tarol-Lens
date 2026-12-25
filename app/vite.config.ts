import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
// Relative paths, so the build also runs below a folder. public/ holds only data of the products on this machine, private ones too:
// it must never get into the build, which is published.
export default defineConfig({ base: './', plugins: [svelte()], build: { chunkSizeWarningLimit: 900, copyPublicDir: false } });
