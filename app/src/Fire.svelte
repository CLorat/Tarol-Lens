<!-- "As if" an event had happened: its values to change. What the reactions do with it is recorded, the event is not. -->
<script lang="ts">
    import type { Msg } from './live';
    import { isText, paragraphsOf, plainOf, typed } from './texts';
    import { isPlace, isPlan, planWords, type Offer, type RawPlace } from './plans';
    import Spot from './Spot.svelte';
    let { event, title, texts = {}, places = {}, ask, close }: { event: Msg; title: string; /** Its members that are formatted texts, and whether each may be absent, as the model says. */ texts?: Record<string, boolean>; /** Its members that are places on a plan: what each may be told to be on, and whether it may be absent. */ places?: Record<string, { offers: Offer[]; optional: boolean }>; ask: (m: Record<string, unknown>) => void; close: () => void } = $props();
    // svelte-ignore state_referenced_locally
    const was = event['data'] as Record<string, unknown>, formatted = (k: string) => isText(was[k]) || was[k] === null && k in texts, placed = (k: string) => isPlace(was[k]) || was[k] === null && k in places, plain = (v: unknown) => typeof v === 'string' ? v : isPlan(v) ? planWords(v) : isText(v) ? paragraphsOf(v)?.join('\n') ?? plainOf(v) : JSON.stringify(v);
    /** As it stands in its field. An absent text is an empty field, and an empty field is an absent one where it may be. */
    const before = (k: string) => was[k] === null && formatted(k) ? '' : plain(was[k]), text = (k: string, v: string) => !v.trim() && texts[k] ? null : typed(v, isText(was[k]) ? was[k] : undefined, () => crypto.randomUUID().slice(0, 8));
    let values: Record<string, string> = $state(Object.fromEntries(Object.keys(was).map(k => [k, before(k)]))), wrong = $state(''), spots: Record<string, RawPlace | null> = $state.raw(Object.fromEntries(Object.keys(was).filter(placed).map(k => [k, was[k] as RawPlace | null])));
    const fire = (e: SubmitEvent) => {
        e.preventDefault(); wrong = ''; const data: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(values)) if (placed(k)) data[k] = spots[k] ?? null; else if (v === before(k)) data[k] = was[k]; else if (formatted(k)) data[k] = text(k, v); else if (typeof was[k] === 'string') data[k] = v; else try { data[k] = JSON.parse(v); } catch { if (was[k] === null) data[k] = v; else { wrong = `${k}: ${typeof was[k]} expected`; return; } }
        ask({ what: 'as-if', event: event['id'], data }); close();
    };
</script>
<form class="made fire" onsubmit={fire}>
    <header><b>As if {title} had happened</b><button type="button" onclick={close} aria-label="Close">✕</button></header>
    <p>It goes to its reactions as a new event. It isn’t recorded itself; what the reactions do is.</p>
    <div>{#each Object.keys(values) as k (k)}{#if placed(k)}<div class="of"><b>{k}</b><Spot bind:value={() => spots[k] ?? null, v => { spots = { ...spots, [k]: v }; }} offers={places[k]?.offers ?? []} none={!places[k] || places[k].optional ? 'on no plan' : undefined} was={was[k] as RawPlace | null} /><small>It is not checked: nothing is recorded of it. Offered are the plans that were recorded here.</small></div>{:else if isPlan(was[k])}<div class="of"><b>{k}</b><span>{values[k]}</span><small>It stays as it is: its pictures are files of the product.</small></div>{:else}<label>{k}{#if formatted(k)}<textarea bind:value={values[k]} rows="4"></textarea><small>{!isText(was[k]) || paragraphsOf(was[k]) ? 'Each line is a paragraph.' : 'It stays as it is, unless you write here: then it is plain paragraphs, a line for each.'}</small>{:else}<input bind:value={values[k]} />{/if}</label>{/if}{/each}{#if !Object.keys(values).length}<span>This event carries no values.</span>{/if}</div>
    {#if wrong}<p class="why">{wrong}</p>{/if}
    <footer><button class="main">Fire</button></footer>
</form>
