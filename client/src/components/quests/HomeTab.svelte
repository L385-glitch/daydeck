<script>
  // Home tab: today. On the left, what's on for today — tasks planned for
  // today (quest_plans) plus tasks due today or overdue, split into quest
  // work and other — each with its time today and a timer. On the right, the
  // day as a timeline: what got logged (solid, in the quest's colour) and the
  // focus time planned for later (faint).
  //
  // Adding here plans the new task for today: it gets no date of its own, so
  // nothing appears in the Calendar section (Quests is a layer over it).
  // Top / Bottom put it first or last in today's list.
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import EmptyState from '../EmptyState.svelte';
  import QuestChip from './QuestChip.svelte';
  import QuestSelect from './QuestSelect.svelte';
  import WeekGrid from './WeekGrid.svelte';
  import WhyLine from './WhyLine.svelte';
  import NextUpList from './NextUpList.svelte';
  import { direction, loadDirection } from '../../lib/direction.svelte.js';
  import { api } from '../../lib/api.js';
  import { registerShortcut } from '../../lib/shortcuts.js';
  import { fitBlocks } from '../../lib/calLayout.js';
  import { relDay, todayIso, localDayIso, taskTitle } from '../../lib/util.js';
  import { quests, loadQuests, questById, timer, watchTimer, startTimer, stopTimer, entrySeconds, dayRange, fmtHours, fmtClock } from '../../lib/quests.svelte.js';

  const OTHER_KEY = 'daydeck-quest-home-other';
  const today = todayIso();
  const midnight = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());

  let tasks = $state([]);
  let entries = $state([]);
  let plans = $state([]);
  let loaded = $state(false);
  let filter = $state('all'); // 'all' | quest id
  let filterOpen = $state(false);
  let showOther = $state(localStorage.getItem(OTHER_KEY) !== '0');
  let newQuestTitle = $state('');
  let newQuest = $state(null);
  let newOtherTitle = $state('');
  let error = $state('');
  let nextSeq = $state(0); // reloads Next up after changes here
  const NEXT_KEY = 'daydeck-quest-home-next';
  let showNext = $state(localStorage.getItem(NEXT_KEY) !== '0');
  $effect(() => {
    try {
      localStorage.setItem(NEXT_KEY, showNext ? '1' : '0');
    } catch {
      /* ignore */
    }
  });

  $effect(() => watchTimer());
  $effect(() => {
    try {
      localStorage.setItem(OTHER_KEY, showOther ? '1' : '0');
    } catch {
      /* ignore */
    }
  });

  async function load() {
    const { from, to } = dayRange();
    try {
      const [t, e, p] = await Promise.all([
        api.get('/api/tasks?all=1'),
        api.get(`/api/quests/entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
        api.get(`/api/quests/plans?from=${today}&to=${today}`),
        loadQuests(),
        loadDirection(),
      ]);
      tasks = t;
      entries = e;
      plans = p;
      nextSeq++;
    } catch {
      /* offline: keep what we have */
    } finally {
      loaded = true;
    }
  }
  load();
  $effect(() => onRefresh(load));

  // Reload the day's log whenever a timer starts or stops (here or elsewhere).
  let lastRunning;
  $effect(() => {
    const id = timer.running?.id ?? null;
    if (lastRunning !== undefined && id !== lastRunning) load();
    lastRunning = id;
  });

  const activeList = $derived(quests.list.filter((q) => q.status === 'active'));
  $effect(() => {
    // New quest work goes to the filtered quest, else the first active one.
    if (newQuest == null && activeList.length) newQuest = typeof filter === 'number' ? filter : activeList[0].id;
  });

  const day = (t) => (t.due ? t.due.slice(0, 10) : null);
  const doneToday = (t) => t.done && t.completed_at && localDayIso(t.completed_at) === today;

  // Today's list: planned for today first (in their order), then tasks due
  // today or earlier, then what was finished today. Each task once.
  const rows = $derived.by(() => {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const out = [];
    const seen = new Set();
    const planned = [...plans].filter((p) => p.task_id).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    for (const p of planned) {
      const t = byId.get(p.task_id);
      if (!t || seen.has(t.id) || (t.done && !doneToday(t))) continue;
      seen.add(t.id);
      out.push({ t, plan: p });
    }
    const dated = tasks
      .filter((t) => !seen.has(t.id) && ((!t.done && day(t) && day(t) <= today) || doneToday(t)))
      .sort((a, b) => (day(a) < today) - (day(b) < today) || (a.due || '').localeCompare(b.due || '') || b.priority - a.priority);
    for (const t of dated) out.push({ t, plan: null });
    return out.sort((a, b) => a.t.done - b.t.done);
  });
  const matches = (r) => filter === 'all' || r.t.quest_id === filter;
  const questRows = $derived(rows.filter((r) => r.t.quest_id && matches(r)));
  const otherRows = $derived(rows.filter((r) => !r.t.quest_id));

  // ---------- time ----------
  const todaySecondsOf = (taskId) => {
    void timer.now;
    const { start, end } = dayRange();
    return entries.filter((e) => e.task_id === taskId).reduce((s, e) => s + entrySeconds(e, +start, +end, timer.now), 0);
  };
  const todayQuest = $derived.by(() => {
    void timer.now;
    const { start, end } = dayRange();
    return entries.filter((e) => e.quest_id).reduce((s, e) => s + entrySeconds(e, +start, +end, timer.now), 0);
  });
  // This week: the quests' week totals (loaded with the list) + the running
  // timer since then.
  let loadedAt = Date.now();
  $effect(() => {
    void quests.list;
    loadedAt = Date.now();
  });
  const weekQuest = $derived.by(() => {
    const base = quests.list.reduce((n, q) => n + (q.range_seconds || 0), 0);
    const r = timer.running;
    if (!r?.quest_id) return base;
    return base + Math.max(0, (timer.now - Math.max(Date.parse(r.started_at), loadedAt)) / 1000);
  });
  const weekTarget = $derived(activeList.reduce((n, q) => n + (q.weekly_hours || 0) * 3600, 0));

  // ---------- the day timeline ----------
  const at = (min) => midnight.getTime() + min * 60000;
  const timeline = $derived([
    ...plans
      .filter((p) => p.start_min != null)
      .map((p) => ({
        key: `p-${p.id}`,
        ref: p,
        start: at(p.start_min),
        end: at(p.end_min ?? Math.min(p.start_min + 60, 24 * 60)),
        color: p.quest_color || '#6366f1',
        title: p.title,
        sub: 'Planned',
        dim: true,
      })),
    ...entries.map((e) => ({
      key: `e-${e.id}`,
      ref: e,
      start: Date.parse(e.started_at),
      end: e.ended_at ? Date.parse(e.ended_at) : timer.now,
      color: e.quest_color || '#71717a',
      title: e.title || 'Untitled',
      running: !e.ended_at,
    })),
  ]);
  const timelineRange = $derived(fitBlocks(timeline, [today]));

  // ---------- actions ----------
  async function run(fn) {
    error = '';
    try {
      await fn();
    } catch (e) {
      error = e.message;
    }
    load();
  }
  async function toggle(t) {
    const done = !t.done;
    await run(async () => {
      await api.patch(`/api/tasks/${t.id}`, { done });
      if (done && timer.running?.task_id === t.id) await stopTimer();
    });
  }
  const play = (t) => run(() => (timer.running?.task_id === t.id ? stopTimer() : startTimer({ task_id: t.id })));
  const unplan = (p) => run(() => api.del(`/api/quests/plans/${p.id}`));

  // Plans the new task for today, first or last in today's list.
  async function addToday(title, questId, where) {
    const p = await api.post('/api/quests/plans', { title, quest_id: questId, day: today });
    if (where === 'top' && p?.id) {
      const min = Math.min(0, ...plans.map((x) => x.sort_order));
      await api.patch(`/api/quests/plans/${p.id}`, { sort_order: min - 1 });
    }
  }
  function addQuestWork(where, e) {
    e?.preventDefault();
    const title = newQuestTitle.trim();
    if (!title) return;
    newQuestTitle = '';
    run(() => addToday(title, newQuest, where));
  }
  function addOther(where, e) {
    e?.preventDefault();
    const title = newOtherTitle.trim();
    if (!title) return;
    newOtherTitle = '';
    run(() => addToday(title, null, where));
  }

  function pickFilter(f) {
    filter = f;
    if (typeof f === 'number') newQuest = f;
    filterOpen = false;
  }
  $effect(() => {
    if (!filterOpen) return;
    const onDown = (e) => !e.target.closest?.('[data-filter]') && (filterOpen = false);
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  });

  $effect(() => registerShortcut('new', () => document.getElementById('quest-home-new')?.focus()));

  const dateTitle = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const filterQuest = $derived(typeof filter === 'number' ? questById(filter) : null);
</script>

<!-- header: the date, today's and this week's quest time -->
<div class="flex flex-wrap items-end justify-between gap-4">
  <h2 class="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">{dateTitle}</h2>
  <div class="flex items-end gap-4">
    <p class="tabular-nums"><span class="text-2xl font-semibold text-zinc-50 sm:text-3xl">{fmtHours(todayQuest).replace(' ', '')}</span><span class="ml-1 text-sm text-zinc-500">today</span></p>
    <div class="w-36 pb-1">
      {#if weekTarget}
        <div class="h-1.5 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-label="This week against the weekly targets" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(Math.min(100, (weekQuest / weekTarget) * 100))}>
          <div class="h-full rounded-full bg-indigo-400" style="width: {Math.min(100, (weekQuest / weekTarget) * 100)}%"></div>
        </div>
      {/if}
      <p class="mt-1 text-xs tabular-nums text-zinc-500">{fmtHours(weekQuest)} this week{weekTarget ? ` of ${fmtHours(weekTarget)}` : ''}</p>
    </div>
  </div>
</div>
{#if error}<p class="mt-2 text-sm text-rose-400" role="alert">{error}</p>{/if}

<div class="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
  <div class="min-w-0">
    <!-- NEXT UP: ranked from Direction (only once you use it) -->
    {#if direction.areas.length || direction.goals.length}
      <section class="card mb-6 p-3">
        <div class="flex items-center justify-between gap-2 px-1.5">
          <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Next up</h3>
          <button type="button" class="btn btn-ghost !p-1 text-zinc-500" aria-expanded={showNext} aria-label={showNext ? 'Fold Next up' : 'Show Next up'} onclick={() => (showNext = !showNext)}>
            <Icon name={showNext ? 'chevronUp' : 'chevronDown'} cls="w-4 h-4" />
          </button>
        </div>
        {#if showNext}
          <div class="mt-1.5">
            <NextUpList
              limit={5}
              reload={nextSeq}
              plannedIds={new Set(rows.map((r) => r.t.id))}
              onPlan={(t) => run(() => api.post('/api/quests/plans', { task_id: t.id, day: today }))}
            />
          </div>
        {/if}
      </section>
    {/if}

    <!-- QUEST WORK -->
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
        Quest work{#if filterQuest}<span class="normal-case tracking-normal text-zinc-500"> · {filterQuest.title}</span>{/if}
      </h3>
      {#if activeList.length > 1}
        <div class="relative" data-filter>
          <button type="button" class="btn btn-ghost !p-1.5 ring-1 {filter !== 'all' ? 'text-indigo-300 ring-indigo-500/40' : 'ring-zinc-800'}" aria-label="Show one quest" aria-expanded={filterOpen} onclick={() => (filterOpen = !filterOpen)}>
            <Icon name="filter" cls="w-4 h-4" />
          </button>
          {#if filterOpen}
            <div class="absolute right-0 top-full z-30 mt-1 w-56 rounded-xl bg-zinc-900 p-1 shadow-2xl ring-1 ring-zinc-700" role="menu">
              {#each [['all', 'All quests', null], ...activeList.map((q) => [q.id, `${q.icon ? `${q.icon} ` : ''}${q.title}`, q.color])] as [id, label, color] (id)}
                <button type="button" role="menuitemradio" aria-checked={filter === id} class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] {filter === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-300 hover:bg-zinc-800/60'}" onclick={() => pickFilter(id)}>
                  <span class="h-2 w-2 shrink-0 rounded-full" style="background: {color || 'transparent'}"></span>
                  <span class="truncate">{label}</span>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    </div>

    {#if activeList.length}
      <form class="mt-2 flex items-center gap-1 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 py-1 pl-3 pr-1 focus-within:border-zinc-600" onsubmit={(e) => addQuestWork('bottom', e)}>
        <input id="quest-home-new" class="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none" placeholder="Add quest work…" bind:value={newQuestTitle} autocomplete="off" />
        {#if activeList.length > 1 && filter === 'all'}<QuestSelect bind:value={newQuest} cls="!w-36 !py-1 text-xs" label="Quest for the new task" />{/if}
        <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs" title="Add at the top" onclick={() => addQuestWork('top')}><Icon name="toTop" cls="w-3.5 h-3.5" /><span class="hidden sm:inline">Top</span></button>
        <button type="submit" class="btn btn-ghost !px-2 !py-1 text-xs" title="Add at the bottom (Enter)"><Icon name="toBottom" cls="w-3.5 h-3.5" /><span class="hidden sm:inline">Bottom</span></button>
      </form>
    {:else}
      <p class="mt-2 rounded-xl border border-dashed border-zinc-800 px-3 py-3 text-sm text-zinc-500">No active quests yet — <a href="#/quests/quests" class="text-indigo-300 hover:text-indigo-200">create one</a> to track quest work.</p>
    {/if}

    <ul class="mt-2 flex flex-col gap-2">
      {#each questRows as r (r.t.id)}
        {@render row(r)}
      {/each}
    </ul>

    <!-- OTHER -->
    <div class="mt-7 flex items-center gap-3">
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Other{#if otherRows.length} · {otherRows.filter((r) => !r.t.done).length}{/if}</h3>
      <div class="h-px flex-1 bg-zinc-800"></div>
      <button type="button" class="btn btn-ghost !p-1.5 ring-1 ring-zinc-800" aria-label={showOther ? 'Hide other tasks' : 'Show other tasks'} title={showOther ? 'Hide' : 'Show'} onclick={() => (showOther = !showOther)}>
        <Icon name={showOther ? 'eyeOff' : 'eye'} cls="w-4 h-4" />
      </button>
    </div>
    {#if showOther}
      <form class="mt-2 flex items-center gap-1 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 py-1 pl-3 pr-1 focus-within:border-zinc-600" onsubmit={(e) => addOther('bottom', e)}>
        <input class="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none" placeholder="Add a task…" bind:value={newOtherTitle} autocomplete="off" />
        <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs" title="Add at the top" onclick={() => addOther('top')}><Icon name="toTop" cls="w-3.5 h-3.5" /><span class="hidden sm:inline">Top</span></button>
        <button type="submit" class="btn btn-ghost !px-2 !py-1 text-xs" title="Add at the bottom (Enter)"><Icon name="toBottom" cls="w-3.5 h-3.5" /><span class="hidden sm:inline">Bottom</span></button>
      </form>
      <ul class="mt-2 flex flex-col gap-2">
        {#each otherRows as r (r.t.id)}
          {@render row(r)}
        {/each}
      </ul>
    {/if}

    {#if loaded && !rows.length}
      <div class="card mt-4">
        <EmptyState icon="sun" title="Nothing on for today" text="Add quest work above, or pick tasks from your quests." secondary={{ label: 'Open Direction', href: '#/quests/direction' }} />
      </div>
    {/if}
  </div>

  <!-- the day: logged time (solid) and planned focus (faint) -->
  <div class="hidden min-w-0 lg:block">
    <WeekGrid days={[midnight]} items={timeline} range={timelineRange} shade="past" now={timer.now} />
  </div>
</div>

{#snippet row(r)}
  {@const t = r.t}
  {@const q = questById(t.quest_id)}
  {@const running = timer.running?.task_id === t.id}
  {@const secs = todaySecondsOf(t.id)}
  {@const overdue = !t.done && day(t) && day(t) < today}
  <li class="card group relative overflow-hidden py-3 pl-5 pr-3 {running ? 'dd-running-ring' : ''}">
    <span class="absolute inset-y-2 left-0 w-1 rounded-r" style="background: {q?.color || '#52525b'}"></span>
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        {#if t.kind === 'exam'}
          <span class="block text-[15px] leading-snug {t.done ? 'text-zinc-500 line-through' : 'text-zinc-100'}">{taskTitle(t)}</span>
        {:else}
          <a href="#/quests/focus?task={t.id}" class="block text-[15px] leading-snug {t.done ? 'text-zinc-500 line-through' : 'text-zinc-100 hover:text-white'}" title="Focus on it">{taskTitle(t)}</a>
        {/if}
        {#if !t.done}<WhyLine questId={t.quest_id} cls="mt-0.5 max-w-full" />{/if}
      </div>
      {#if r.plan}
        <button type="button" class="btn btn-ghost !p-1 text-zinc-600 opacity-0 transition-opacity hover:text-zinc-300 focus:opacity-100 group-hover:opacity-100" aria-label="Remove “{taskTitle(t)}” from today" title="Remove from today (the task stays)" onclick={() => unplan(r.plan)}>
          <Icon name="x" cls="w-3.5 h-3.5" />
        </button>
      {/if}
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        class="tap grid h-7 w-7 shrink-0 place-items-center rounded-full ring-1 transition-colors {t.done ? 'bg-emerald-500/20 text-emerald-400 ring-emerald-500/60' : 'text-zinc-500 ring-zinc-700 hover:text-zinc-200 hover:ring-indigo-400'}"
        aria-label={t.done ? `Mark “${taskTitle(t)}” not done` : `Mark “${taskTitle(t)}” done`}
        onclick={() => toggle(t)}
      >
        <Icon name="check" cls="w-3.5 h-3.5" />
      </button>
      {#if q}<QuestChip quest={q} />{/if}
      {#if overdue}
        <span class="chip bg-rose-500/10 text-rose-300 ring-rose-500/30">{relDay(day(t))}</span>
      {:else if t.due && t.due.length > 10 && !t.done}
        <span class="chip bg-zinc-800/50 text-zinc-400 ring-zinc-700">{t.due.slice(11, 16)}</span>
      {/if}
      {#if secs >= 1}
        <span class="font-mono text-[13px] tabular-nums {running ? 'text-indigo-200' : 'text-zinc-400'}" title="Time on it today">{fmtClock(secs)}</span>
      {/if}
      {#if !t.done && t.kind !== 'exam'}
        <button
          type="button"
          class="tap grid h-7 w-7 place-items-center rounded-full {running ? 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30' : 'text-zinc-300 hover:bg-zinc-800 hover:text-indigo-300'}"
          aria-label={running ? `Stop the timer on “${taskTitle(t)}”` : `Start the timer on “${taskTitle(t)}”`}
          title={running ? 'Stop' : 'Start timer'}
          onclick={() => play(t)}
        >
          <Icon name={running ? 'stop' : 'play'} cls="w-3.5 h-3.5" />
        </button>
      {/if}
    </div>
  </li>
{/snippet}
