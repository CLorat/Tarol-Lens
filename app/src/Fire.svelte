<!-- "As if" an event had happened: its values to change. What the reactions do with it is recorded, the event is not. -->
<script lang="ts">
    import type { Msg } from './live';
    let { event, title, ask, close }: { event: Msg; title: string; ask: (m: Record<string, unknown>) => void; close: () => void } = $props();
    // svelte-ignore state_referenced_locally
    const was = event['data'] as Record<string, unknown>, plain = (v: unknown) => typeof v === 'string' ? v : JSON.stringify(v);
    let values: Record<string, string> = $state(Object.fromEntries(Object.entries(was).map(([k, v]) => [k, plain(v)]))), wrong = $state('');
    const fire = (e: SubmitEvent) => {
        e.preventDefault(); wrong = ''; const data: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(values)) if (v === plain(was[k])) data[k] = was[k]; else if (typeof was[k] === 'string') data[k] = v; else try { data[k] = JSON.parse(v); } catch { if (was[k] === null) data[k] = v; else { wrong = `${k}: ${typeof was[k]} expected`; return; } }
        ask({ what: 'as-if', event: event['id'], data }); close();
    };
</script>
<form class="made fire" onsubmit={fire}>
    <header><b>As if {title} had happened</b><button type="button" onclick={close} aria-label="Close">✕</button></header>
    <p>It goes to its reactions as a new event. It isn’t recorded itself; what the reactions do is.</p>
    <div>{#each Object.keys(values) as k (k)}<label>{k}<input bind:value={values[k]} /></label>{/each}{#if !Object.keys(values).length}<span>This event carries no values.</span>{/if}</div>
    {#if wrong}<p class="why">{wrong}</p>{/if}
    <footer><button class="main">Fire</button></footer>
</form>
