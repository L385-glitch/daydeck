<script>
  // Plan tab: a layer over the calendar for planning focus time. The next 7
  // days (from today) as a time grid: your calendar's events and your dated
  // tasks show underneath, read-only; on top are planned focus sessions
  // (quest_plans) — drag them to move, drag the lower edge for the end.
  // Planning never changes a task's date or a calendar event.
  //  - Drag a task from the list on the right onto a time or a day to plan it.
  //  - Type in a day's top row to plan something new there (a task without a
  //    date is created for it).
  //  - Click an empty slot to plan at that time; click a plan to change it.
  // Plans without a time are boxes (DayTaskBox) in the day's top row. The
  // task the focus timer runs on gets a moving ring.
  import Icon from '../Icon.svelte';
  import WeekGrid from './WeekGrid.svelte';
  import PlanSessionDialog from './PlanSessionDialog.svelte';
  import DayTaskBox from './DayTaskBox.svelte';
  import FullDayToggle from '../cal/FullDayToggle.svelte';
  import { api } from '../../lib/api.js';
  import { fillHeight } from '../../lib/fillHeight.js';
  import { eventDays, fitBlocks } from '../../lib/calLayout.js';
  import { addDays, isoDate, todayIso, relDay, taskTitle } from '../../lib/util.js';
  import { loadQuests, questById, timer, watchTimer, startTimer, stopTimer, TASK_MIME, questGrid, toggleQuestFullDay } from '../../lib/quests.svelte.js';

  const REPEAT_KEY = 'daydeck-plan-repeating';
  const DEFAULT_COLOR = '#6366f1';
  const CONTEXT_COLOR = '#71717a';
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  let first = $state(midnight(new Date())); // the plan always starts today (arrows move it 7 days)
  let tasks = $state([]);
  let events = $state([]);
  let plans = $state([]);
  let showRepeating = $state(localStorage.getItem(REPEAT_KEY) !== '0');
  let dialogOpen = $state(false);
  let dialogPlan = $state(null);
  let addTitle = $state('');
  let alertMsg = $state('');

  $effect(() => watchTimer());
  $effect(() => {
    try {
      localStorage.setItem(REPEAT_KEY, showRepeating ? '1' : '0');
    } catch {
      /* ignore */
    }
  });

  // Phones show 3 days at a time (7 columns would be ~40px wide); the list
  // beside/below the grid still covers the next 7 days.
  const narrowQuery = window.matchMedia('(max-width: 639px)');
  let narrow = $state(narrowQuery.matches);
  $effect(() => {
    const onChange = () => (narrow = narrowQuery.matches);
    narrowQuery.addEventListener('change', onChange);
    return () => narrowQuery.removeEventListener('change', onChange);
  });
  const span = $derived(narrow ? 3 : 7);

  const today = todayIso();
  const horizon = isoDate(addDays(new Date(), 6)); // the list shows up to here
  const days = $derived(Array.from({ length: span }, (_, i) => addDays(first, i)));
  const isos = $derived(days.map(isoDate));
  const isCurrent = $derived(isos[0] === today);

  async function load() {
    try {
      const [t, ev, pl] = await Promise.all([
        api.get('/api/tasks?all=1'),
        api.get(`/api/events?from=${isos[0]}&to=${isos[isos.length - 1]}`),
        api.get(`/api/quests/plans?from=${isos[0]}&to=${isos[isos.length - 1]}`),
        loadQuests(),
      ]);
      tasks = t;
      events = ev.filter((e) => !String(e.id).startsWith('task-')); // tasks are drawn as tasks
      plans = pl;
    } catch {
      /* offline */
    }
  }
  $effect(() => {
    isos;
    load();
  });

  const dayOf = (t) => (t.due ? t.due.slice(0, 10) : null);
  const timed = (t) => !!t.due && t.due.length > 10;
  const shown = (t) => showRepeating || !t.repeat;
  const taskStart = (t) => new Date(t.due).getTime(); // 'YYYY-MM-DDTHH:MM' is local time
  function taskEnd(t) {
    const s = taskStart(t);
    const e = t.due_end ? new Date(`${dayOf(t)}T${t.due_end}`).getTime() : 0;
    return e > s ? e : s + 30 * 60000;
  }
  const planColor = (p) => p.quest_color || DEFAULT_COLOR;
  const at = (iso, min) => {
    const d = new Date(`${iso}T00:00`);
    d.setMinutes(min);
    return d.getTime();
  };
  const planRunning = (p) => !!timer.running && (p.task_id ? timer.running.task_id === p.task_id : !timer.running.task_id && timer.running.quest_id === p.quest_id);

  // Blocks: calendar events and timed tasks underneath (read-only, dimmed),
  // planned focus sessions on top (movable).
  const items = $derived([
    ...events
      .filter((e) => !e.all_day)
      .map((e) => ({
        key: `ev-${e.id}`,
        ref: { kind: 'event', ev: e },
        start: Date.parse(e.start),
        end: Date.parse(e.end || e.start),
        color: e.calendar_color || CONTEXT_COLOR,
        title: e.title,
        dim: true,
      })),
    ...tasks
      .filter((t) => timed(t) && shown(t) && isos.includes(dayOf(t)))
      .map((t) => ({
        key: `t-${t.id}`,
        ref: { kind: 'task', t },
        start: taskStart(t),
        end: taskEnd(t),
        color: CONTEXT_COLOR,
        title: taskTitle(t),
        sub: 'Task',
        done: !!t.done,
        dim: true,
      })),
    ...plans
      .filter((p) => p.start_min != null)
      .map((p) => ({
        key: `p-${p.id}`,
        ref: { kind: 'plan', p },
        start: at(p.day, p.start_min),
        end: at(p.day, p.end_min ?? Math.min(p.start_min + 60, 24 * 60)),
        color: planColor(p),
        title: p.title,
        sub: p.quest_title || undefined,
        done: p.done,
        timing: planRunning(p),
        movable: true,
        resizable: true,
      })),
  ]);

  // Only the hours from the earliest to the latest block, unless "Full day" is on.
  const hourRange = $derived(questGrid.fullDay ? null : fitBlocks(items, isos));

  // The top row: plans without a time (boxes), then all-day events and dated
  // tasks without a time (read-only).
  const allDay = $derived.by(() => {
    const out = Object.fromEntries(isos.map((i) => [i, []]));
    for (const p of plans) {
      if (p.start_min != null || !out[p.day]) continue;
      // Negative id: a plan being dragged (a positive id is a task from the list).
      out[p.day].push({ key: `p-${p.id}`, ref: { kind: 'plan', p, id: -p.id }, title: p.title, color: planColor(p), done: p.done });
    }
    for (const e of events.filter((x) => x.all_day)) {
      const { first: a, last: b } = eventDays(e);
      for (const i of isos) {
        if (a <= i && i <= b) out[i].push({ key: `ev-${e.id}`, ref: { kind: 'event', ev: e }, title: e.title, color: e.calendar_color || CONTEXT_COLOR, fixed: true });
      }
    }
    for (const t of tasks) {
      const d = dayOf(t);
      if (!d || timed(t) || !out[d] || !shown(t) || t.done) continue;
      out[d].push({ key: `t-${t.id}`, ref: { kind: 'task', t }, title: taskTitle(t), color: CONTEXT_COLOR, fixed: true });
    }
    for (const i of isos) out[i].sort((x, y) => (x.fixed ? 1 : 0) - (y.fixed ? 1 : 0) || (x.done ? 1 : 0) - (y.done ? 1 : 0));
    return out;
  });

  // Where each task is planned in these days (shown in the list).
  const plannedOn = $derived.by(() => {
    const m = new Map();
    for (const p of plans) if (p.task_id && !m.has(p.task_id)) m.set(p.task_id, p.day);
    return m;
  });

  // The list on the right: overdue, the next 7 days, no date.
  const listGroups = $derived.by(() => {
    const open = tasks.filter((t) => !t.done && shown(t));
    const byDue = (a, b) => (a.due || '').localeCompare(b.due || '') || b.priority - a.priority;
    return [
      { key: 'overdue', label: 'Overdue', items: open.filter((t) => dayOf(t) && dayOf(t) < today).sort(byDue) },
      { key: 'week', label: 'Next 7 days', items: open.filter((t) => dayOf(t) && dayOf(t) >= today && dayOf(t) <= horizon).sort(byDue) },
      { key: 'none', label: 'No date', items: open.filter((t) => !t.due).sort((a, b) => b.priority - a.priority || b.id - a.id) },
    ];
  });
  const openTasks = $derived(listGroups.flatMap((g) => g.items));

  // ---------- changes (plans only; tasks keep their dates) ----------
  function flash(msg) {
    alertMsg = msg;
    setTimeout(() => (alertMsg = ''), 4000);
  }
  async function run(fn) {
    try {
      await fn();
    } catch (e) {
      flash(e.message);
    }
    load();
  }
  const movePlan = (p, body) => {
    plans = plans.map((x) => (x.id === p.id ? { ...x, ...body } : x)); // show it right away
    return run(() => api.patch(`/api/quests/plans/${p.id}`, body));
  };

  // A plan block was moved or its end dragged.
  function onChange(ref, { start, end }) {
    if (ref.kind !== 'plan') return;
    const s = new Date(start);
    const e = new Date(end);
    const sMin = s.getHours() * 60 + s.getMinutes();
    const eMin = isoDate(e) === isoDate(s) ? e.getHours() * 60 + e.getMinutes() : 24 * 60;
    movePlan(ref.p, { day: isoDate(s), start_min: sMin, end_min: eMin > sMin ? eMin : Math.min(sMin + 30, 24 * 60) });
  }

  // Dropped on a time or a day: a task from the list (positive id) is
  // planned there; a plan box from the top row (negative id) moves there.
  function onDropTask({ iso, minutes, id }) {
    if (id < 0) {
      const p = plans.find((x) => x.id === -id);
      if (!p) return;
      if (minutes === null) return movePlan(p, { day: iso, start_min: null, end_min: null });
      return movePlan(p, { day: iso, start_min: minutes, end_min: Math.min(minutes + 60, 24 * 60) });
    }
    run(() =>
      api.post('/api/quests/plans', {
        task_id: id,
        day: iso,
        start_min: minutes,
        end_min: minutes === null ? null : Math.min(minutes + 60, 24 * 60),
      })
    );
  }

  function listDragStart(e, t) {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData(TASK_MIME, String(t.id));
    e.dataTransfer.setData('text/plain', taskTitle(t));
  }

  // ---------- the boxes in each day's top row (untimed plans) ----------
  const addOnDay = ({ iso, title }) => run(() => api.post('/api/quests/plans', { title, day: iso }));
  async function toggle(p) {
    if (!p.task_id) return;
    const done = !p.done;
    await run(() => api.patch(`/api/tasks/${p.task_id}`, { done }));
    if (done && timer.running?.task_id === p.task_id) await stopTimer().catch(() => {}); // like Home
  }
  async function play(p) {
    try {
      if (planRunning(p)) await stopTimer();
      else if (!p.task_id) flash('Only tasks can be timed — this older plan has no task.');
      else await startTimer({ task_id: p.task_id });
    } catch (e) {
      flash(e.message);
    }
  }
  const unplan = (p) => {
    plans = plans.filter((x) => x.id !== p.id);
    return run(() => api.del(`/api/quests/plans/${p.id}`));
  };

  // ---------- dialogs ----------
  function onOpen(ref) {
    if (ref.kind === 'event') {
      window.location.hash = `#/calendar?date=${eventDays(ref.ev).first}&view=day`;
    } else if (ref.kind === 'task') {
      window.location.hash = `#/tasks?id=${ref.t.id}`;
    } else {
      openPlan(ref.p);
    }
  }
  function openPlan(p) {
    dialogPlan = p;
    dialogOpen = true;
  }
  function onSlot(day, minutes) {
    openPlan({ day: isoDate(day), start_min: minutes, end_min: Math.min(minutes + 60, 24 * 60) });
  }
  // Clicking a task in the list plans it for the first shown day.
  const planTask = (t) => openPlan({ day: isos[0], task_id: t.id });

  async function add(e) {
    e.preventDefault();
    const title = addTitle.trim();
    if (!title) return;
    addTitle = '';
    await run(() => api.post('/api/tasks', { title }));
  }

  const fmtDay = (d) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
</script>

<div class="flex flex-wrap items-center justify-between gap-2">
  <div class="flex items-center gap-1">
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Previous {span} days" onclick={() => (first = addDays(first, -span))}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
    <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs ring-1 ring-zinc-800 disabled:opacity-40" disabled={isCurrent} onclick={() => (first = midnight(new Date()))}>Today</button>
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Next {span} days" onclick={() => (first = addDays(first, span))}><Icon name="chevronRight" cls="w-4 h-4" /></button>
    <span class="ml-2 text-sm text-zinc-300">{isCurrent ? `Next ${span} days · ` : ''}{fmtDay(days[0])} – {fmtDay(days[days.length - 1])}</span>
  </div>
  <div class="flex items-center gap-3">
    <label class="flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
      <input type="checkbox" class="accent-indigo-500 h-4 w-4" bind:checked={showRepeating} /> Repeating tasks
    </label>
    <FullDayToggle on={questGrid.fullDay} onclick={toggleQuestFullDay} fitTitle="Showing only the hours with tasks or events" />
  </div>
</div>
{#if alertMsg}<p class="mt-2 text-sm text-rose-400" role="alert">{alertMsg}</p>{/if}

<div class="mt-3 flex flex-col gap-3 lg:flex-row">
  <div class="min-w-0 flex-1">
    <WeekGrid {days} {items} {allDay} range={hourRange} shade="past" now={timer.now} {onSlot} {onOpen} {onChange} {onDropTask} onAddTask={addOnDay} addPlaceholder="+ Plan" allDayLabel="plan" {dayTask} />
  </div>

  <!-- what's open in the next 7 days, and what has no date yet -->
  <aside
    class="card flex w-full shrink-0 flex-col overflow-hidden lg:w-64"
    use:fillHeight={{ min: 260 }}
    aria-label="Tasks to plan"
  >
    <form class="border-b border-zinc-800/70 p-2" onsubmit={add}>
      <input class="input w-full !py-1.5 text-[13px]" placeholder="Add a task (no date)…" bind:value={addTitle} />
    </form>
    <div class="min-h-0 flex-1 overflow-y-auto p-2">
      {#each listGroups as g (g.key)}
        {#if g.items.length}
          <div role="group" class="mt-3 first:mt-0">
          <h3 class="mb-1 px-1 pt-1 text-[10.5px] font-semibold uppercase tracking-wider {g.key === 'overdue' ? 'text-rose-400' : 'text-zinc-500'}">{g.label} · {g.items.length}</h3>
          <ul class="flex flex-col gap-1">
            {#each g.items as t (t.id)}
              {@const q = questById(t.quest_id)}
              <li>
                <button
                  type="button"
                  draggable="true"
                  ondragstart={(e) => listDragStart(e, t)}
                  onclick={() => planTask(t)}
                  title="Drag onto the plan, or click to plan it"
                  class="relative block w-full cursor-grab overflow-hidden rounded-lg bg-zinc-800/60 py-1.5 pl-3 pr-2 text-left ring-1 ring-zinc-700/50 hover:bg-zinc-800 active:cursor-grabbing"
                >
                  <span class="absolute inset-y-0 left-0 w-1" style="background: {q?.color || 'transparent'}"></span>
                  <span class="line-clamp-2 text-[12.5px] leading-snug text-zinc-200">{taskTitle(t)}</span>
                  <span class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500">
                    {#if t.due}<span class={dayOf(t) < today ? 'text-rose-300' : ''}>{relDay(dayOf(t))}{timed(t) ? ` · ${t.due.slice(11, 16)}` : ''}</span>{/if}
                    {#if t.kind === 'exam'}<span class="text-rose-300">Exam</span>{:else if t.kind === 'deadline'}<span class="text-amber-300">Deadline</span>{/if}
                    {#if t.repeat}<Icon name="routines" cls="w-3 h-3" />{/if}
                    {#if q}<span class="truncate">{q.icon ? `${q.icon} ` : ''}{q.title}</span>{/if}
                    {#if plannedOn.has(t.id)}<span class="text-indigo-300">· planned {relDay(plannedOn.get(t.id))}</span>{/if}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
          </div>
        {/if}
      {/each}
    </div>
  </aside>
</div>
{#snippet dayTask(c)}
  {@const p = c.ref.p}
  <DayTaskBox
    task={{ id: p.task_id, title: p.title, done: p.done, quest_id: p.quest_id, kind: p.kind }}
    running={planRunning(p)}
    onOpen={() => openPlan(p)}
    onToggle={() => toggle(p)}
    onQuest={(id) => p.task_id && run(() => api.patch(`/api/tasks/${p.task_id}`, { quest_id: id }))}
    onPlay={() => play(p)}
    onDelete={() => unplan(p)}
    deleteLabel="Remove from plan"
  />
{/snippet}

<p class="mt-2 text-[11px] text-zinc-600">Plans your focus time on top of your calendar — tasks keep their dates, calendar events stay as they are (grey, read-only). Drag tasks from the list onto a time or a day · drag plans to move them · click an empty slot to plan there.</p>

<PlanSessionDialog bind:open={dialogOpen} plan={dialogPlan} tasks={openTasks} onsaved={load} />
