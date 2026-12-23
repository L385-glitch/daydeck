<script>
  // Calendar tab: the time log. Every timer run (and time logged by hand) is a
  // block in its quest's colour. It records time spent — it's not a planner.
  // Your calendar's events show underneath (grey, read-only) so you can see
  // what got done when; nothing here changes the calendar.
  // Click a block to edit or delete it, drag it to move it, drag its lower edge
  // to change its end, click an empty slot to log time you forgot to track.
  // The list under the grid has every entry of the week with Edit / Delete.
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import WeekGrid from './WeekGrid.svelte';
  import EntryDialog from './EntryDialog.svelte';
  import FullDayToggle from '../cal/FullDayToggle.svelte';
  import { fitBlocks } from '../../lib/calLayout.js';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { addDays, isoDate, isoWeek } from '../../lib/util.js';
  import { quests, loadQuests, timer, watchTimer, entrySeconds, fmtHours, fmtClock, questGrid, toggleQuestFullDay } from '../../lib/quests.svelte.js';

  const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7));

  let monday = $state(startOfWeek(new Date()));
  let entries = $state([]);
  let events = $state([]);
  let tasks = $state([]);
  let dialogOpen = $state(false);
  let dialogEntry = $state(null);
  let showList = $state(false);
  let alertMsg = $state('');

  $effect(() => watchTimer());

  const days = $derived(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  const range = $derived({ from: monday.toISOString(), to: addDays(monday, 7).toISOString() });

  async function load() {
    try {
      const [e, t, ev] = await Promise.all([
        api.get(`/api/quests/entries?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`),
        api.get('/api/tasks'),
        api.get(`/api/events?from=${isoDate(monday)}&to=${isoDate(addDays(monday, 6))}`).catch(() => []),
        loadQuests(),
      ]);
      entries = e;
      tasks = t;
      events = ev.filter((x) => !x.all_day && !String(x.id).startsWith('task-'));
    } catch {
      /* offline */
    }
  }
  $effect(() => {
    range;
    load();
  });
  $effect(() => onRefresh(load));
  // A timer started or stopped elsewhere shows up here.
  let lastRunning;
  $effect(() => {
    const id = timer.running?.id ?? null;
    if (lastRunning !== undefined && id !== lastRunning) load();
    lastRunning = id;
  });

  const items = $derived([
    ...events.map((ev) => ({
      key: `ev-${ev.id}`,
      ref: { calendarEvent: ev },
      start: Date.parse(ev.start),
      end: Date.parse(ev.end || ev.start),
      color: ev.calendar_color || '#71717a',
      title: ev.title,
      dim: true,
    })),
    ...entries.map((e) => ({
      key: e.id,
      ref: e,
      start: Date.parse(e.started_at),
      end: e.ended_at ? Date.parse(e.ended_at) : timer.now,
      color: e.quest_color || '#71717a',
      title: e.title || 'Untitled',
      running: !e.ended_at,
      movable: !!e.ended_at,
      resizable: !!e.ended_at,
    })),
  ]);

  // Only the hours from the earliest to the latest entry (a running timer
  // counts up to now), unless "Full day" is on.
  const hourRange = $derived(questGrid.fullDay ? null : fitBlocks(items, days.map(isoDate)));

  const totals = $derived.by(() => {
    const from = Date.parse(range.from);
    const to = Date.parse(range.to);
    const byQuest = new Map();
    let all = 0;
    for (const e of entries) {
      const s = entrySeconds(e, from, to, timer.now);
      all += s;
      const k = e.quest_id || 0;
      byQuest.set(k, (byQuest.get(k) || 0) + s);
    }
    return { all, byQuest };
  });
  const questTotals = $derived(
    [...totals.byQuest.entries()]
      .filter(([id, s]) => id && s > 0)
      .map(([id, s]) => ({ q: quests.list.find((q) => q.id === id), s }))
      .filter((x) => x.q)
      .sort((a, b) => b.s - a.s)
  );
  const targetSum = $derived(quests.list.filter((q) => q.status === 'active' && q.weekly_hours).reduce((n, q) => n + q.weekly_hours * 3600, 0));

  const weekLabel = $derived(
    `Week ${isoWeek(monday)} · ${monday.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${addDays(monday, 6).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
  );

  // ---------- creating / editing / deleting ----------
  function newAt(day, minutes) {
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);
    if (start.getTime() > Date.now()) return; // the log is for time already spent
    const end = new Date(Math.min(start.getTime() + 30 * 60000, Date.now()));
    dialogEntry = { started_at: start.toISOString(), ended_at: end.toISOString() };
    dialogOpen = true;
  }
  function newNow() {
    const end = new Date();
    dialogEntry = { started_at: new Date(end.getTime() - 30 * 60000).toISOString(), ended_at: end.toISOString() };
    dialogOpen = true;
  }
  function edit(e) {
    if (e.calendarEvent) {
      window.location.hash = `#/calendar?date=${e.calendarEvent.start.slice(0, 10)}&view=day`;
      return;
    }
    dialogEntry = e;
    dialogOpen = true;
  }
  async function remove(e) {
    if (!(await confirmDialog({ title: 'Delete this time?', message: `“${e.title || 'Untitled'}” is removed from the log.`, confirmLabel: 'Delete', danger: true }))) return;
    await api.del(`/api/quests/entries/${e.id}`);
    load();
  }
  async function moved(e, { start, end }) {
    try {
      await api.patch(`/api/quests/entries/${e.id}`, { started_at: new Date(start).toISOString(), ended_at: new Date(end).toISOString() });
    } catch (err) {
      alertMsg = err.message;
      setTimeout(() => (alertMsg = ''), 4000);
    }
    load();
  }

  const fmtHm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const sortedEntries = $derived([...entries].sort((a, b) => b.started_at.localeCompare(a.started_at)));
</script>

<div class="flex flex-wrap items-center justify-between gap-2">
  <div class="flex items-center gap-1">
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Previous week" onclick={() => (monday = addDays(monday, -7))}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
    <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs ring-1 ring-zinc-800" onclick={() => (monday = startOfWeek(new Date()))}>This week</button>
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Next week" onclick={() => (monday = addDays(monday, 7))}><Icon name="chevronRight" cls="w-4 h-4" /></button>
    <span class="ml-2 text-sm text-zinc-300">{weekLabel}</span>
  </div>
  <div class="flex items-center gap-2">
    <FullDayToggle on={questGrid.fullDay} onclick={toggleQuestFullDay} fitTitle="Showing only the hours with logged time" />
    <button type="button" class="btn btn-ghost ring-1 ring-zinc-700 text-xs" onclick={() => (showList = !showList)} aria-expanded={showList}>
      <Icon name="checklist" cls="w-3.5 h-3.5" /> {showList ? 'Hide list' : 'All entries'}
    </button>
    <button type="button" class="btn btn-ghost ring-1 ring-zinc-700 text-xs" onclick={newNow}><Icon name="plus" cls="w-3.5 h-3.5" /> Log time</button>
  </div>
</div>

<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-400">
  <span>Total <span class="font-medium tabular-nums text-zinc-100">{fmtHours(totals.all)}</span>{#if targetSum}<span class="text-zinc-500"> / {fmtHours(targetSum)} target</span>{/if}</span>
  {#each questTotals as { q, s } (q.id)}
    <span class="flex items-center gap-1.5">
      <span class="h-2 w-2 rounded-full" style="background: {q.color}"></span>
      {q.title} <span class="tabular-nums text-zinc-300">{fmtHours(s)}</span>{#if q.weekly_hours}<span class="text-zinc-600">/ {q.weekly_hours} h</span>{/if}
    </span>
  {/each}
  {#if totals.byQuest.get(0)}<span class="text-zinc-500">Other <span class="tabular-nums text-zinc-400">{fmtHours(totals.byQuest.get(0))}</span></span>{/if}
</div>
{#if alertMsg}<p class="mt-2 text-sm text-rose-400" role="alert">{alertMsg}</p>{/if}

{#if showList}
  <div class="card mt-3 max-h-72 overflow-y-auto">
    {#if !sortedEntries.length}
      <p class="p-4 text-center text-sm text-zinc-500">Nothing logged this week.</p>
    {/if}
    <ul class="divide-y divide-zinc-800/70">
      {#each sortedEntries as e (e.id)}
        <li class="flex items-center gap-3 px-3 py-2">
          <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {e.quest_color || '#71717a'}"></span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm text-zinc-200">{e.title || 'Untitled'}</span>
            <span class="block text-[11px] text-zinc-500 tabular-nums">
              {new Date(e.started_at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} ·
              {fmtHm(e.started_at)}–{e.ended_at ? fmtHm(e.ended_at) : 'now'} · {fmtClock(entrySeconds(e, -Infinity, Infinity, timer.now))}{e.quest_title ? ` · ${e.quest_title}` : ''}
            </span>
          </span>
          <button type="button" class="btn btn-ghost !p-1.5" aria-label="Edit “{e.title}”" title="Edit" onclick={() => edit(e)}><Icon name="edit" cls="w-4 h-4" /></button>
          <button type="button" class="btn btn-danger !p-1.5" aria-label="Delete “{e.title}”" title="Delete" onclick={() => remove(e)}><Icon name="trash" cls="w-4 h-4" /></button>
        </li>
      {/each}
    </ul>
  </div>
{/if}

<div class="mt-3">
  <WeekGrid {days} {items} range={hourRange} shade="future" now={timer.now} onSlot={newAt} onOpen={edit} onChange={moved} />
</div>
<p class="mt-2 text-[11px] text-zinc-600">Click a block to edit or delete it · drag to move · drag its lower edge to change the end · click an empty slot to log time</p>

<EntryDialog bind:open={dialogOpen} entry={dialogEntry} {tasks} onsaved={load} />
