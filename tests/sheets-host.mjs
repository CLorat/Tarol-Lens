// A host that speaks the probe's two lines and does nothing: what one would record, the test says itself (sheets.spec.ts).
const lens = process.env.TAROL_LENS_URL, at = Date.now(), say = (...all) => fetch(`${lens}/probe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(all) });
const control = await fetch(`${lens}/control`);
await say({ t: 'host', routes: [], findings: null, webhooks: [] }, { t: 'state', at, clock: { running: false, now: new Date(at).toISOString(), ahead: 0 }, work: 'held', lists: 'run', behind: 0, waiting: [], others: 0 });
let rest = ''; const text = new TextDecoder();
for await (const chunk of control.body) {
    const lines = (rest + text.decode(chunk, { stream: true })).split('\n'); rest = lines.pop();
    for (const l of lines) if (l.startsWith('data: ')) await say({ t: 'answer', id: JSON.parse(l.slice(6)).id, ok: true });
}
