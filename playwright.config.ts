import { defineConfig } from 'playwright/test';
// The tests share the stage's one clock and log, so they run one after another. They start the stage (after eng/build.sh); LENS=http://127.0.0.1:4800
// uses one that runs already.
export default defineConfig({
    testDir: 'tests', testMatch: '*.spec.ts', workers: 1, timeout: 40_000, use: { baseURL: process.env['PRODUCT_PROXY'] ?? 'http://127.0.0.1:4801', viewport: { width: 760, height: 800 } },
    ...(process.env['LENS'] ? {} : { webServer: { command: 'node eng/stage.mjs && exec node npm/dist/tarol-lens.js live artifacts/stage', wait: { stdout: /#rentals-live/ }, timeout: 60_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 } } }),
});
