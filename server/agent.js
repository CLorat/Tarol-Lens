// In the product's page, put there by the lens' proxy: what the person does and which requests follow. Plain script, before the app's.
(() => {
    const send = m => { navigator.sendBeacon('/__lens/ui', JSON.stringify({ ...m, at: Date.now() })); };
    const text = e => (e?.innerText ?? e?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const labelOf = e => e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') ?? '').split(' ').map(i => text(document.getElementById(i))).join(' ').trim() || (e.labels?.[0] && [...e.labels[0].childNodes].filter(n => n.nodeType === 3 || !n.matches?.('input,select,textarea,.t-field-hint')).map(text).join(' ').trim()) || text(e) || e.name || '';
    const roleOf = e => e.getAttribute('role') || ({ A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', SUMMARY: 'summary' })[e.tagName] || (e.tagName === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio', number: 'spinbutton', submit: 'button', search: 'searchbox' })[e.type] || 'textbox' : 'generic');
    const inside = e => { const d = e.closest('dialog,[role=dialog]'); return d ? labelOf(d).slice(0, 80) : undefined; };
    let act = 0, pressed, moved; const did = (what, e, x = {}) => { keys(); moved = undefined; send({ t: 'act', act: ++act, what, role: roleOf(e), name: labelOf(e).slice(0, 80), dialog: inside(e), row: text(e.closest('tr,[role=row]')).slice(0, 300) || undefined, size: [innerWidth, innerHeight], route: location.hash, ...x }); };
    // What a person works in by spot (a plan): a click counts by where it was, a key by how often. Dragging and the wheel are said, once until something else is done.
    const keys = () => { if (!pressed) return; const [e, value, times, timer] = pressed; pressed = undefined; clearTimeout(timer); did('key', e, { value, times }); }, field = e => e.target.closest?.('[role=application]'); let down;
    const moves = e => { if (moved !== e) { did('moves', e); moved = e; } };
    addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; }, true); addEventListener('wheel', e => { const x = field(e); if (x) moves(x); }, { capture: true, passive: true });
    addEventListener('keydown', e => { const x = field(e); if (x !== e.target || !x || e.ctrlKey || e.metaKey || e.altKey || /^(Tab|Shift|Escape)$/.test(e.key)) return; const value = e.shiftKey && e.key.length > 1 ? `Shift+${e.key}` : e.key; if (pressed?.[1] !== value || pressed[0] !== x) { keys(); pressed = [x, value, 0]; } pressed[2]++; clearTimeout(pressed[3]); pressed[3] = setTimeout(keys, 500); if (e.key === 'Enter') keys(); }, true);
    addEventListener('click', e => {
        const x = e.target.closest?.('button,a,[role=button],[role=link],[role=option],[role=menuitem],[role=tab],summary'), on = field(e); if (x && (!on || on.contains(x))) { did('click', x); return; } if (!on || !e.detail) return;
        if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) { moves(on); return; } const r = on.getBoundingClientRect(); did('point', on, { spot: [e.clientX - r.left - on.clientLeft, e.clientY - r.top - on.clientTop].map(Math.round) });
    }, true);
    addEventListener('change', e => { const x = e.target; if (!x.matches?.('input,select,textarea') || x.type === 'password') return; did(x.type === 'checkbox' || x.type === 'radio' ? 'click' : x.tagName === 'SELECT' ? 'select' : 'fill', x, { value: x.type === 'file' ? '(a file)' : x.tagName === 'SELECT' ? text(x.selectedOptions[0]) : x.value }); }, true);
    // An editor of formatted text is no field: it never says "change". What was typed is told when somebody leaves it, or sends it from within.
    // What the editor puts between the words (a picture that is on its way, with its button) is not typed: it can't be edited.
    const words = e => { const own = [...e.children].filter(x => x.getAttribute('contenteditable') !== 'false'); return (own.length < e.children.length ? own.map(x => x.innerText).join('\n') : e.innerText).replace(/\n{2,}/g, '\n').trim(); }; let typing;
    const typed = () => { if (!typing?.[0].isConnected) return; const [e, was] = typing, now = words(e); typing[1] = now; if (now !== was) did('fill', e, { value: now, rich: e.querySelector('h1,h2,h3,h4,h5,h6,ul,ol,table,img,b,strong,i,em,a') ? 'looks' : 'plain' }); };
    addEventListener('focusin', e => { let x = e.target.closest?.('[contenteditable]'); if (!x?.isContentEditable) return; while (x.parentElement?.isContentEditable) x = x.parentElement; if (typing?.[0] !== x) typing = [x, words(x)]; }, true);
    addEventListener('focusout', typed, true);
    // In a pane or a window of the lens it says where it is: a window goes on where the pane was, a pane where the window was, and a lens that was loaded again finds its windows.
    const [, own, key, lens] = /^lens-(pane|window):([^:]*):(http:\/\/(?:lens\.localhost|localhost|127\.0\.0\.1)(?::\d+)?)$/.exec(window.name) ?? [], to = own === 'window' ? window.opener : own ? window.parent : null;
    if (to) { const here = () => { if (!to.closed) to.postMessage({ lens: 'page', key, own: own === 'window', at: location.pathname + location.search + location.hash }, lens); }; here(); setInterval(here, 500); addEventListener('pagehide', here); }
    const real = window.fetch; let n = 0;
    window.fetch = async (input, init) => {
        const q = new Request(input, init); keys(); if (q.method !== 'GET' && (q.headers.get('content-type') ?? '').includes('json')) typed();
        const url = new URL(q.url), id = ++n, trace = (q.headers.get('traceparent') ?? '').split('-')[1];
        const body = q.method === 'GET' ? null : await (async () => { const c = q.clone(), type = c.headers.get('content-type') ?? ''; try { return type.includes('json') ? await c.json() : type.includes('form') ? Object.fromEntries(await Promise.all([...await c.formData()].map(async ([k, v]) => [k, typeof v === 'string' ? v : v.type.includes('json') ? JSON.parse(await v.text()) : '(a file)']))) : null; } catch { return null; } })();
        send({ t: 'request', id, act, method: q.method, path: url.pathname, query: url.search, trace, body });
        const began = performance.now(), r = await real(q);
        let problem; if (r.status >= 400) try { problem = await r.clone().json(); } catch { /* no body */ }
        let rows; if (r.ok && q.method === 'GET') try { const j = await r.clone().json(); rows = Array.isArray(j) ? j.length : j?.items?.length; } catch { /* not json */ }
        send({ t: 'response', id, act, method: q.method, path: url.pathname, trace, status: r.status, ms: Math.round(performance.now() - began), rows, code: problem?.code ?? Object.values(problem?.errors ?? {}).flat()[0], detail: problem });
        return r;
    };
})();
