// Films the running stage and keeps the run for the page's offline mode.   node tools/stage-film.cjs <out folder>
// Needs ./run.sh. Writes lens-live.mp4, pictures at twice the size, and public/data/rentals-run.json (the log and the product's frames).
const { chromium } = require('playwright'); const fs = require('node:fs'), { execFileSync } = require('node:child_process'), { createHash } = require('node:crypto');
const W = 1440, H = 810, LENS = 'http://127.0.0.1:4800';
(async () => {
    const out = process.argv[2], dir = `${out}/.live`; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    await fetch(`${LENS}/log`, { method: 'DELETE' });
    const b = await chromium.launch({ args: ['--force-device-scale-factor=2', `--window-size=${W},${H}`] }), page = await (await b.newContext({ viewport: null, colorScheme: 'light' })).newPage(); page.setDefaultTimeout(9000);
    let bad = 0; page.on('pageerror', e => { bad++; console.log(e.message); });
    await page.goto(`${LENS}/#rentals-live`); const f = page.frameLocator('iframe'); await f.getByRole('button', { name: 'Start rental' }).waitFor();
    await page.evaluate(() => { const c = document.createElement('div'); c.id = 'pointer'; c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-7 1-4 7z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>'; c.style.cssText = 'position:fixed;left:0;top:0;z-index:99;pointer-events:none;transform:translate(420px,420px);transition:transform .45s ease'; const t = document.createElement('div'); t.id = 'caption'; t.style.cssText = 'position:fixed;inset:0 0 auto 0;height:48px;z-index:98;background:#16171a;color:#fff;font:600 19px/48px var(--sans);text-align:center;pointer-events:none'; document.body.append(c, t); });
    const cdp = await page.context().newCDPSession(page), frames = [];
    cdp.on('Page.screencastFrame', x => { const n = `${String(frames.length).padStart(5, '0')}.jpg`; frames.push([n, x.metadata.timestamp]); fs.writeFileSync(`${dir}/${n}`, Buffer.from(x.data, 'base64')); void cdp.send('Page.screencastFrameAck', { sessionId: x.sessionId }).catch(() => {}); });
    const hold = ms => page.waitForTimeout(ms), say = t => page.evaluate(t => { document.getElementById('caption').textContent = t; }, t);
    const click = async l => { const r = await l.boundingBox(), x = r.x + Math.min(r.width / 2, 60), y = r.y + r.height / 2; await page.evaluate(([x, y]) => { document.getElementById('pointer').style.transform = `translate(${x}px,${y}px)`; }, [x, y]); await hold(480); await l.click(); };
    const quiet = async () => { await hold(700); for (let i = 0; i < 80 && await page.locator('.live ol .todo').count(); i++) await hold(250); };
    const shot = async n => { await page.evaluate(() => { document.getElementById('caption').style.display = document.getElementById('pointer').style.display = 'none'; }); await page.screenshot({ path: `${out}/${n}.png` }); await page.evaluate(() => { document.getElementById('caption').style.display = document.getElementById('pointer').style.display = ''; }); };
    const until = async t => { await page.locator('.say b', { hasText: t }).waitFor(); await hold(650); };
    await say('Left: the real product. Right: what its host does, on the model it was generated from'); await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90 }); await hold(2600);
    await click(f.getByRole('button', { name: 'Start rental' })); const d = f.getByRole('dialog', { name: 'Start rental' }); await d.getByRole('textbox', { name: /^Bike/ }).pressSequentially('B-12', { delay: 110 }); await click(d.getByRole('button', { name: 'Start rental' }));
    await say('One click: the request, the command, its events, with the values the host recorded'); await until('Started'); await shot('live-start'); await quiet();
    await say('Back again in the same minute?'); await click(f.getByRole('button', { name: 'Actions' })); await click(f.getByRole('menuitem', { name: /^Return/ })); await click(f.getByRole('dialog').getByRole('button', { name: 'Return bike' }));
    await say('The host refuses, and the model shows the rule that did it'); await until("A bike can't"); await shot('live-refused'); await quiet(); await hold(900); await click(f.getByRole('dialog').getByRole('button', { name: 'Cancel' })); 
    await say('Let a day pass: nobody clicks, and the timer acts by itself'); await click(page.getByRole('button', { name: '+1 day' })); await until('MarkedOverdue'); await shot('live-by-itself'); await quiet();
    await say('Now the return works: price, invoice and lists follow'); await click(f.getByRole('button', { name: 'Actions' })); await click(f.getByRole('menuitem', { name: /^Return/ })); await click(f.getByRole('dialog').getByRole('button', { name: 'Return bike' })); await until('Issued'); await shot('live-invoice'); await quiet(); await hold(900);
    await say('Everything that happened, as a test of the model …'); await click(page.getByRole('button', { name: 'Model test' })); await hold(3300); await shot('live-model-test');
    await say('… and as a browser test that also checks the host'); await click(page.getByRole('button', { name: 'Browser test' })); await hold(3300); await shot('live-browser-test');
    const box = await page.locator('.product').boundingBox(), verdict = await page.locator('.agree').innerText(); await cdp.send('Page.stopScreencast'); const end = Date.now() / 1000; await b.close();
    fs.writeFileSync(`${dir}/list.txt`, frames.map(([n, t], i) => `file '${n}'\nduration ${Math.max(0.001, (frames[i + 1]?.[1] ?? Math.max(t + 0.5, end)) - t).toFixed(4)}`).join('\n') + `\nfile '${frames.at(-1)[0]}'\n`);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`, '-vf', 'fps=30,scale=1920:-2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${out}/lens-live.mp4`]);
    fs.mkdirSync(`${dir}/p`); const even = x => Math.round(x) * 2;
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', `${dir}/%05d.jpg`, '-vf', `crop=${even(box.width) - 2}:${even(box.height)}:${even(box.x)}:${even(box.y)},scale=900:-2`, '-q:v', '6', '-start_number', '0', `${dir}/p/%05d.jpg`]);
    const kept = []; let last = '', at = -1e9; for (const [n, t] of frames) { const j = fs.readFileSync(`${dir}/p/${n}`), h = createHash('sha1').update(j).digest('hex'), ms = Math.round(t * 1000); if (h === last || ms - at < 180) continue; last = h; at = ms; kept.push([ms, `data:image/jpeg;base64,${j.toString('base64')}`]); }
    const log = await (await fetch(`${LENS}/log`)).json(); fs.writeFileSync('public/data/rentals-run.json', JSON.stringify({ size: [box.width, box.height], frames: kept, log }));
    fs.rmSync(dir, { recursive: true }); console.log(frames.length, 'frames', kept.length, 'kept', bad, 'errors;', verdict, (fs.statSync('public/data/rentals-run.json').size / 1e6).toFixed(1), 'MB');
})().catch(e => { console.log(String(e).slice(0, 700)); process.exit(1); });
