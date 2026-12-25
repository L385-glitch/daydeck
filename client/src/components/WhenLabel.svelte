<script>
  // What Daydeck understood of a date written in a task ("Wed 6 Jan, 14:00"),
  // shown before saving, with "Not a date" to keep the text as typed instead.
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import { whenLabel } from '../lib/util.js';

  let { due, repeat = null, onclear } = $props();
</script>

<span class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]" role="status">
  <span class="flex items-center gap-1.5 rounded-lg bg-indigo-500/15 px-2 py-1 text-indigo-100 ring-1 ring-indigo-500/40">
    <Icon name={repeat ? 'routines' : 'calendar'} cls="w-3.5 h-3.5 shrink-0" />{whenLabel(due, repeat)}
  </span>
  <button type="button" class="tap btn btn-ghost !px-2 !py-1 text-[13px] text-zinc-400" title={tr('Keep the text as I typed it')} onclick={onclear}>{tr('Not a date')}</button>
</span>
