<!-- The button that puts a part of the stage into a browser window of its own. -->
<script lang="ts">
    let { of, text, onclick }: { of: string; text?: string; onclick: () => void } = $props();
</script>
<button class="eject" {onclick} title="{of} in a window of its own" aria-label={text ? undefined : `${of} in a window of its own`}>{text}<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9 2h5v5M14 2 8 8M6 3H3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3" /></svg></button>
