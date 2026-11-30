<script>
  // Plan tab: the week as a board, one column per day plus a "No date" column.
  // Drag a task to another day (or tap it to pick a day). Each day also shows
  // its calendar events, so you see how full it already is.
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import QuestSelect from './QuestSelect.svelte';
  import { api } from '../../lib/api.js';
  import { eventDays } from '../../lib/calLayout.js';
  import { addDays, isoDate, isoWeek, todayIso, fmtTime } from '../../lib/util.js';
  import { quests, loadQuests, questById, startTimer } from '../../lib/quests.svelte.js';

  const REPEAT_KEY = 'daydeck-plan-repeating';
  const today = todayIso();
  const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7));

  let monday = $state(startOfWeek(new Date()));
  let tasks = $state([]);
  let events = $state([]);
  let showRepeating = $state(localStorage.getItem(REPEAT_KEY) !== '0');
  let dragId = $state(null);
  let drop = $state(null); // { col, index }
  let adding = $state(null); // column key with the inline add field open
  let addTitle = $state('');
  let menu = $state(null); // task being edited in the tap menu
  let menuDraft = $state({ day: '', quest_id: null });

  $effect(() => {
    try {
      localStorage.setItem(REPEAT_KEY, showRepeating ? '1' : '0');
    } catch {
      /* ignore */
    }
  });

  const days = $derived(Array.from({ length: 7 }, (_, i) => isoDate(addDays(monday, i))));

  async function load() {
    const from = days[0];
    const to = days[6];
    try {
      const [t, ev] = await Promise.all([api.get('/api/tasks?all=1'), api.get(`/api/events?from=${from}&to=${to}`), loadQuests()]);
      tasks = t;
      events = ev.filter((e) => !String(e.id).startsWith('task-')); // tasks are on the board already
    } catch {
      /* offline */
    }
  }
  $effect(() => {
    days;
    load();
  });

  const dayOf = (t) => (t.due ? t.due.slice(0, 10) : null);
  const order = (a, b) =>
    (a.sort_order || 1e6) - (b.sort_order || 1e6) || (a.due || '').localeCompare(b.due || '') || b.priority - a.priority || a.id - b.id;
  const columnTasks = (key) =>
    tasks
      .filter((t) => (showRepeating || !t.repeat) && (key === 'none' ? !t.due && !t.done : dayOf(t) === key))
      .sort((a, b) => a.done - b.done || order(a, b));
  const dayEvents = (iso) =>
    events
      .filter((e) => {
        const { first, last } = eventDays(e);
        return first <= iso && iso <= last;
      })
      .sort((a, b) => (b.all_day ? 1 : 0) - (a.all_day ? 1 : 0) || String(a.start).localeCompare(String(b.start)));

  const columns = $derived([
    ...days.map((iso, i) => ({ key: iso, date: addDays(monday, i) })),
    { key: 'none', date: null },
  ]);

  const weekLabel = $derived.by(() => {
    const end = addDays(monday, 6);
    const f = (d, o) => d.toLocaleDateString(undefined, o);
    const sameMonth = end.getMonth() === monday.getMonth();
    return `Week ${isoWeek(monday)} · ${f(monday, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })} – ${f(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  });

  // ---------- drag & drop (pointer devices) ----------
  function dragStart(e, t) {
    dragId = t.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(t.id));
  }
  function dragOver(e, col) {
    if (dragId === null) return;
    const t = tasks.find((x) => x.id === dragId);
    if (col === 'none' && t?.repeat) return; // repeating tasks need a date
    e.preventDefault();
    const cards = [...e.currentTarget.querySelectorAll('[data-task]')].filter((el) => Number(el.dataset.task) !== dragId);
    let index = cards.length;
    for (const [i, el] of cards.entries()) {
      const r = el.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        index = i;
        break;
      }
    }
    drop = { col, index };
  }
  async function dropOn(e, col) {
    e.preventDefault();
    const id = dragId;
    const at = drop?.col === col ? drop.index : 0;
    dragId = null;
    drop = null;
    if (id === null) return;
    const ids = columnTasks(col).filter((t) => !t.done && t.id !== id).map((t) => t.id);
    ids.splice(at, 0, id);
    await saveColumn(col, ids);
  }
  function dragEnd() {
    dragId = null;
    drop = null;
  }

  async function saveColumn(col, ids) {
    // Show it right away, then save.
    const day = col === 'none' ? null : col;
    tasks = tasks.map((t) => {
      const i = ids.indexOf(t.id);
      if (i < 0) return t;
      return { ...t, due: day === null ? null : day + (t.due && t.due.length > 10 ? t.due.slice(10) : ''), sort_order: i + 1 };
    });
    await api.put('/api/quests/plan/order', { day, ids });
    load();
  }

  // ---------- tap menu (and keyboard / touch) ----------
  function openMenu(t) {
    menu = t;
    menuDraft = { day: dayOf(t) || '', quest_id: t.quest_id ?? null };
  }
  async function saveMenu() {
    const t = menu;
    const body = { quest_id: menuDraft.quest_id };
    const newDay = menuDraft.day || null;
    if (newDay !== dayOf(t)) {
      if (!newDay && t.repeat) body.due = t.due;
      else body.due = newDay ? newDay + (t.due && t.due.length > 10 ? t.due.slice(10) : '') : null;
    }
    menu = null;
    await api.patch(`/api/tasks/${t.id}`, body);
    load();
  }
  async function toggleDone(t) {
    menu = null;
    await api.patch(`/api/tasks/${t.id}`, { done: !t.done });
    load();
  }
  async function timeIt(t) {
    menu = null;
    await startTimer({ task_id: t.id });
    window.location.hash = '#/quests/home';
  }

  async function add(e, col) {
    e.preventDefault();
    const title = addTitle.trim();
    if (!title) return;
    addTitle = '';
    await api.post('/api/tasks', { title, due: col === 'none' ? null : col });
    load();
  }
</script>

<div class="flex flex-wrap items-center justify-between gap-2">
  <div class="flex items-center gap-1">
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Previous week" onclick={() => (monday = addDays(monday, -7))}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
    <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs ring-1 ring-zinc-800" onclick={() => (monday = startOfWeek(new Date()))}>This week</button>
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Next week" onclick={() => (monday = addDays(monday, 7))}><Icon name="chevronRight" cls="w-4 h-4" /></button>
    <span class="ml-2 text-sm text-zinc-300">{weekLabel}</span>
  </div>
  <label class="flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
    <input type="checkbox" class="accent-indigo-500" bind:checked={showRepeating} /> Repeating tasks
  </label>
</div>

<div class="mt-4 flex gap-2 overflow-x-auto pb-3">
  {#each columns as col (col.key)}
    {@const list = columnTasks(col.key)}
    {@const isToday = col.key === today}
    {@const past = col.key !== 'none' && col.key < today}
    <section
      class="flex w-56 shrink-0 flex-col rounded-2xl p-2 ring-1 lg:w-auto lg:min-w-0 lg:flex-1 {col.key === 'none'
        ? 'bg-zinc-900/40 ring-zinc-800/60'
        : isToday
          ? 'bg-indigo-500/[0.06] ring-indigo-500/30'
          : 'bg-zinc-900/60 ring-zinc-800/70'} {drop?.col === col.key ? '!ring-indigo-400/70' : ''}"
      aria-label={col.key === 'none' ? 'No date' : col.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
      ondragover={(e) => dragOver(e, col.key)}
      ondragleave={(e) => !e.currentTarget.contains(e.relatedTarget) && drop?.col === col.key && (drop = null)}
      ondrop={(e) => dropOn(e, col.key)}
    >
      <header class="mb-2 flex items-baseline justify-between px-1">
        {#if col.key === 'none'}
          <h2 class="text-xs font-semibold uppercase tracking-wider text-zinc-500">No date</h2>
        {:else}
          <h2 class="text-xs font-semibold uppercase tracking-wider {isToday ? 'text-indigo-300' : past ? 'text-zinc-600' : 'text-zinc-400'}">
            {col.date.toLocaleDateString(undefined, { weekday: 'short' })}
            <span class="ml-1 text-sm font-semibold normal-case tracking-normal {isToday ? 'text-indigo-200' : 'text-zinc-300'}">{col.date.getDate()}</span>
          </h2>
        {/if}
        <span class="text-[11px] tabular-nums text-zinc-600">{list.filter((t) => !t.done).length || ''}</span>
      </header>

      {#if col.key !== 'none'}
        {@const evs = dayEvents(col.key)}
        {#if evs.length}
          <ul class="mb-2 flex flex-col gap-0.5 px-1" aria-label="Events">
            {#each evs.slice(0, 4) as ev (ev.id)}
              <li class="flex items-center gap-1.5 truncate text-[11px] text-zinc-500" title={ev.title}>
                <span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {ev.calendar_color || '#71717a'}"></span>
                {#if !ev.all_day}<span class="tabular-nums text-zinc-600">{fmtTime(ev.start)}</span>{/if}
                <span class="truncate">{ev.title}</span>
              </li>
            {/each}
            {#if evs.length > 4}<li class="text-[11px] text-zinc-600">+{evs.length - 4} more</li>{/if}
          </ul>
        {/if}
      {/if}

      <ul class="flex min-h-10 flex-1 flex-col gap-1">
        {#each list as t, i (t.id)}
          {@const q = questById(t.quest_id)}
          {#if drop?.col === col.key && drop.index === list.filter((x) => !x.done && x.id !== dragId).indexOf(t) && !t.done}
            <li class="h-0.5 rounded-full bg-indigo-400" aria-hidden="true"></li>
          {/if}
          <li
            data-task={t.done ? undefined : t.id}
            draggable={!t.done}
            ondragstart={(e) => dragStart(e, t)}
            ondragend={dragEnd}
            class="group relative overflow-hidden rounded-lg bg-zinc-800/60 ring-1 ring-zinc-700/50 {t.done ? 'opacity-50' : 'cursor-grab active:cursor-grabbing'} {dragId === t.id ? 'opacity-40' : ''}"
          >
            {#if q}<span class="absolute inset-y-0 left-0 w-1" style="background: {q.color}"></span>{/if}
            <button type="button" class="block w-full px-2.5 py-1.5 text-left" onclick={() => openMenu(t)}>
              <span class="line-clamp-2 text-[13px] leading-5 {t.done ? 'text-zinc-500 line-through' : 'text-zinc-200'}">{t.title}</span>
              <span class="mt-0.5 flex flex-wrap items-center gap-1 text-[10.5px] text-zinc-500">
                {#if t.due && t.due.length > 10}<span class="tabular-nums">{t.due.slice(11, 16)}</span>{/if}
                {#if t.kind === 'exam'}<span class="text-rose-300">Exam</span>{:else if t.kind === 'deadline'}<span class="text-amber-300">Deadline</span>{/if}
                {#if t.repeat}<Icon name="routines" cls="w-3 h-3" />{/if}
                {#if q}<span class="truncate">{q.icon ? `${q.icon} ` : ''}{q.title}</span>{/if}
              </span>
            </button>
          </li>
        {/each}
        {#if drop?.col === col.key && drop.index >= list.filter((x) => !x.done && x.id !== dragId).length}
          <li class="h-0.5 rounded-full bg-indigo-400" aria-hidden="true"></li>
        {/if}
      </ul>

      {#if adding === col.key}
        <form class="mt-1" onsubmit={(e) => add(e, col.key)}>
          <!-- svelte-ignore a11y_autofocus -->
          <input class="input w-full !px-2 !py-1.5 text-[13px]" placeholder="New task…" bind:value={addTitle} autofocus onblur={() => !addTitle && (adding = null)} onkeydown={(e) => e.key === 'Escape' && (adding = null)} />
        </form>
      {:else}
        <button type="button" class="mt-1 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11.5px] text-zinc-500 opacity-70 hover:bg-zinc-800/60 hover:text-zinc-300 hover:opacity-100" onclick={() => ((adding = col.key), (addTitle = ''))}>
          <Icon name="plus" cls="w-3.5 h-3.5" /> Add
        </button>
      {/if}
    </section>
  {/each}
</div>
<p class="mt-1 text-[11px] text-zinc-600">Drag a task to another day, or tap it to pick a day and quest.</p>

<Modal open={!!menu} title={menu?.title || ''} size="sm" onclose={() => (menu = null)}>
  {#if menu}
    <div class="flex flex-col gap-3">
      <label class="text-xs text-zinc-500">Day
        <input class="input mt-1 w-full" type="date" bind:value={menuDraft.day} />
      </label>
      {#if menu.repeat && !menuDraft.day}<p class="text-xs text-amber-300">A repeating task needs a day.</p>{/if}
      {#if quests.list.length}
        <label class="text-xs text-zinc-500">Quest
          <QuestSelect bind:value={menuDraft.quest_id} cls="mt-1 w-full" />
        </label>
      {/if}
    </div>
  {/if}
  {#snippet footer()}
    {#if menu}
      {#if !menu.done}
        <button type="button" class="btn btn-ghost mr-auto text-sm" onclick={() => timeIt(menu)}><Icon name="play" cls="w-3.5 h-3.5" /> Start timer</button>
      {/if}
      <button type="button" class="btn btn-ghost text-sm" onclick={() => toggleDone(menu)}>{menu.done ? 'Not done' : 'Done'}</button>
      <button type="button" class="btn btn-primary text-sm" onclick={saveMenu} disabled={menu.repeat && !menuDraft.day}>Save</button>
    {/if}
  {/snippet}
</Modal>
