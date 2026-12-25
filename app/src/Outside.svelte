<!-- A system outside the product, played by hand: what the product asked it and waits for, and what it sends by itself. -->
<script lang="ts">
    import { show, type System } from './live';
    let { system, state, tell }: { system: { name: string; title: string; answers: string[]; sends: { what: string; about: boolean }[] }; state: System | undefined; tell: (path: string, body: object) => void } = $props();
    const calls = $derived([...state?.calls ?? []].reverse()), sent = $derived(state?.sent ?? []), free = $derived(system.sends.filter(s => !s.about)), own = $derived(sent.filter(s => s.call === undefined || !calls.some(c => c.n === s.call)));
    const send = (what: string, call?: number) => { tell('/system/send', { system: system.name, what, ...(call === undefined ? {} : { call }) }); };
</script>
{#snippet message(s: System['sent'][number])}<li class:no={s.ok === false}><b>{s.what}</b> <span>{s.answer ?? 'is on its way'}</span><button onclick={() => { tell('/system/again', { message: s.n }); }}>Send again</button></li>{/snippet}
<div class="outside" aria-label={system.title}>
    <header><h2>{system.title}</h2>{#if system.answers.length}<label>Answers <select value={state?.always ?? ''} onchange={e => { tell('/system/always', { system: system.name, answer: e.currentTarget.value || null }); }}><option value="">when I choose</option>{#each system.answers as a (a)}<option value={a}>always “{a}”</option>{/each}</select></label>{/if}</header>
    {#if free.length}<p>{#each free as s (s.what)}<button onclick={() => { send(s.what); }}>Send “{s.what}”</button>{/each}</p>{/if}
    {#if !calls.length}<p class="none">The product hasn’t asked anything yet.</p>{/if}
    <ul>{#each calls as c (c.n)}<li class:waits={c.waits}>
        <h3>{c.what}</h3><code>{c.method} {c.path}</code>
        {#if c.body && typeof c.body === 'object'}<div class="data">{#each Object.entries(c.body) as [k, v] (k)}<span><em>{k}</em> {show(v)}</span>{/each}</div>{/if}
        {#if c.waits}<p><strong>The product waits for the answer:</strong>{#each c.answers as a (a)}<button onclick={() => { tell('/system/answer', { call: c.n, answer: a }); }}>{a}</button>{/each}<button class="cut" onclick={() => { tell('/system/answer', { call: c.n }); }}>Hang up</button></p>
        {:else}<p class="was">{c.answer === 'came too late' || c.answer === '404' || c.answer === 'hangs up' ? { 'came too late': 'Nobody answered in time', '404': 'Not in tarol-lens.json: answered 404', 'hangs up': 'Hung up' }[c.answer] : `Answered “${c.answer}”`}</p>{/if}
        {#if !c.waits && system.sends.some(s => s.about)}<p>{#each system.sends.filter(s => s.about) as s (s.what)}<button onclick={() => { send(s.what, c.n); }}>Send “{s.what}”</button>{/each}</p>{/if}
        {#if sent.some(s => s.call === c.n)}<ul class="sent">{#each sent.filter(s => s.call === c.n) as s (s.n)}{@render message(s)}{/each}</ul>{/if}
    </li>{/each}</ul>
    {#if own.length}<h3>Sent by itself</h3><ul class="sent">{#each own as s (s.n)}{@render message(s)}{/each}</ul>{/if}
</div>
