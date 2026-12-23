<script>
  // Quests on Today: one row per active quest — its hours this week (against
  // its weekly target, if it has one) and the next open task with ▶ to focus
  // on it (only tasks are focused on; the quest's name opens Quests). ▶ starts
  // the timer right here; the quest being worked on gets the running light. A
  // task already shown by a widget above isn't repeated: the quest shows its
  // next one instead (lib/todayClaims). Answers "I have an hour, what do I push forward?". A quest without
  // open tasks offers "Add the next step" instead of a timer, so quests get
  // split into tasks. Loads its own data (quests + open tasks).
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';
  import { todayIso, taskTitle, relDay } from '../../lib/util.js';
  import { quests, loadQuests, activeQuests, fmtHours, timer, watchTimer, startTimer, stopTimer } from '../../lib/quests.svelte.js';
  import { claimedBefore, claimTasks, releaseTasks, widgetTitle } from '../../lib/todayClaims.svelte.js';

  const today = todayIso();
  let tasks = $state([]);
  let loaded = $state(false);
  let adding = $state(null); // quest id with the "next step" field open
  let stepText = $state('');
  let saving = $state(false);
  let error = $state('');

  $effect(() => watchTimer());

  async function load() {
    try {
      const [t] = await Promise.all([api.get('/api/tasks'), loadQuests()]);
      tasks = t;
    } catch {
      /* offline: keep what we have */
    } finally {
      loaded = true;
    }
  }
  load();
  $effect(() => onRefresh(load));

  // Next task of a quest: overdue/today first, then by date, undated last
  // (the server already sorts by date, undated last).
  const openOf = (q) => tasks.filter((t) => t.quest_id === q.id && !t.done && t.kind !== 'exam');

  const rows = $derived.by(() => {
    const taken = claimedBefore('quests');
    return activeQuests().map((q) => {
      const target = Number(q.weekly_hours) || 0;
      const secs = (q.range_seconds || 0) + (timer.running?.quest_id === q.id ? runningExtra() : 0);
      const open = openOf(q);
      const next = open.find((t) => !taken.has(t.id)) || null;
      // All its open tasks are shown above: say where.
      const elsewhere = !next && open.length ? widgetTitle(taken.get(open[0].id)) : null;
      return { q, next, open: open.length, elsewhere, secs, target, pct: target ? Math.min(100, (secs / 3600 / target) * 100) : 0 };
    });
  });
  $effect(() => claimTasks('quests', rows.filter((r) => r.next).map((r) => r.next.id)));
  $effect(() => () => releaseTasks('quests'));

  async function play(t) {
    try {
      if (timer.running?.task_id === t.id) await stopTimer();
      else await startTimer({ task_id: t.id });
    } catch {
      /* offline */
    }
  }

  // The running entry's time since the quests were loaded is not in
  // range_seconds yet; count it so the hours move while you work.
  let loadedAt = Date.now();
  function runningExtra() {
    const startedMs = Date.parse(timer.running.started_at);
    return Math.max(0, Math.floor((timer.now - Math.max(startedMs, loadedAt)) / 1000));
  }
  $effect(() => {
    void quests.list;
    loadedAt = Date.now();
  });

  const isRunning = (t) => timer.running?.task_id === t.id;

  function openStep(q) {
    adding = q.id;
    stepText = '';
    error = '';
  }
  async function addStep(e, q) {
    e.preventDefault();
    const title = stepText.trim();
    if (!title || saving) return;
    saving = true;
    try {
      await api.post('/api/tasks', { title, quest_id: q.id });
      adding = null;
      await load();
    } catch (err) {
      error = `Couldn’t add it: ${err.message}`;
    } finally {
      saving = false;
    }
  }
</script>

{#if !loaded}
  <p class="py-4 text-center text-xs text-zinc-600">Loading…</p>
{:else if !rows.length}
  <div class="py-3 text-center">
    <p class="text-xs text-zinc-500">No active quests.</p>
    <a href="#/quests/quests" class="mt-2 inline-block text-xs text-indigo-300 hover:text-indigo-200">Create a quest →</a>
  </div>
{:else}
  <ul class="space-y-2.5">
    {#each rows as { q, next, open, elsewhere, secs, target, pct } (q.id)}
      {@const questRunning = timer.running?.quest_id === q.id}
      <li class="min-w-0 rounded-lg {questRunning ? 'dd-running-ring -mx-1.5 px-1.5 py-1' : ''}" style="--dd-ring: {q.color}">
        <div class="flex items-center gap-2">
          <span class="h-2 w-2 shrink-0 rounded-full" style="background: {q.color}"></span>
          <a href="#/quests/quests" class="min-w-0 flex-1 truncate text-[13px] font-medium text-zinc-200 hover:text-white" title="Open {q.title} in Quests">
            {q.icon ? `${q.icon} ` : ''}{q.title}
          </a>
          <span class="shrink-0 text-[11px] tabular-nums text-zinc-500" title="This week">
            {fmtHours(secs)}{target ? ` / ${fmtHours(target * 3600)}` : ''}
          </span>
        </div>
        {#if target}
          <div class="ml-4 mt-1 h-1 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true">
            <div class="h-full rounded-full" style="width: {pct}%; background: {q.color}"></div>
          </div>
        {/if}

        {#if next}
          <div class="ml-4 mt-1 flex items-center gap-2">
            <span class="min-w-0 flex-1 truncate text-[12px] text-zinc-400" title={taskTitle(next)}>
              {taskTitle(next)}
              {#if next.due}<span class="text-zinc-600"> · {next.due.slice(0, 10) < today ? 'overdue' : relDay(next.due.slice(0, 10))}</span>{/if}
              {#if open > 1}<span class="text-zinc-600"> · +{open - 1}</span>{/if}
            </span>
            <button
              type="button"
              class="tap grid h-6 w-6 shrink-0 place-items-center rounded-full {isRunning(next) ? 'bg-rose-500/15 text-rose-300' : 'text-zinc-400 hover:bg-zinc-800 hover:text-indigo-300'}"
              aria-label={isRunning(next) ? `Stop the timer on “${next.title}”` : `Start the timer on “${next.title}”`}
              title={isRunning(next) ? 'Stop' : 'Focus on this task — the timer starts here'}
              onclick={() => play(next)}
            >
              <Icon name={isRunning(next) ? 'stop' : 'play'} cls="w-3 h-3" />
            </button>
          </div>
        {:else if elsewhere}
          <p class="ml-4 mt-1 text-[12px] text-zinc-600">{open} open · next one is in {elsewhere}</p>
        {:else if adding === q.id}
          <form class="ml-4 mt-1 flex gap-1.5" onsubmit={(e) => addStep(e, q)}>
            <!-- svelte-ignore a11y_autofocus -->
            <input
              class="input min-w-0 flex-1 !py-1 text-xs"
              placeholder="Next step, e.g. Outline chapter 2"
              bind:value={stepText}
              autofocus
              onkeydown={(e) => e.key === 'Escape' && (adding = null)}
              aria-label="Next step for {q.title}"
            />
            <button class="btn btn-ghost shrink-0 px-2 !py-1" type="submit" disabled={saving || !stepText.trim()} aria-label="Add"><Icon name="plus" cls="w-3.5 h-3.5" /></button>
          </form>
        {:else}
          <button type="button" class="ml-4 mt-1 flex items-center gap-1 text-[12px] text-zinc-500 hover:text-indigo-300" onclick={() => openStep(q)}>
            <Icon name="plus" cls="w-3 h-3" /> Add the next step
          </button>
        {/if}
      </li>
    {/each}
  </ul>
  {#if error}<p class="mt-2 text-[11px] text-rose-400" role="alert">{error}</p>{/if}
{/if}
