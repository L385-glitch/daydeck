<script>
  import Icon from '../components/Icon.svelte';
  import Dashboard from '../components/Dashboard.svelte';
  import { WIDGETS, DEFAULT_LAYOUT, MIN_W, MAX_W, MIN_H, MAX_H } from '../lib/widgets.js';
  import { api } from '../lib/api.js';
  import { todayIso, weekDays, addDays, isoDate, fmtFullDate } from '../lib/util.js';
  import { loadWeekCount } from '../lib/weekPref.js';

  const today = todayIso();
  const STORAGE_KEY = 'daydeck.today.layout.v1';
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function loadLayout() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!Array.isArray(raw)) return DEFAULT_LAYOUT.map((l) => ({ ...l }));
      return raw
        .filter((l) => l && WIDGETS[l.id])
        .map((l) => ({
          id: l.id,
          w: clamp(Number(l.w) || WIDGETS[l.id].default.w, MIN_W, MAX_W),
          h: clamp(Number(l.h) || WIDGETS[l.id].default.h, MIN_H, MAX_H),
        }));
    } catch {
      return DEFAULT_LAYOUT.map((l) => ({ ...l }));
    }
  }

  let layout = $state(loadLayout());
  let loading = $state(true);
  let loaded = $state(false);
  let editing = $state(false);

  let events = $state([]);
  let routines = $state([]);
  let allTasks = $state([]);
  let shopping = $state([]);
  let weekStart = $state(weekDays()[0].date);
  let weekEvents = $state([]);
  let week2Start = $state(null);
  let week2Events = $state([]);
  let weekCount = $state(loadWeekCount());
  let noteList = $state([]);
  let linkedNotes = $state([]); // notes flagged as widget notes -> the note-checklist tile
  let health = $state(null);
  let weather = $state(null);
  let courses = $state([]);

  // Tasks widget: due today or overdue, plus items added from the study widget.
  const tasks = $derived(allTasks.filter((t) => !t.done && ((!t.due || t.due <= today) || t.source === 'study')));
  // Courses the study widget can tag a task with: the ones currently being taken.
  const activeCourses = $derived(courses.filter((c) => c.source !== 'roadmap' && c.status === 'active'));
  // id -> name, so the Tasks widget can label a task with its course.
  const courseName = $derived(Object.fromEntries(courses.map((c) => [c.id, c.name])));

  const hour = new Date().getHours();
  const greeting = $derived(hour < 11 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');
  const dateLabel = $derived(fmtFullDate(new Date()));

  const visibleIds = $derived(new Set(layout.map((l) => l.id)));

  const weekTitle = $derived.by(() => {
    if (weekCount === 2) return 'This week & next';
    const list = weekDays(weekStart);
    if (list.some((d) => d.iso === today)) return 'This week';
    const end = addDays(weekStart, 6);
    return `${weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(
      undefined,
      { month: 'short', day: 'numeric', year: 'numeric' }
    )}`;
  });

  // The week(s) the Week widget renders: one (shiftable) week, or the current + next week stacked.
  const weekList = $derived.by(() => {
    if (weekCount === 2 && week2Start) {
      return [
        { start: weekStart, events: weekEvents },
        { start: week2Start, events: week2Events },
      ];
    }
    return [{ start: weekStart, events: weekEvents }];
  });

  const items = $derived(
    layout.map((l) => {
      const meta = WIDGETS[l.id];
      let action = meta.action ? { ...meta.action } : null;
      if (l.id === 'shopping') {
        action = { href: '#/shopping', label: shopping.length > 0 ? `${shopping.length} items →` : 'List →' };
      }
      return { ...l, title: l.id === 'week' ? weekTitle : meta.title, icon: meta.icon, action };
    })
  );

  $effect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  });

  function reorder(ids) {
    const byId = new Map(layout.map((l) => [l.id, l]));
    layout = ids.map((id) => byId.get(id)).filter(Boolean);
  }

  function resize(id, patch) {
    layout = layout.map((l) => (l.id === id ? { ...l, ...patch } : l));
  }

  async function toggleWidget(id) {
    if (visibleIds.has(id)) {
      // The note-checklist tile is the home of all flagged notes: removing it
      // unlinks them, otherwise loadNotes() would pull it straight back.
      if (id === 'notewidget') {
        for (const n of linkedNotes) {
          api.patch(`/api/notes/${n.id}`, { widget: false }).catch(() => {});
        }
        linkedNotes = [];
      }
      layout = layout.filter((l) => l.id !== id);
    } else {
      layout = [...layout, { id, ...WIDGETS[id].default }];
    }
    load();
  }

  function resetLayout() {
    layout = DEFAULT_LAYOUT.map((l) => ({ ...l }));
    load();
  }

  async function loadWeek() {
    if (weekCount === 2) {
      // Pinned: always the current week on top and the following week below it.
      const monday = weekDays()[0].date;
      weekStart = monday;
      week2Start = addDays(monday, 7);
      const from = isoDate(addDays(monday, -1));
      const to = isoDate(addDays(week2Start, 7));
      const all = await api.get(`/api/events?from=${from}&to=${to}`);
      const w1s = monday.getTime();
      const w1e = addDays(monday, 7).getTime();
      const w2e = addDays(week2Start, 7).getTime();
      const overlaps = (ev, s, e) => {
        const es = new Date(ev.start).getTime();
        const ee = ev.end ? new Date(ev.end).getTime() : es;
        return es < e && ee >= s;
      };
      weekEvents = all.filter((ev) => overlaps(ev, w1s, w1e));
      week2Events = all.filter((ev) => overlaps(ev, w1e, w2e));
    } else {
      const from = isoDate(addDays(weekStart, -1));
      const to = isoDate(addDays(weekStart, 7));
      weekEvents = await api.get(`/api/events?from=${from}&to=${to}`);
      week2Start = null;
      week2Events = [];
    }
  }

  // Schedule widget: upcoming events in the next 24 hours (may span two calendar days)
  async function loadSchedule() {
    const now = new Date();
    const end = new Date(now.getTime() + 24 * 3600 * 1000);
    const all = await api.get(`/api/events?from=${isoDate(now)}&to=${isoDate(end)}`);
    const ws = now.getTime();
    const we = end.getTime();
    events = all.filter((ev) => {
      const s = new Date(ev.start).getTime();
      const e = ev.end ? new Date(ev.end).getTime() : s;
      return s <= we && e >= ws;
    });
  }

  function shiftWeek(delta) {
    weekStart = addDays(weekStart, 7 * delta);
    loadWeek();
  }

  function goThisWeek() {
    weekStart = weekDays()[0].date;
    loadWeek();
  }

  function openDay(iso) {
    window.location.hash = `#/calendar?date=${iso}`;
  }

  async function addStudyTask({ title, due, kind, course_id }) {
    try {
      await api.post('/api/tasks', { title, due: due || null, kind, source: 'study', course_id: course_id || null });
      allTasks = await api.get('/api/tasks');
    } catch {
      /* ignore */
    }
  }

  async function loadNotes() {
    const all = await api.get('/api/notes');
    noteList = all.slice(0, 5);
    linkedNotes = all.filter((n) => n.widget);
    // Flagged notes pull the checklist tile onto the page automatically.
    if (linkedNotes.length && !layout.some((l) => l.id === 'notewidget')) {
      layout = [...layout, { id: 'notewidget', ...WIDGETS.notewidget.default }];
    }
  }

  async function load() {
    if (!loaded) loading = true;
    try {
      const has = (id) => layout.some((l) => l.id === id);
      const jobs = [];
      if (has('schedule')) jobs.push(loadSchedule());
      if (has('week')) jobs.push(loadWeek());
      if (has('schedule')) {
        jobs.push(api.get('/api/weather').then((r) => (weather = r.days)).catch(() => (weather = null)));
      }
      if (has('routines')) jobs.push(api.get(`/api/routines/due?date=${today}`).then((r) => (routines = r)));
      if (has('tasks') || has('study')) jobs.push(api.get('/api/tasks').then((r) => (allTasks = r)));
      if (has('tasks') || has('study')) jobs.push(api.get('/api/study/courses').then((r) => (courses = r)));
      if (has('shopping')) {
        jobs.push(api.get('/api/shopping').then((r) => (shopping = r.filter((s) => !s.done).slice(0, 6))));
      }
      if (has('notes') || has('notewidget')) jobs.push(loadNotes());
      if (has('health')) {
        jobs.push(api.get('/api/health/summary').then((r) => (health = r)).catch((e) => (health = { error: e.message })));
      }
      await Promise.all(jobs);
    } finally {
      loading = false;
      loaded = true;
    }
  }
  load();

  async function toggleRoutine(r) {
    const done = !r.done;
    r.done = done; // optimistic
    if (r.week && r.week_today != null) r.week[r.week_today] = done ? 'done' : 'open';
    try {
      await api.post(`/api/routines/${r.id}/log`, { date: today, done });
    } catch {
      r.done = !done;
      if (r.week && r.week_today != null) r.week[r.week_today] = done ? 'open' : 'done';
    }
  }

  async function completeTask(t) {
    try {
      await api.patch(`/api/tasks/${t.id}`, { done: true });
      allTasks = allTasks.filter((x) => x.id !== t.id);
    } catch {
      /* ignore */
    }
  }

  async function addTask(title) {
    try {
      await api.post('/api/tasks', { title, due: today });
      allTasks = await api.get('/api/tasks');
    } catch {
      /* ignore */
    }
  }

  async function toggleShop(item) {
    item.done = !item.done;
    try {
      await api.patch(`/api/shopping/${item.id}`, { done: item.done });
      if (item.done) shopping = shopping.filter((s) => s.id !== item.id);
    } catch {
      item.done = !item.done;
    }
  }

  // Note-checklist tile: the server owns the note body, we swap in its response.
  async function toggleNoteItem({ noteId, index }) {
    try {
      const updated = await api.post(`/api/notes/${noteId}/checklist/toggle`, { index });
      linkedNotes = linkedNotes.map((n) => (n.id === noteId ? updated : n));
    } catch {
      /* ignore */
    }
  }

  async function addNoteItem({ noteId, text }) {
    try {
      const updated = await api.post(`/api/notes/${noteId}/checklist/add`, { text });
      linkedNotes = linkedNotes.map((n) => (n.id === noteId ? updated : n));
    } catch {
      /* ignore */
    }
  }
</script>

<div>
  <header class="flex items-end justify-between mb-6">
    <div>
      <h1 class="text-2xl font-semibold text-zinc-100">{greeting}.</h1>
      <p class="mt-1 text-sm text-zinc-400">{dateLabel}</p>
    </div>
    <button
      type="button"
      class="btn text-xs {editing
        ? 'bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/50 hover:bg-indigo-500/25'
        : 'btn-ghost'}"
      onclick={() => (editing = !editing)}
    >
      <Icon name="edit" cls="w-3.5 h-3.5" />
      {editing ? 'Done' : 'Edit'}
    </button>
  </header>

  {#if editing}
    <section class="card p-4 mb-4">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-semibold text-zinc-200">Widgets</h2>
        <button type="button" class="btn btn-ghost text-xs" onclick={resetLayout}>Reset layout</button>
      </div>
      <p class="mt-1 text-xs text-zinc-400">
        Drag a widget by its grip to move it, drag its right or bottom edge to resize it. Click a widget below to add or
        remove it.
      </p>
      <div class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {#each Object.keys(WIDGETS) as id (id)}
          {@const on = visibleIds.has(id)}
          <button
            type="button"
            class="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm ring-1 transition-colors cursor-pointer {on
              ? 'bg-indigo-500/10 text-zinc-200 ring-indigo-500/40'
              : 'text-zinc-400 ring-zinc-800 hover:text-zinc-200 hover:ring-zinc-700'}"
            onclick={() => toggleWidget(id)}
          >
            <Icon name={WIDGETS[id].icon} cls="w-4 h-4 {on ? 'text-indigo-400' : 'text-zinc-500'}" />
            <span class="flex-1">{WIDGETS[id].title}</span>
            {#if on}
              <Icon name="check" cls="w-4 h-4 text-emerald-400" />
            {:else}
              <Icon name="plus" cls="w-4 h-4" />
            {/if}
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if loading}
    <div class="py-10 text-center text-sm text-zinc-400">Loading…</div>
  {:else if items.length === 0}
    <div class="card p-10 text-center">
      <p class="text-sm text-zinc-400">Your Today page is empty.</p>
      <button type="button" class="btn btn-primary mt-4" onclick={() => (editing = true)}>
        <Icon name="plus" cls="w-4 h-4" />
        Add widgets
      </button>
    </div>
  {:else}
    <Dashboard items={items} onReorder={reorder} onResize={resize}>
      {#snippet body(item)}
        {@const M = WIDGETS[item.id].component}
        {#if item.id === 'week'}
          <M
            weeks={weekList}
            {today}
            showNav={weekCount === 1}
            onShift={shiftWeek}
            onThisWeek={goThisWeek}
            onOpenDay={openDay}
          />
        {:else if item.id === 'schedule'}
          <M {events} {weather} />
        {:else if item.id === 'routines'}
          <M {routines} onToggle={toggleRoutine} />
        {:else if item.id === 'tasks'}
          <M {tasks} {today} courseName={courseName} onAdd={addTask} onComplete={completeTask} />
        {:else if item.id === 'shopping'}
          <M items={shopping} onToggle={toggleShop} />
        {:else if item.id === 'study'}
          <M courses={activeCourses} onAdd={addStudyTask} />
        {:else if item.id === 'notes'}
          <M notes={noteList} />
        {:else if item.id === 'notewidget'}
          <M notes={linkedNotes} onToggle={toggleNoteItem} onAdd={addNoteItem} onOpen={() => (window.location.hash = '#/notes')} />
        {:else if item.id === 'health'}
          <M data={health} />
        {/if}
      {/snippet}
    </Dashboard>
  {/if}
</div>
