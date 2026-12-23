<script>
  import { onRefresh } from '../lib/refresh.js';
  import Icon from '../components/Icon.svelte';
  import Dashboard from '../components/Dashboard.svelte';
  import { WIDGETS, defaultLayoutFor, MIN_W, MAX_W, MIN_H, MAX_H, widgetEnabled } from '../lib/widgets.js';
  import { api } from '../lib/api.js';
  import { toast } from '../lib/toast.svelte.js';
  import { todayIso, weekDays, addDays, isoDate, fmtFullDate, phoneQuery, dueLabel } from '../lib/util.js';
  import { onCalendarChange } from '../lib/live.js';
  import NowCard from '../components/NowCard.svelte';
  import FeedbackInbox from '../components/FeedbackInbox.svelte';
  import { isEnabled } from '../modules/state.svelte.js';
  import { timer, watchTimer } from '../lib/quests.svelte.js';
  import { setTodayOrder } from '../lib/todayClaims.svelte.js';

  const today = todayIso();
  const STORAGE_KEY = 'daydeck.today.layout.v1';
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // Once per device: "Next up" became "Add to Study" (the add form that was
  // folded away in the Study widget). It takes Next up's place, or comes
  // right after the Study widget; removing it later sticks.
  const STUDYADD_KEY = 'daydeck.today.studyadd.v1';
  function migrateStudyAdd(list) {
    let done = false;
    try {
      done = localStorage.getItem(STUDYADD_KEY) === '1';
      localStorage.setItem(STUDYADD_KEY, '1');
    } catch {
      /* ignore */
    }
    if (done || list.some((l) => l?.id === 'studyadd')) return list.filter((l) => l?.id !== 'nextup');
    const at = list.findIndex((l) => l?.id === 'nextup');
    if (at >= 0) return list.map((l, i) => (i === at ? { ...l, id: 'studyadd' } : l));
    const study = list.findIndex((l) => l?.id === 'study');
    const add = { id: 'studyadd', ...WIDGETS.studyadd.default };
    return study >= 0 ? [...list.slice(0, study + 1), add, ...list.slice(study + 1)] : [...list, add];
  }

  // The layout lives in the DB, one for desktops and one for phones
  // (/api/today/layout). This device keeps a copy per type for a fast first
  // paint and offline use. The old single local layout (v1, from before the
  // DB) is uploaded once for the type this device shows, if the DB has none.
  const cacheKey = (dev) => `daydeck.today.layout.v2.${dev}`;
  const readLocal = (key) => {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || 'null');
      return Array.isArray(raw) ? raw : null;
    } catch {
      return null;
    }
  };
  const writeLocal = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  };
  const defaultLayout = (dev) => defaultLayoutFor(dev);

  // Known widgets only, sizes in range. `fromV1`: the old local layout, which
  // still gets the one-time "Add to Study" step; saved layouts just drop "nextup".
  function normalize(list, { fromV1 = false } = {}) {
    const src = fromV1 ? migrateStudyAdd(list) : list.filter((l) => l?.id !== 'nextup');
    return src
      .filter((l) => l && WIDGETS[l.id])
      .map((l) => ({
        id: l.id,
        w: clamp(Number(l.w) || WIDGETS[l.id].default.w, MIN_W, MAX_W),
        h: clamp(Number(l.h) || WIDGETS[l.id].default.h, MIN_H, MAX_H),
      }));
  }

  // What to show before the server answers: this type's copy, else the old v1 layout, else the default.
  function localLayout(dev) {
    const cached = readLocal(cacheKey(dev));
    if (cached) return normalize(cached);
    const v1 = readLocal(STORAGE_KEY);
    if (v1) return normalize(v1, { fromV1: true });
    try {
      localStorage.setItem(STUDYADD_KEY, '1'); // the default layout has it already
    } catch {
      /* ignore */
    }
    return defaultLayout(dev);
  }

  const mobile = phoneQuery();
  let device = $state(mobile.matches ? 'phone' : 'desktop');
  let layout = $state(localLayout(device));
  // JSON of the layout the server has for `device`; null until it answered.
  // Only a layout that differs from it is saved, so nothing is written before
  // the server's layout is known.
  let synced = $state(null);
  let saveTimer;
  // Widgets of the saved layout this app version doesn't know (e.g. an older
  // desktop app against a newer server): not shown, but saved back unchanged.
  let unknown = [];
  const payload = () => [...layout, ...unknown];

  async function syncLayout(dev) {
    clearTimeout(saveTimer);
    synced = null;
    try {
      const r = await api.get(`/api/today/layout?device=${dev}`);
      if (dev !== device) return; // switched again meanwhile
      if (Array.isArray(r.layout)) {
        unknown = r.layout.filter((l) => l?.id !== 'nextup' && !WIDGETS[l?.id]);
        layout = normalize(r.layout);
        synced = JSON.stringify(payload());
      } else {
        unknown = [];
        // Nothing saved for this type yet: upload what this device shows.
        synced = '';
      }
    } catch {
      if (dev !== device) return;
      // Offline / old server: keep the local layout, save only real changes.
      unknown = [];
      synced = JSON.stringify(payload());
    }
    writeLocal(cacheKey(dev), layout);
    load();
  }
  syncLayout(device);

  // Crossing the phone width (window resized, tablet rotated) switches layouts.
  $effect(() => {
    const onChange = () => {
      const next = mobile.matches ? 'phone' : 'desktop';
      if (next === device) return;
      device = next;
      layout = localLayout(next);
      syncLayout(next);
    };
    mobile.addEventListener('change', onChange);
    return () => mobile.removeEventListener('change', onChange);
  });

  $effect(() => {
    const json = JSON.stringify([...layout, ...unknown]);
    const dev = device;
    writeLocal(cacheKey(dev), layout);
    if (synced === null || json === synced) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await api.put('/api/today/layout', { device: dev, layout: JSON.parse(json) });
        if (dev === device) synced = json;
      } catch {
        /* offline: the local copy has it; the next change tries again */
      }
    }, 400);
  });

  let loading = $state(true);
  let loaded = $state(false);
  let editing = $state(false);

  let events = $state([]);
  let routines = $state([]);
  let allTasks = $state([]);
  let noteList = $state([]);
  let linkedNotes = $state([]); // notes flagged as widget notes -> the note-checklist tile
  let weather = $state(null);
  let calendarCount = $state(null); // null = unknown (then no "add a calendar" hint)
  let courses = $state([]);

  // Tasks widget: what's due in the next 7 days (overdue included) and what has
  // no date — not everything that's open, which gets long.
  const horizon = isoDate(addDays(new Date(), 6));
  const tasks = $derived(allTasks.filter((t) => !t.done && (!t.due || t.due.slice(0, 10) <= horizon)));
  // Courses the study widget can tag a task with: the ones currently being taken.
  const activeCourses = $derived(courses.filter((c) => c.source !== 'roadmap' && c.status === 'active'));
  // Study widget: the next deadlines and exams (today on), soonest first.
  const studyUpcoming = $derived(
    allTasks
      .filter((t) => !t.done && t.due && (t.kind === 'deadline' || t.kind === 'exam') && t.due.slice(0, 10) >= today)
      .sort((a, b) => a.due.localeCompare(b.due))
      .slice(0, 5)
  );
  // id -> name, so the Tasks widget can label a task with its course.
  const courseName = $derived(Object.fromEntries(courses.map((c) => [c.id, c.name])));

  let hour = $state(new Date().getHours());
  $effect(() => {
    const t = setInterval(() => (hour = new Date().getHours()), 60_000);
    return () => clearInterval(t);
  });
  const greeting = $derived(hour < 11 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');
  const dateLabel = $derived(fmtFullDate(new Date()));

  const visibleIds = $derived(new Set(layout.map((l) => l.id)));

  // Widgets of switched-off modules stay in the saved layout (so they come
  // back in place when the module is switched on again) but aren't shown.
  const items = $derived(
    layout.filter((l) => widgetEnabled(l.id)).map((l) => {
      const meta = WIDGETS[l.id];
      const action = meta.action ? { ...meta.action } : null;
      return { ...l, title: meta.title, icon: meta.icon, action };
    })
  );

  // A task is shown in one widget only: the first in this order keeps it.
  $effect(() => setTodayOrder(items.map((i) => ({ id: i.id, title: i.title }))));

  // While a task is being timed: the Now card on top, and (unless switched
  // off) the other widgets fade until you point at one.
  const questsOn = $derived(isEnabled('quests'));
  $effect(() => (questsOn ? watchTimer() : undefined));
  const CALM_KEY = 'daydeck.today.calm';
  let calm = $state((() => {
    try {
      return localStorage.getItem(CALM_KEY) !== '0';
    } catch {
      return true;
    }
  })());
  $effect(() => {
    try {
      localStorage.setItem(CALM_KEY, calm ? '1' : '0');
    } catch {
      /* ignore */
    }
  });
  const focusing = $derived(questsOn && !!timer.running && !editing);

  function reorder(ids) {
    const byId = new Map(layout.map((l) => [l.id, l]));
    const hidden = layout.filter((l) => !widgetEnabled(l.id));
    layout = [...ids.map((id) => byId.get(id)).filter(Boolean), ...hidden];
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
    layout = defaultLayout(device);
    load();
  }

  // Schedule widget: the current calendar week, Monday to Sunday.
  async function loadSchedule() {
    const monday = weekDays()[0].date;
    events = await api.get(`/api/events?from=${isoDate(addDays(monday, -1))}&to=${isoDate(addDays(monday, 7))}`);
  }

  async function addStudyTask({ title, due, due_end, kind, course_id }) {
    const task = await api.post('/api/tasks', { title, due: due || null, due_end: due_end || null, kind, source: 'study', course_id: course_id || null });
    allTasks = await api.get('/api/tasks').catch(() => allTasks);
    return task;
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
      const has = (id) => widgetEnabled(id) && layout.some((l) => l.id === id);
      const jobs = [];
      if (has('schedule')) jobs.push(loadSchedule());
      if (has('schedule')) jobs.push(api.get('/api/calendars').then((c) => (calendarCount = c.length)).catch(() => {}));
      if (has('schedule')) {
        jobs.push(api.get('/api/weather').then((r) => (weather = r.days)).catch(() => (weather = null)));
      }
      if (has('routines')) jobs.push(api.get(`/api/routines/due?date=${today}`).then((r) => (routines = r)));
      if (has('tasks') || has('study')) jobs.push(api.get('/api/tasks').then((r) => (allTasks = r)));
      if (has('tasks') || has('study')) jobs.push(api.get('/api/study/courses').then((r) => (courses = r)));
      if (has('notes') || has('notewidget')) jobs.push(loadNotes());
      await Promise.all(jobs);
    } finally {
      loading = false;
      loaded = true;
    }
  }
  load();
  $effect(() => onRefresh(load));

  // Calendar changes (from Daydeck, a phone, or another device) refresh the
  // calendar tiles in place, within a few seconds.
  $effect(() =>
    onCalendarChange(() => {
      if (widgetEnabled('schedule') && layout.some((l) => l.id === 'schedule')) loadSchedule().catch(() => {});
    })
  );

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
      const r = await api.patch(`/api/tasks/${t.id}`, { done: true });
      if (r?.reminder_error) toast({ text: `Done here, but the calendar reminder wasn’t updated: ${r.reminder_error}`, error: true });
      // A recurring task (or a repeating reminder's task) rolls over to its
      // next date instead of disappearing.
      const rolled = (t.repeat || t.source === 'reminder') && r && !r.done && r.due;
      allTasks = rolled ? allTasks.map((x) => (x.id === t.id ? { ...x, due: r.due } : x)) : allTasks.filter((x) => x.id !== t.id);
      toast({
        text: rolled ? `“${t.title}” done — next one ${dueLabel(r.due)}` : `“${t.title}” done`,
        action: {
          label: 'Undo',
          run: async () => {
            await api.patch(`/api/tasks/${t.id}`, t.repeat ? { due: t.due, done: false } : { done: false });
            allTasks = await api.get('/api/tasks').catch(() => allTasks);
          },
        },
      });
    } catch (e) {
      toast({ text: `Couldn’t complete “${t.title}”: ${e.message}`, error: true });
    }
  }

  /** Resolves false when it wasn't saved (the widget then keeps the text). */
  async function addTask(title, due) {
    try {
      await api.post('/api/tasks', { title, due: due || today });
    } catch (e) {
      toast({ text: `Couldn’t add “${title}”: ${e.message}`, error: true });
      return false;
    }
    allTasks = await api.get('/api/tasks').catch(() => allTasks);
    return true;
  }

  // Note-checklist tile: the server owns the note body, we swap in its response.
  async function toggleNoteItem({ noteId, index }) {
    try {
      const updated = await api.post(`/api/notes/${noteId}/checklist/toggle`, { index });
      if (updated && !updated.queued) linkedNotes = linkedNotes.map((n) => (n.id === noteId ? updated : n));
    } catch (e) {
      toast({ text: `Couldn’t update the checklist: ${e.message}`, error: true });
    }
  }

  async function addNoteItem({ noteId, text }) {
    try {
      const updated = await api.post(`/api/notes/${noteId}/checklist/add`, { text });
      if (updated && !updated.queued) linkedNotes = linkedNotes.map((n) => (n.id === noteId ? updated : n));
    } catch (e) {
      toast({ text: `Couldn’t add “${text}”: ${e.message}`, error: true });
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
      data-tour="today-edit"
    >
      <Icon name="edit" cls="w-3.5 h-3.5" />
      {editing ? 'Done' : 'Edit'}
    </button>
  </header>

  <!-- the developer's replies and questions (Feedback); nothing while there are none -->
  <FeedbackInbox />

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
        {#each Object.keys(WIDGETS).filter(widgetEnabled) as id (id)}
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
    {#if focusing}<NowCard bind:calm />{/if}
    <div class="today-grid" class:calm={focusing && calm}>
    <Dashboard items={items} onReorder={reorder} onResize={resize}>
      {#snippet body(item)}
        {@const M = WIDGETS[item.id].component}
        {#if item.id === 'schedule'}
          <M {events} {weather} noCalendars={calendarCount === 0} />
        {:else if item.id === 'routines'}
          <M {routines} onToggle={toggleRoutine} />
        {:else if item.id === 'work'}
          <M />
        {:else if item.id === 'tasks'}
          <M {tasks} {today} courseName={courseName} onAdd={addTask} onComplete={completeTask} />
        {:else if item.id === 'study'}
          <M upcoming={studyUpcoming} />
        {:else if item.id === 'studyadd'}
          <M courses={activeCourses} onAdd={addStudyTask} />
        {:else if item.id === 'notes'}
          <M notes={noteList} />
        {:else if item.id === 'quests'}
          <M />
        {:else if item.id === 'notewidget'}
          <M notes={linkedNotes} onToggle={toggleNoteItem} onAdd={addNoteItem} onOpen={(id) => (window.location.hash = id ? `#/notes?id=${id}` : '#/notes')} />
        {/if}
      {/snippet}
    </Dashboard>
    </div>
  {/if}
</div>

<style>
  /* Calm while focusing: the other widgets fade until pointed at; the one
     with the running task stays bright. Reduced motion: no fade animation. */
  .today-grid :global(.dd-item) {
    transition: opacity 0.35s ease, filter 0.35s ease;
  }
  .today-grid.calm :global(.dd-item:not(:has(.dd-running-ring))) {
    opacity: 0.35;
    filter: saturate(0.5);
  }
  .today-grid.calm :global(.dd-item:hover),
  .today-grid.calm :global(.dd-item:focus-within) {
    opacity: 1;
    filter: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .today-grid :global(.dd-item) {
      transition: none;
    }
  }
</style>
