import { defineConfig } from 'playwright/test';
// The stage has to run (./run.sh): the tests share its one clock and log, so they run one after another.
export default defineConfig({ testDir: 'tests', workers: 1, timeout: 40_000, use: { baseURL: process.env['PRODUCT_PROXY'] ?? 'http://127.0.0.1:4801', viewport: { width: 760, height: 800 } } });
