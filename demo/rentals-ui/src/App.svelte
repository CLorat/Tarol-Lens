<!--
  The whole app: the model's screens (Tarol-Language's screens.ts), the generated client's requests, rules and shapes
  (tarol-codegen's api.ts) and the model's texts. No screen-specific code.
-->
<script lang="ts">
  import type { TarolClient } from '@clorat/tarol-client';
  import { ScreenApp } from '@clorat/tarol-components';
  import { de as uiDe, en as uiEn, ThemeRoot } from '@clorat/tarol-design';
  import { setTarol } from '@clorat/tarol-svelte';
  import { untrack } from 'svelte';
  import { requests, rules, shapes } from '$model/api.ts';
  import { de, en } from '$model/tarol/messages.ts';
  import { app } from '$model/tarol/screens.ts';
  import type { Who } from './sign-in.js';

  const props: { client: TarolClient; who: Who } = $props();
  setTarol(untrack(() => props.client));
  const german = new URLSearchParams(location.search).get('lang') === 'de';
  const texts = german ? de : en;
</script>

<!-- the model's texts first: its error codes (Rental.BikeOut) and enum labels, then the components' -->
<ThemeRoot messages={german ? [de, uiDe] : [en, uiEn]}>
  <ScreenApp {app} api={{ requests, rules, shapes }} roles={props.who.roles} {texts} title="Rentals" navLabel="Screens">
    {#snippet actions()}<span class="who">{props.who.user}</span>{/snippet}
  </ScreenApp>
</ThemeRoot>

<style>
  .who {
    color: var(--t-color-fg-muted);
  }
</style>
