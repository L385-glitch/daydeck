<script>
  // Home tab: today's quest work. The list has the quest tasks planned for
  // today (quest_plans), due today or overdue, and what got done today; to-dos
  // without a quest are in Tasks. Next to it (below, on a phone): the time
  // logged today. "What's next in your quests" is folded away.
  //
  // Adding here plans the new task for today: it gets no date of its own, so
  // nothing appears in the Calendar section (Quests is a layer over it).
  import { loc, tr } from '../../i18n/index.js';
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import QuestSelect from './QuestSelect.svelte';
  import NextUpList from './NextUpList.svelte';
  import TaskDialog from '../TaskDialog.svelte';
  import { api } from '../../lib/api.js';
  import { removedTasks } from '../../lib/taskActions.svelte.js';
  import { registerShortcut } from '../../lib/shortcuts.js';
  import { relDayIn, todayIso, localDayIso, taskTitle } from '../../lib/util.js';
  import { quests, loadQuests, questById, isTimed, tracksTime, timer, watchTimer, startTimer, stopTimer, entrySeconds, dayRange, fmtHours } from '../../lib/quests.svelte.js';

  const today = todayIso();

  let tasks = $state([]);
  let entries = $state([]);
  let plans = $state([]);
  let loaded = $state(false);
  let newTitle = $state('');
  let newQuest = $state(null);
  let error = $state('');
  let nextSeq = $state(0); // reloads "what's next" after changes here
  let showNext = $state(false);
  let opened = $state(null);
  let dialogOpen = $state(false);
  const show = (t) => ((opened = t), (dialogOpen = true));

  $effect(() => watchTimer());

  async function load() {
    const { from, to } = dayRange();
    try {
      const [t, e, p] = await Promise.all([
        api.get('/api/tasks?all=1'),
        api.get(`/api/quests/entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
        api.get(`/api/quests/plans?from=${today}&to=${today}`),
        loadQuests(),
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
    // New tasks go to the quest worked on last today, else the first one.
    if (newQuest == null && activeList.length && loaded) newQuest = activeList.find((q) => q.id === entries.findLast((e) => e.quest_id)?.quest_id)?.id ?? activeList[0].id;
  });

  const day = (t) => (t.due ? t.due.slice(0, 10) : null);
  const doneToday = (t) => t.done && t.completed_at && localDayIso(t.completed_at) === today;

  // Today's list: planned for today first (in their order), then tasks due
  // today or earlier, then what was finished today. Each task once.
  const rows = $derived.by(() => {
    const mine = tasks.filter((t) => t.quest_id && t.kind !== 'exam' && !removedTasks.has(t.id));
    const byId = new Map(mine.map((t) => [t.id, t]));
    const out = [];
    const seen = new Set();
    const planned = [...plans].filter((p) => p.task_id).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    for (const p of planned) {
      const t = byId.get(p.task_id);
      if (!t || seen.has(t.id) || (t.done && !doneToday(t))) continue;
      seen.add(t.id);
      out.push({ t, plan: p });
    }
    const dated = mine
      .filter((t) => !seen.has(t.id) && ((!t.done && day(t) && day(t) <= today) || doneToday(t)))
      .sort((a, b) => (day(a) < today) - (day(b) < today) || (a.due || '').localeCompare(b.due || ''));
    for (const t of dated) out.push({ t, plan: null });
    return out.sort((a, b) => a.t.done - b.t.done);
  });

  // ---------- time ----------
  const todaySecondsOf = (list) => {
    void timer.now;
    const { start, end } = dayRange();
    return list.reduce((s, e) => s + entrySeconds(e, +start, +end, timer.now), 0);
  };
  const hm = (iso) => new Date(iso).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const span = (e) => {
    const [from, to] = [hm(e.started_at), e.ended_at ? hm(e.ended_at) : 'now'];
    return from === to ? from : `${from}–${to}`;
  };
  // One line per task (or title), with the stretches it was worked on (many: the first and the last).
  const log = $derived.by(() => {
    const by = new Map();
    for (const e of entries) {
      const key = e.task_id ? `t${e.task_id}` : `${e.quest_id || 0}:${e.title}`;
      if (!by.has(key)) by.set(key, { key, title: e.title || tr('Untitled'), color: e.quest_color || '#71717a', list: [] });
      by.get(key).list.push(e);
    }
    return [...by.values()].map((g) => ({
      ...g,
      secs: todaySecondsOf(g.list),
      spans: g.list.length > 4 ? `${span(g.list[0])}, …, ${span(g.list.at(-1))}` : g.list.map(span).join(', '),
    }));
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
  // Nobody pressed ▶ yet: say what it does, next to the first one.
  const neverTimed = $derived(loaded && !timer.running && !entries.length && quests.list.every((q) => !q.total_seconds) && rows.some((r) => !r.t.done && isTimed(r.t)));
  const showTime = $derived(entries.length > 0 || activeList.some(tracksTime));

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
  function add(e) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || !newQuest) return;
    newTitle = '';
    run(() => api.post('/api/quests/plans', { title, quest_id: newQuest, day: today }));
  }

  $effect(() => registerShortcut('new', () => document.getElementById('quest-home-new')?.focus()));

  const dateTitle = new Date().toLocaleDateString(loc, { weekday: 'long', month: 'long', day: 'numeric' });
</script>

<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
  <h2 class="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-[1.7rem]">{dateTitle}</h2>
  {#if showTime}<p class="text-sm tabular-nums text-zinc-400"><span class="text-lg font-semibold text-zinc-50">{fmtHours(weekQuest)}</span> {tr('this week')}</p>{/if}
</div>
{#if error}<p class="mt-2 text-sm text-rose-400" role="alert">{error}</p>{/if}

<div class="mt-5 grid items-start gap-5 {showTime ? 'lg:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)]' : ''}">
  <div class="min-w-0">
    {#if activeList.length}
      <form class="flex items-center gap-1.5 rounded-xl bg-zinc-900 py-1.5 pl-3.5 pr-1.5 ring-1 ring-zinc-700 focus-within:ring-indigo-500/70" onsubmit={add}>
        <input id="quest-home-new" class="min-w-0 flex-1 bg-transparent py-1.5 text-[15px] text-zinc-100 placeholder-zinc-500 outline-none" placeholder={tr('Add a task for today')} aria-label={tr('Add a task for today')} bind:value={newTitle} autocomplete="off" />
        {#if activeList.length > 1}<QuestSelect bind:value={newQuest} none={false} cls="!w-28 !border-transparent !bg-transparent !py-1.5 !text-[13px] text-zinc-400 sm:!w-40" label={tr('Quest for the new task')} />{/if}
        <button type="submit" class="btn btn-primary shrink-0 !py-1.5 text-sm" disabled={!newTitle.trim()}>{tr('Add')}</button>
      </form>
    {:else if loaded}
      <p class="text-sm text-zinc-400">{tr('No active quest at the moment.')} <a href="#/quests/quests" class="text-indigo-300 hover:text-indigo-200">{tr('Start one')}</a> {tr('to plan work here.')}</p>
    {/if}

    {#if neverTimed}
      <p class="mt-3 rounded-xl bg-indigo-500/15 px-3.5 py-3 text-sm text-indigo-100 ring-1 ring-indigo-500/30">{tr('Press ▶ when you start working. Daydeck keeps the time for you.')}</p>
    {/if}

    <ul class="mt-3 flex flex-col gap-2">
      {#each rows as r (r.t.id)}
        {@render row(r)}
      {/each}
    </ul>
    {#if loaded && !rows.length && activeList.length}
      <p class="mt-4 px-1 text-sm text-zinc-400">{tr('Nothing planned for today. Add something above, or see what’s next in your quests.')}</p>
    {/if}

    {#if activeList.length}
      <button type="button" class="btn btn-ghost mt-4 !px-2 text-[13px] text-zinc-400" aria-expanded={showNext} onclick={() => (showNext = !showNext)}>
        <Icon name="chevronRight" cls="w-3.5 h-3.5 transition-transform {showNext ? 'rotate-90' : ''}" />{showNext ? tr('Hide what’s next') : tr('Show what’s next in your quests')}
      </button>
      {#if showNext}
        <div class="mt-1">
          <NextUpList limit={5} reload={nextSeq} exclude={new Set(rows.map((r) => r.t.id))} onPlan={(t) => run(() => api.post('/api/quests/plans', { task_id: t.id, day: today }))} />
        </div>
      {/if}
    {/if}
  </div>

  {#if showTime}
    <aside class="card p-4" aria-label={tr('Time today')}>
      <h3 class="flex justify-between gap-3 text-[15px] font-semibold text-zinc-100">{tr('Time today')} <span class="tabular-nums">{fmtHours(todaySecondsOf(entries))}</span></h3>
      {#if log.length}
        <ul class="mt-3 flex flex-col gap-3">
          {#each log as g (g.key)}
            <li class="flex gap-2.5">
              <span class="w-1 shrink-0 rounded-full" style="background: {g.color}"></span>
              <span class="min-w-0 flex-1">
                <span class="flex justify-between gap-3 text-[13.5px]"><span class="min-w-0 truncate text-zinc-200">{g.title}</span><span class="shrink-0 tabular-nums text-zinc-400">{fmtHours(g.secs)}</span></span>
                <span class="mt-0.5 block text-xs tabular-nums text-zinc-500">{g.spans}</span>
              </span>
            </li>
          {/each}
        </ul>
        <a href="#/quests/review?view=log" class="mt-3 inline-block text-xs text-zinc-400 hover:text-zinc-200">{tr('Change it in the time log')}</a>
      {:else}
        <p class="mt-2 text-[13.5px] text-zinc-400">{tr('No time yet. It shows up here after your first ▶.')}</p>
      {/if}
    </aside>
  {/if}
</div>

<TaskDialog bind:open={dialogOpen} task={opened} onchange={load} />

{#snippet row(r)}
  {@const t = r.t}
  {@const q = questById(t.quest_id)}
  {@const running = timer.running?.task_id === t.id}
  {@const secs = todaySecondsOf(entries.filter((e) => e.task_id === t.id))}
  {@const overdue = !t.done && day(t) && day(t) < today}
  <li class="card group flex items-center gap-1.5 py-2 pl-2 pr-2.5 {running ? 'dd-running-ring' : ''}" style="--dd-ring: {q?.color || '#6366f1'}">
    <button type="button" class="tap grid h-9 w-9 shrink-0 place-items-center rounded-full" aria-label={t.done ? tr('Mark “{title}” not done', { title: taskTitle(t) }) : tr('Mark “{title}” done', { title: taskTitle(t) })} onclick={() => toggle(t)}>
      <span class="grid h-[22px] w-[22px] place-items-center rounded-full ring-[1.5px] transition-colors {t.done ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/70' : 'text-transparent ring-zinc-600 hover:ring-indigo-400'}"><Icon name="check" cls="w-3 h-3" /></span>
    </button>
    <div class="min-w-0 flex-1">
      <button type="button" class="text-left text-[15px] leading-snug [overflow-wrap:anywhere] {t.done ? 'text-zinc-500 line-through' : 'text-zinc-100 hover:text-white'}" onclick={() => show(t)}>{taskTitle(t)}</button>
      <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-zinc-400">
        <span class="flex min-w-0 items-center gap-1.5"><span class="h-[7px] w-[7px] shrink-0 rounded-full" style="background: {q?.color || '#52525b'}"></span><span class="truncate">{q?.title || ''}</span></span>
        {#if overdue}<span class="text-rose-300">{tr('was due {date}', { date: relDayIn(day(t)) })}</span>
        {:else if t.due && t.due.length > 10 && !t.done}<span>{t.due.slice(11, 16)}</span>{/if}
      </p>
    </div>
    {#if secs >= 1}<span class="text-[13px] tabular-nums {running ? 'text-indigo-200' : 'text-zinc-400'}" title={tr('Time on it today')}>{fmtHours(secs)}</span>{/if}
    {#if r.plan && !t.done && !running}
      <button type="button" class="btn btn-ghost !p-1.5 text-zinc-500 transition-opacity hover:text-zinc-200 focus:opacity-100 md:opacity-0 md:group-hover:opacity-100" aria-label={tr('Not today: “{title}”', { title: taskTitle(t) })} title={tr('Not today (the task stays in its quest)')} onclick={() => unplan(r.plan)}>
        <Icon name="x" cls="w-3.5 h-3.5" />
      </button>
    {/if}
    {#if !t.done && (isTimed(t) || running)}
      <button
        type="button"
        class="tap grid h-9 w-9 shrink-0 place-items-center rounded-full {running ? 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30' : 'text-zinc-300 hover:bg-zinc-800 hover:text-indigo-300'}"
        aria-label={running ? tr('Stop the timer on “{title}”', { title: taskTitle(t) }) : tr('Start the timer on “{title}”', { title: taskTitle(t) })}
        title={running ? tr('Stop') : tr('Start the timer')}
        onclick={() => play(t)}
      >
        <Icon name={running ? 'stop' : 'play'} cls="w-4 h-4" />
      </button>
    {/if}
  </li>
{/snippet}
