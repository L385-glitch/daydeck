<script>
  // Home tab: today's tasks, split into quest work and other, with a timer on
  // each. Unfinished tasks from earlier days can be moved to today.
  import Icon from '../Icon.svelte';
  import EmptyState from '../EmptyState.svelte';
  import QuestChip from './QuestChip.svelte';
  import QuestSelect from './QuestSelect.svelte';
  import { api } from '../../lib/api.js';
  import { registerShortcut } from '../../lib/shortcuts.js';
  import { fmtDuration, fmtFullDate, relDay, todayIso, localDayIso, taskTitle } from '../../lib/util.js';
  import {
    quests,
    loadQuests,
    questById,
    timer,
    startTimer,
    stopTimer,
    entrySeconds,
    dayRange,
  } from '../../lib/quests.svelte.js';

  const today = todayIso();
  let tasks = $state([]);
  let entries = $state([]);
  let loaded = $state(false);
  let filter = $state('all'); // 'all' | 'none' | quest id
  let newTitle = $state('');
  let newQuest = $state(null);

  async function load() {
    const { from, to } = dayRange();
    try {
      const [t, e] = await Promise.all([
        api.get('/api/tasks?all=1'),
        api.get(`/api/quests/entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
        loadQuests(),
      ]);
      tasks = t;
      entries = e;
    } catch {
      /* offline: keep what we have */
    } finally {
      loaded = true;
    }
  }
  load();

  // Reload the day's log whenever a timer starts or stops (here or elsewhere).
  let lastRunning;
  $effect(() => {
    const id = timer.running?.id ?? null;
    if (lastRunning !== undefined && id !== lastRunning) load();
    lastRunning = id;
  });

  const day = (t) => (t.due ? t.due.slice(0, 10) : null);
  const doneToday = (t) => t.done && t.completed_at && localDayIso(t.completed_at) === today;
  const matches = (t) => filter === 'all' || (filter === 'none' ? !t.quest_id : t.quest_id === filter);

  const visible = $derived(
    tasks
      .filter((t) => (!t.done && day(t) && day(t) <= today) || doneToday(t))
      .filter(matches)
      .sort((a, b) => a.done - b.done || (day(a) < today) - (day(b) < today) || (a.due || '').localeCompare(b.due || '') || b.priority - a.priority)
  );
  const earlier = $derived(visible.filter((t) => !t.done && day(t) < today));
  const groups = $derived([
    { key: 'quest', label: 'Quest work', items: visible.filter((t) => t.quest_id) },
    { key: 'other', label: 'Other', items: visible.filter((t) => !t.quest_id) },
  ]);

  // Time tracked today (running timer included, ticking).
  const todaySecondsOf = (taskId) => {
    void timer.now;
    const { start, end } = dayRange();
    return entries.filter((e) => e.task_id === taskId).reduce((s, e) => s + entrySeconds(e, +start, +end, timer.now), 0);
  };
  const totals = $derived.by(() => {
    void timer.now;
    const { start, end } = dayRange();
    let all = 0;
    let quest = 0;
    for (const e of entries) {
      const s = entrySeconds(e, +start, +end, timer.now);
      all += s;
      if (e.quest_id) quest += s;
    }
    return { all, quest };
  });

  const activeList = $derived(quests.list.filter((q) => q.status === 'active'));

  async function toggle(t) {
    await api.patch(`/api/tasks/${t.id}`, { done: !t.done });
    if (!t.done && timer.running?.task_id === t.id) await stopTimer();
    load();
  }

  async function play(t) {
    if (timer.running?.task_id === t.id) await stopTimer();
    else await startTimer({ task_id: t.id });
    load();
  }

  const toToday = (t) => api.patch(`/api/tasks/${t.id}`, { due: today + (t.due.length > 10 ? t.due.slice(10) : '') });
  async function moveToToday(t) {
    await toToday(t);
    load();
  }
  async function moveAll() {
    for (const t of earlier) await toToday(t);
    load();
  }

  async function add(e) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    newTitle = '';
    await api.post('/api/tasks', { title, due: today, quest_id: newQuest });
    load();
  }

  function pickFilter(f) {
    filter = f;
    if (typeof f === 'number') newQuest = f;
  }

  $effect(() => registerShortcut('new', () => document.getElementById('quest-home-new')?.focus()));
</script>

<div class="flex flex-wrap items-baseline justify-between gap-2">
  <p class="text-sm text-zinc-400">{fmtFullDate()}</p>
  <p class="text-xs text-zinc-500 tabular-nums">
    Tracked today: <span class="text-zinc-300">{fmtDuration(totals.all * 1000)}</span>
    {#if totals.all}· quest work {fmtDuration(totals.quest * 1000)}{/if}
  </p>
</div>

{#if activeList.length}
  <div class="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by quest">
    {#each [['all', 'All'], ...activeList.map((q) => [q.id, `${q.icon ? `${q.icon} ` : ''}${q.title}`, q.color]), ['none', 'Other']] as [id, label, color] (id)}
      <button
        type="button"
        class="tap chip cursor-pointer !px-2 !py-1 text-xs {filter === id ? 'bg-zinc-700/70 text-zinc-100 ring-zinc-500' : 'bg-zinc-900 text-zinc-400 ring-zinc-800 hover:text-zinc-200'}"
        aria-pressed={filter === id}
        onclick={() => pickFilter(id)}
      >
        {#if color}<span class="h-2 w-2 rounded-full" style="background: {color}"></span>{/if}
        {label}
      </button>
    {/each}
  </div>
{/if}

<form class="card mt-4 flex flex-col gap-2 p-3 sm:flex-row" onsubmit={add}>
  <input id="quest-home-new" class="input flex-1" placeholder="Add a task for today…" bind:value={newTitle} />
  {#if activeList.length}<QuestSelect bind:value={newQuest} cls="sm:w-44" />{/if}
  <button class="btn btn-primary" type="submit">Add</button>
</form>

{#if earlier.length > 1}
  <div class="mt-4 flex items-center justify-between gap-3 rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-rose-200 ring-1 ring-rose-500/25">
    <span>{earlier.length} unfinished tasks from earlier days</span>
    <button type="button" class="btn btn-ghost !py-1 text-xs" onclick={moveAll}>Move all to today</button>
  </div>
{/if}

{#if loaded && !visible.length}
  <div class="card mt-4">
    <EmptyState
      icon="sun"
      title="Nothing planned for today"
      text="Add a task above, or plan your week in Plan. Tasks due today show up here, ready to time."
      secondary={{ label: 'Open Plan', href: '#/quests/plan' }}
    />
  </div>
{/if}

<div class="mt-4 flex flex-col gap-5">
  {#each groups as g (g.key)}
    {#if g.items.length}
      <section>
        <h2 class="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{g.label} · {g.items.filter((t) => !t.done).length}</h2>
        <ul class="flex flex-col gap-1">
          {#each g.items as t (t.id)}
            {@const running = timer.running?.task_id === t.id}
            {@const secs = todaySecondsOf(t.id)}
            <li class="card flex items-center gap-3 px-3 py-2 {running ? 'ring-indigo-500/50' : ''}">
              <button
                type="button"
                class="tap grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full ring-1 transition-colors {t.done ? 'bg-emerald-500/20 ring-emerald-500/60 text-emerald-400' : 'ring-zinc-700 hover:ring-indigo-400'}"
                aria-label={t.done ? `Mark “${taskTitle(t)}” not done` : `Mark “${taskTitle(t)}” done`}
                onclick={() => toggle(t)}
              >
                {#if t.done}<Icon name="check" cls="w-3 h-3" />{/if}
              </button>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm {t.done ? 'text-zinc-600 line-through' : 'text-zinc-200'}">{taskTitle(t)}</span>
                {#if g.key === 'quest' && filter === 'all'}
                  <span class="mt-0.5 block sm:hidden"><QuestChip quest={questById(t.quest_id)} /></span>
                {/if}
              </span>
              {#if g.key === 'quest' && filter === 'all'}
                <span class="hidden sm:inline-flex"><QuestChip quest={questById(t.quest_id)} /></span>
              {/if}
              {#if !t.done && day(t) < today}
                <span class="chip ring-rose-500/30 bg-rose-500/10 text-rose-300">{relDay(day(t))}</span>
                <button type="button" class="btn btn-ghost !px-1.5 !py-0.5 text-[11px]" onclick={() => moveToToday(t)} title="Move to today">→ Today</button>
              {:else if t.due && t.due.length > 10}
                <span class="chip ring-zinc-700 bg-zinc-800/50 text-zinc-400">{t.due.slice(11, 16)}</span>
              {/if}
              {#if secs >= 60}
                <span class="text-[11px] tabular-nums text-zinc-500" title="Tracked today">{fmtDuration(secs * 1000)}</span>
              {/if}
              {#if !t.done}
                <a href="#/quests/focus?task={t.id}" class="btn btn-ghost !p-1.5 text-zinc-500" aria-label="Focus on “{taskTitle(t)}”" title="Focus"><Icon name="target" cls="w-4 h-4" /></a>
                <button
                  type="button"
                  class="btn !p-1.5 {running ? 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30' : 'btn-ghost text-indigo-300'}"
                  aria-label={running ? `Stop timer on “${taskTitle(t)}”` : `Start timer on “${taskTitle(t)}”`}
                  title={running ? 'Stop' : 'Start timer'}
                  onclick={() => play(t)}
                >
                  <Icon name={running ? 'stop' : 'play'} cls="w-4 h-4" />
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/each}
</div>
