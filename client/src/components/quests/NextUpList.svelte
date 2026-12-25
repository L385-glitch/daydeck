<script>
  // "What's next in your quests" on Home: open quest tasks ranked by
  // importance (GET /api/quests/next), without those in `exclude` (already in
  // today's list). "Today" plans one for today without changing its date.
  import { tr } from '../../i18n/index.js';
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';
  import { todayIso, relDayIn, taskTitle } from '../../lib/util.js';

  let { limit = 5, onPlan, exclude = new Set(), reload = 0 } = $props();

  let items = $state([]);
  let loaded = $state(false);
  const shown = $derived(items.filter((t) => !exclude.has(t.id)).slice(0, limit));

  async function load() {
    try {
      items = await api.get(`/api/quests/next?today=${todayIso()}&limit=50`);
    } catch {
      /* offline */
    } finally {
      loaded = true;
    }
  }
  $effect(() => {
    reload;
    load();
  });
  $effect(() => onRefresh(load));
</script>

{#if loaded && !shown.length}
  <p class="px-2 py-2 text-[13px] text-zinc-400">{tr('Nothing else open in your quests.')}</p>
{:else}
  <ul class="divide-y divide-zinc-800/70">
    {#each shown as t (t.id)}
      <li class="flex min-h-11 items-center gap-2.5 px-2 py-1.5">
        <span class="h-[7px] w-[7px] shrink-0 rounded-full" style="background: {t.why.quest?.color || '#3f3f46'}"></span>
        <span class="min-w-0 flex-1 text-sm text-zinc-200">{taskTitle(t)}<span class="text-[13px] text-zinc-500">{` ${t.why.quest?.title || ''}${t.due ? `, ${relDayIn(t.due)}` : ''}`}</span></span>
        <button type="button" class="btn btn-ghost shrink-0 !px-2 !py-1 text-[13px] text-zinc-300" title={tr('Do it today (its date stays)')} onclick={() => onPlan(t)}><Icon name="plus" cls="w-3.5 h-3.5" />{tr('Today')}</button>
      </li>
    {/each}
  </ul>
{/if}
