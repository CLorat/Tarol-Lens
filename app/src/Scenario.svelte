<!-- What happened, as a test of the model. It can be corrected here, which is how a mistake of the product is written down, and saved beside the model's other tests. -->
<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { Graph, Project } from './model';
    interface Wrong { line?: number; message: string; severity: 'error' | 'warning' }
    interface Answer { ok: boolean; why?: string; wrong?: Wrong[]; test?: string; file?: string; stale?: boolean }
    let { g, context, made, live, play, close }: { g: Graph; context: string; made: (name: string) => string; live: boolean; play: (context: string, test: string) => void; close: () => void } = $props();
    const free = () => { const taken = new Set(g.p.model.contexts.flatMap(c => c.tests.map(t => t.name))); let name = 'Recorded'; for (let n = 2; taken.has(name); n++) name = `Recorded${n}`; return name; };
    /** `own`: the text once it was corrected by hand; until then it follows what happens. */
    let name = $state(free()), own: string | undefined = $state(), saved: { text: string; test: string; file: string; stale: boolean } | undefined = $state.raw(), said: Answer | undefined = $state.raw(), copied = $state(false), busy = $state(false), looked: string | undefined = $state.raw();
    const text = $derived(own ?? made(name)), same = $derived(saved?.text === text), errors = $derived(said?.wrong?.filter(w => w.severity === 'error').length ?? 0);
    const named = (n: string) => { name = n; if (own !== undefined) own = own.replace(/^([ \t]*test[ \t]+)\w*/m, `$1${n}`); };
    const edited = (t: string) => { own = t; const n = /^[ \t]*test[ \t]+(\w+)/m.exec(t)?.[1]; if (n) name = n; };
    const tell = async (path: string, body: object): Promise<Answer> => { try { return await (await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as Answer; } catch { return { ok: false, why: 'The lens server does not answer.' }; } };
    let late: ReturnType<typeof setTimeout>, asked = 0;
    $effect(() => { const t = text; if (!live) return; clearTimeout(late); late = setTimeout(() => { const n = ++asked; void tell('/scenario/check', { context, text: t }).then(a => { if (n === asked) { said = a; looked = t; } }); }, 250); });
    onDestroy(() => { clearTimeout(late); });
    const save = async () => {
        busy = true; const t = text, n = ++asked, a = await tell('/scenario/save', { context, text: t, ...(saved ? { was: saved.text } : {}) }); if (n === asked) { said = a; looked = t; } busy = false;
        if (!a.ok) return; own = t; saved = { text: t, test: a.test!, file: a.file!, stale: !!a.stale };
        if (!a.stale) try { g.renew(await (await fetch(`data/${g.p.key}.json`)).json() as Project); } catch { said = { ok: false, why: 'It is saved, but the lens server does not answer any more.' }; }
    };
    const copy = () => { void navigator.clipboard.writeText(text).then(() => { copied = true; setTimeout(() => { copied = false; }, 1500); }); };
</script>
<div class="made scenario"><header><b>As a test of the model</b>{#if own !== undefined && !same}<button onclick={() => { own = undefined; }}>As it happened</button>{/if}<button onclick={copy}>{copied ? 'Copied' : 'Copy'}</button><button onclick={close} aria-label="Close">✕</button></header>
    {#if live}<p>Did the product do the wrong thing? Write here what should have happened: the test fails until the product does it.</p>
        <textarea aria-label="The test" spellcheck="false" wrap="off" rows={Math.min(18, text.split('\n').length + 1)} value={text} oninput={e => { edited(e.currentTarget.value); }}></textarea>
        {#if looked === text && said && !said.ok}<ul class="wrong" role="alert">{#if said.why}<li>{said.why}</li>{/if}{#each said.wrong ?? [] as w, i (i)}<li>{#if w.line}<b>Line {w.line}:</b>{' '}{/if}{w.message}</li>{/each}</ul>
        {:else if looked === text && said?.wrong?.length}<ul class="wrong hint">{#each said.wrong as w, i (i)}<li>{#if w.line}<b>Line {w.line}:</b>{' '}{/if}{w.message}</li>{/each}</ul>{/if}
        <footer><label>Name <input value={name} spellcheck="false" oninput={e => { named(e.currentTarget.value); }} /></label>
            {#if same}<button class="main" disabled={saved!.stale} onclick={() => { play(context, saved!.test); }}>Play it</button>{:else}<button class="main" disabled={busy || !said?.ok || errors > 0 || looked !== text} onclick={() => void save()}>Save in the model</button>{/if}
            {#if same}<small>In {saved!.file}. {saved!.stale ? 'The rest of the model has changed since the product started: start the lens again to play it.' : 'tarol generate makes a .NET test of it.'}</small>{:else if looked !== text}<small>checking …</small>{/if}</footer>
    {:else}<pre>{text}</pre>{/if}
</div>
