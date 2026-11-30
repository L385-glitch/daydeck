<script>
  // Plan tab: the next 7 days (starting today) as a time grid, like the
  // Calendar tab. Tasks with a time are blocks (drag to move, drag the lower
  // edge for the end); tasks with a day but no time sit in the day's top row;
  // calendar events show for context. The list on the right has what's open
  // for the next 7 days and everything without a date — drag from it onto a
  // time or a day, or drop a task on "No date" to take its date away.
  // Each day's top row starts with an "Add a task" field; its tasks are boxes
  // (DayTaskBox) to tick off, give a quest, time or delete right there. The
  // task the focus timer runs on gets a moving ring (box or timed block).
  import Icon from '../Icon.svelte';
  import WeekGrid from './WeekGrid.svelte';
  import PlanTaskDialog from './PlanTaskDialog.svelte';
  import DayTaskBox from './DayTaskBox.svelte';
  import FullDayToggle from '../cal/FullDayToggle.svelte';
  import { api } from '../../lib/api.js';
  import { fillHeight } from '../../lib/fillHeight.js';
  import { eventDays, fitBlocks } from '../../lib/calLayout.js';
  import { addDays, isoDate, todayIso, relDay, taskTitle } from '../../lib/util.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { loadQuests, loadTimer, questById, timer, watchTimer, startTimer, stopTimer, TASK_MIME, questGrid, toggleQuestFullDay } from '../../lib/quests.svelte.js';

  const REPEAT_KEY = 'daydeck-plan-repeating';
  const DEFAULT_COLOR = '#6366f1';
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  let first = $state(midnight(new Date())); // the plan always starts today (arrows move it 7 days)
  let tasks = $state([]);
  let events = $state([]);
  let showRepeating = $state(localStorage.getItem(REPEAT_KEY) !== '0');
  let dialogOpen = $state(false);
  let dialogTask = $state(null);
  let addTitle = $state('');
  let overList = $state(false);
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
      const [t, ev] = await Promise.all([api.get('/api/tasks?all=1'), api.get(`/api/events?from=${isos[0]}&to=${isos[isos.length - 1]}`), loadQuests()]);
      tasks = t;
      events = ev.filter((e) => !String(e.id).startsWith('task-')); // tasks are drawn as tasks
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
  const colorOf = (t) => questById(t.quest_id)?.color || DEFAULT_COLOR;
  const shown = (t) => showRepeating || !t.repeat;
  const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const taskStart = (t) => new Date(t.due).getTime(); // 'YYYY-MM-DDTHH:MM' is local time
  function taskEnd(t) {
    const s = taskStart(t);
    const e = t.due_end ? new Date(`${dayOf(t)}T${t.due_end}`).getTime() : 0;
    return e > s ? e : s + 30 * 60000;
  }

  // Blocks: the timed tasks of these days, and the calendar's timed events (for context).
  const items = $derived([
    ...events
      .filter((e) => !e.all_day)
      .map((e) => ({
        key: `ev-${e.id}`,
        ref: { kind: 'event', ev: e },
        start: Date.parse(e.start),
        end: Date.parse(e.end || e.start),
        color: e.calendar_color || '#71717a',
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
        color: colorOf(t),
        title: taskTitle(t),
        done: !!t.done,
        timing: timer.running?.task_id === t.id,
        movable: !t.done,
        resizable: !t.done,
      })),
  ]);

  // Only the hours from the earliest to the latest block, unless "Full day" is on.
  const hourRange = $derived(questGrid.fullDay ? null : fitBlocks(items, isos));

  // The top row: tasks with a day but no time, and all-day events.
  const allDay = $derived.by(() => {
    const out = Object.fromEntries(isos.map((i) => [i, []]));
    for (const e of events.filter((x) => x.all_day)) {
      const { first: a, last: b } = eventDays(e);
      for (const i of isos) {
        if (a <= i && i <= b) out[i].push({ key: `ev-${e.id}`, ref: { kind: 'event', ev: e }, title: e.title, color: e.calendar_color || '#71717a', fixed: true });
      }
    }
    for (const t of tasks) {
      const d = dayOf(t);
      if (!d || timed(t) || !out[d] || !shown(t)) continue;
      out[d].push({ key: `t-${t.id}`, ref: { kind: 'task', t, id: t.id }, title: taskTitle(t), color: colorOf(t), done: !!t.done });
    }
    for (const i of isos) out[i].sort((x, y) => (x.done ? 1 : 0) - (y.done ? 1 : 0) || (x.fixed ? 0 : 1) - (y.fixed ? 0 : 1));
    return out;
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

  // ---------- changes ----------
  function flash(msg) {
    alertMsg = msg;
    setTimeout(() => (alertMsg = ''), 4000);
  }
  async function patch(t, body) {
    tasks = tasks.map((x) => (x.id === t.id ? { ...x, ...body } : x)); // show it right away
    try {
      await api.patch(`/api/tasks/${t.id}`, body);
    } catch (e) {
      flash(e.message);
    }
    load();
  }

  // ---------- the boxes in each day's top row ----------
  async function addOnDay({ iso, title }) {
    try {
      await api.post('/api/tasks', { title, due: iso });
    } catch (e) {
      flash(e.message);
    }
    load();
  }
  async function toggle(t) {
    const done = !t.done;
    await patch(t, { done });
    if (done && timer.running?.task_id === t.id) await stopTimer().catch(() => {}); // like Home
  }
  async function play(t) {
    try {
      if (timer.running?.task_id === t.id) await stopTimer();
      else await startTimer({ task_id: t.id });
    } catch (e) {
      flash(e.message);
    }
  }
  async function remove(t) {
    if (!(await confirmDialog({ title: `Delete “${taskTitle(t)}”?`, message: 'The task is removed. Time already logged on it stays in the log.', confirmLabel: 'Delete', danger: true }))) return;
    tasks = tasks.filter((x) => x.id !== t.id);
    try {
      await api.del(`/api/tasks/${t.id}`);
    } catch (e) {
      flash(e.message);
    }
    if (timer.running?.task_id === t.id) loadTimer();
    load();
  }

  // A block was moved or its end dragged.
  function onChange(ref, { start, end }) {
    if (ref.kind !== 'task') return;
    const t = ref.t;
    const s = new Date(start);
    const e = new Date(end);
    const resized = start === taskStart(t);
    let dueEnd = null;
    if (t.due_end || resized) dueEnd = isoDate(e) === isoDate(s) ? hm(e) : '23:59';
    patch(t, { due: `${isoDate(s)}T${hm(s)}`, due_end: dueEnd });
  }

  // A task from the list (or the top row) was dropped on a time or a day.
  function onDropTask({ iso, minutes, id }) {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    if (minutes === null) return patch(t, { due: iso, due_end: null });
    const s = new Date(`${iso}T00:00`);
    s.setMinutes(minutes);
    const dur = timed(t) && t.due_end ? taskEnd(t) - taskStart(t) : 0; // keep its length
    const e = new Date(s.getTime() + dur);
    patch(t, { due: `${iso}T${hm(s)}`, due_end: dur && isoDate(e) === iso ? hm(e) : null });
  }

  const isTaskDrag = (e) => [...(e.dataTransfer?.types || [])].includes(TASK_MIME);
  function dropOnList(e) {
    if (!isTaskDrag(e)) return;
    e.preventDefault();
    overList = false;
    const t = tasks.find((x) => x.id === Number(e.dataTransfer.getData(TASK_MIME)));
    if (!t || !t.due) return;
    if (t.repeat) return flash('A repeating task needs a day.');
    patch(t, { due: null, due_end: null });
  }
  function dragOverList(e) {
    if (!isTaskDrag(e)) return;
    e.preventDefault();
    overList = true;
  }
  function listDragStart(e, t) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(TASK_MIME, String(t.id));
    e.dataTransfer.setData('text/plain', taskTitle(t));
  }

  // ---------- dialogs ----------
  function onOpen(ref) {
    if (ref.kind === 'event') {
      window.location.hash = `#/calendar?date=${eventDays(ref.ev).first}&view=day`;
      return;
    }
    openTask(ref.t);
  }
  function openTask(t) {
    dialogTask = t;
    dialogOpen = true;
  }
  function onSlot(day, minutes) {
    const s = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);
    const e = new Date(s.getTime() + 60 * 60000);
    openTask({ due: `${isoDate(s)}T${hm(s)}`, due_end: isoDate(e) === isoDate(s) ? hm(e) : null });
  }

  async function add(e) {
    e.preventDefault();
    const title = addTitle.trim();
    if (!title) return;
    addTitle = '';
    await api.post('/api/tasks', { title });
    load();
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
    <WeekGrid {days} {items} {allDay} range={hourRange} shade="past" now={timer.now} {onSlot} {onOpen} {onChange} {onDropTask} onAddTask={addOnDay} {dayTask} />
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
        {#if g.items.length || g.key === 'none'}
          <!-- Only "No date" takes drops: dropping a task there takes its date away. -->
          <div
            role="group"
            class="mt-3 rounded-lg first:mt-0 {g.key === 'none' && overList ? 'bg-indigo-500/10 ring-1 ring-indigo-400/50' : ''}"
            ondragover={(e) => g.key === 'none' && dragOverList(e)}
            ondragleave={(e) => g.key === 'none' && !e.currentTarget.contains(e.relatedTarget) && (overList = false)}
            ondrop={(e) => g.key === 'none' && dropOnList(e)}
          >
          <h3 class="mb-1 px-1 pt-1 text-[10.5px] font-semibold uppercase tracking-wider {g.key === 'overdue' ? 'text-rose-400' : 'text-zinc-500'}">{g.label} · {g.items.length}</h3>
          <ul class="flex flex-col gap-1">
            {#each g.items as t (t.id)}
              {@const q = questById(t.quest_id)}
              <li>
                <button
                  type="button"
                  draggable="true"
                  ondragstart={(e) => listDragStart(e, t)}
                  onclick={() => openTask(t)}
                  class="relative block w-full cursor-grab overflow-hidden rounded-lg bg-zinc-800/60 py-1.5 pl-3 pr-2 text-left ring-1 ring-zinc-700/50 hover:bg-zinc-800 active:cursor-grabbing"
                >
                  <span class="absolute inset-y-0 left-0 w-1" style="background: {q?.color || 'transparent'}"></span>
                  <span class="line-clamp-2 text-[12.5px] leading-snug text-zinc-200">{taskTitle(t)}</span>
                  <span class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500">
                    {#if t.due}<span class={dayOf(t) < today ? 'text-rose-300' : ''}>{relDay(dayOf(t))}{timed(t) ? ` · ${t.due.slice(11, 16)}` : ''}</span>{/if}
                    {#if t.kind === 'exam'}<span class="text-rose-300">Exam</span>{:else if t.kind === 'deadline'}<span class="text-amber-300">Deadline</span>{/if}
                    {#if t.repeat}<Icon name="routines" cls="w-3 h-3" />{/if}
                    {#if q}<span class="truncate">{q.icon ? `${q.icon} ` : ''}{q.title}</span>{/if}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
          {#if g.key === 'none' && !g.items.length}
            <p class="rounded-lg border border-dashed border-zinc-800 px-2 py-3 text-center text-[11px] text-zinc-600">Drop a task here to take its date away</p>
          {/if}
          </div>
        {/if}
      {/each}
    </div>
  </aside>
</div>
{#snippet dayTask(c)}
  {@const t = c.ref.t}
  <DayTaskBox
    task={t}
    running={!!timer.running && timer.running.task_id === t.id}
    onOpen={() => openTask(t)}
    onToggle={() => toggle(t)}
    onQuest={(id) => patch(t, { quest_id: id })}
    onPlay={() => play(t)}
    onDelete={() => remove(t)}
  />
{/snippet}

<p class="mt-2 text-[11px] text-zinc-600">Type in a day's top row to add a task there · drag tasks from the list onto a time or a day · drag blocks to move them · click an empty slot to add a task · tap anything to edit it</p>

<PlanTaskDialog bind:open={dialogOpen} task={dialogTask} onsaved={load} />
