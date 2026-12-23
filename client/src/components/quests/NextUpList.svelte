<script>
  // "Next up": open tasks ranked by importance (GET /api/quests/next) — a
  // close deadline first, then one next step per quest in the order of your
  // Direction (area → goal → quest), then the second steps, then the rest.
  // Each row: why it's here, ▶ to start the timer, and (with onPlan) "+ Today"
  // to plan it for today without changing its date. With `claimAs` (on Today)
  // tasks already shown by a widget above are skipped and the list fills up
  // with the next ones (lib/todayClaims).
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';
  import { todayIso, relDay, taskTitle } from '../../lib/util.js';
  import { timer, startTimer, stopTimer } from '../../lib/quests.svelte.js';
  import { claimedBefore, claimTasks, releaseTasks } from '../../lib/todayClaims.svelte.js';

  let { limit = 5, onPlan = null, plannedIds = new Set(), reload = 0, compact = false, claimAs = null } = $props();

  let all = $state([]);
  const items = $derived.by(() => {
    if (!claimAs) return all.slice(0, limit);
    const taken = claimedBefore(claimAs);
    return all.filter((t) => !taken.has(t.id)).slice(0, limit);
  });
  $effect(() => {
    if (claimAs) claimTasks(claimAs, items.map((t) => t.id));
  });
  $effect(() => () => claimAs && releaseTasks(claimAs));
  let loaded = $state(false);

  async function load() {
    try {
      // Ask for more than we show: some may be shown by a widget above.
      all = await api.get(`/api/quests/next?today=${todayIso()}&limit=${claimAs ? limit * 4 : limit}`);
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

  async function play(t) {
    if (timer.running?.task_id === t.id) await stopTimer();
    else await startTimer({ task_id: t.id });
  }
  const REASON = {
    overdue: { label: 'overdue', cls: 'bg-rose-500/10 text-rose-300 ring-rose-500/30' },
    due: { label: 'due', cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/30' },
  };
</script>

{#if !loaded}
  <p class="py-3 text-center text-xs text-zinc-600">Loading…</p>
{:else if !items.length}
  <p class="py-3 text-center text-xs text-zinc-500">Nothing open — all caught up.</p>
{:else}
  <ol class="flex flex-col {compact ? 'gap-1' : 'gap-1.5'}">
    {#each items as t, i (t.id)}
      {@const running = timer.running?.task_id === t.id}
      {@const r = REASON[t.reason]}
      <li class="flex items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-zinc-800/40 {running ? 'dd-running-ring' : ''}" style="--dd-ring: {t.why.quest?.color || '#6366f1'}">
        <span class="w-4 shrink-0 text-right text-[11px] tabular-nums text-zinc-600">{i + 1}</span>
        <span class="h-6 w-1 shrink-0 rounded-full" style="background: {t.why.quest?.color || '#3f3f46'}"></span>
        <a href="#/quests/focus?task={t.id}" class="min-w-0 flex-1" title="Focus on it">
          <span class="flex items-center gap-1.5">
            <span class="truncate text-[13.5px] text-zinc-100">{taskTitle(t)}</span>
            {#if r}<span class="chip shrink-0 !py-0 text-[10px] {r.cls}">{r.label} {relDay(t.due.slice(0, 10))}</span>{/if}
          </span>
          {#if t.why.quest}
            <span class="flex min-w-0 items-center gap-1 truncate text-[11px] text-zinc-500">
              <span class="truncate">{t.why.quest.title}</span>
              {#if t.why.goal}<span class="text-zinc-700">←</span><span class="truncate">{t.why.goal.title}</span>{/if}
              {#if t.why.area}<span class="text-zinc-700">←</span><span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {t.why.area.color}"></span><span class="truncate">{t.why.area.title}</span>{/if}
            </span>
          {/if}
        </a>
        {#if onPlan && !plannedIds.has(t.id)}
          <button type="button" class="btn btn-ghost shrink-0 !px-1.5 !py-1 text-[11px] text-zinc-400" title="Plan for today (its date stays)" onclick={() => onPlan(t)}><Icon name="plus" cls="w-3 h-3" />Today</button>
        {/if}
        <button
          type="button"
          class="tap grid h-7 w-7 shrink-0 place-items-center rounded-full {running ? 'bg-rose-500/15 text-rose-300' : 'text-zinc-400 hover:bg-zinc-800 hover:text-indigo-300'}"
          aria-label={running ? `Stop the timer on “${taskTitle(t)}”` : `Start the timer on “${taskTitle(t)}”`}
          onclick={() => play(t)}
        >
          <Icon name={running ? 'stop' : 'play'} cls="w-3.5 h-3.5" />
        </button>
      </li>
    {/each}
  </ol>
{/if}
