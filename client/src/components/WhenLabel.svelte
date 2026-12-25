<script>
  // What Daydeck understood of a date or repeat written in a task ("Wed 6 Jan,
  // 14:00"; "Every Monday", which makes it a routine), shown before saving, with
  // a way to keep the text as typed instead.
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import { repeatText } from '../lib/routines.js';
  import { whenLabel } from '../lib/util.js';

  let { due = null, routine = null, onclear = null } = $props();
</script>

<span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]" role="status">
  <span class="flex items-center gap-1.5 rounded-lg bg-indigo-500/15 px-2 py-1 text-indigo-100 ring-1 ring-indigo-500/40">
    <Icon name={routine ? 'routines' : 'calendar'} cls="w-3.5 h-3.5 shrink-0" />{routine ? tr('Routine: {repeat}', { repeat: repeatText(routine) }) : whenLabel(due)}
  </span>
  {#if routine}<span class="text-zinc-400">{tr('goes to Routines')}</span>{/if}
  {#if onclear}<button type="button" class="tap btn btn-ghost !px-2 !py-1 text-[13px] text-zinc-400" title={tr('Keep the text as I typed it')} onclick={onclear}>{routine ? tr('Not a routine') : tr('Not a date')}</button>{/if}
</span>
