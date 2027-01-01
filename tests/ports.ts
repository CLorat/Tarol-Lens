// Ports for a test that runs beside others.
import { createServer } from 'node:net';
const free = (port: number) => new Promise<boolean>(ok => { const s = createServer(); s.on('error', () => { ok(false); }).listen(port, '127.0.0.1', () => { s.close(() => { ok(true); }); }); });
/** Two free ports side by side: a stage takes the next one for the product's page. They lie below those the machine gives out by itself, or another test's connection could take one in between. */
export async function freePair(): Promise<number> { for (;;) { const port = 20_000 + 2 * Math.floor(Math.random() * 5000); if (await free(port) && await free(port + 1)) return port; } }
