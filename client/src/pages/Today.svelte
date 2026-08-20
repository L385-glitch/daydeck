<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { todayIso, isoDate, addDays, weekDays, localDayIso, fmtTime, fmtFullDate, WEEKDAYS } from '../lib/util.js';

  const today = todayIso();
  let events = $state([]);
  let routines = $state([]);
  let tasks = $state([]);
  let shopping = $state([]);
  let loading = $state(true);
  let newTask = $state('');
  let weekStart = $state(weekDays()[0].date);
  let weekEvents = $state([]);

  const hour = new Date().getHours();
  const greeting = $derived(hour < 11 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');
  const dateLabel = $derived(fmtFullDate(new Date()));

  const weekDaysList = $derived(weekDays(weekStart));
  const isCurrentWeek = $derived(weekDaysList.some((d) => d.iso === today));
  const weekLabel = $derived.by(() => {
    const end = addDays(weekStart, 6);
    return `${weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  });

  const weekByDay = $derived.by(() => {
    const map = new Map();
    for (const ev of weekEvents) {
      const day = localDayIso(new Date(ev.start));
      if (!map.has(day)) map.set(day, []);
      map.get(day).push(ev);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.all_day === b.all_day ? String(a.start).localeCompare(String(b.start)) : a.all_day ? -1 : 1));
    }
    return map;
  });

  async function loadWeek() {
    const from = isoDate(addDays(weekStart, -1));
    const to = isoDate(addDays(weekStart, 7));
    weekEvents = await api.get(`/api/events?from=${from}&to=${to}`);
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

  async function load() {
    loading = true;
    try {
      [events, routines, tasks, shopping] = await Promise.all([
        api.get(`/api/events?from=${today}&to=${today}`),
        api.get(`/api/routines/due?date=${today}`),
        api.get('/api/tasks'),
        api.get('/api/shopping'),
        loadWeek(),
      ]);
      tasks = tasks.filter((t) => !t.done && (!t.due || t.due <= today));
      shopping = shopping.filter((s) => !s.done).slice(0, 6);
    } finally {
      loading = false;
    }
  }
  load();

  async function toggleRoutine(r) {
    const done = !r.done;
    r.done = done; // optimistic
    try {
      await api.post(`/api/routines/${r.id}/log`, { date: today, done });
    } catch {
      r.done = !done;
    }
  }

  async function completeTask(t) {
    try {
      await api.patch(`/api/tasks/${t.id}`, { done: true });
      tasks = tasks.filter((x) => x.id !== t.id);
    } catch { /* ignore */ }
  }

  async function addTask(e) {
    e.preventDefault();
    const t = newTask.trim();
    if (!t) return;
    newTask = '';
    await api.post('/api/tasks', { title: t, due: today });
    load();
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
</script>

<div>
  <header class="flex items-end justify-between mb-6">
    <div>
      <h1 class="text-2xl font-semibold text-zinc-100">{greeting}.</h1>
      <p class="mt-1 text-sm text-zinc-500">{dateLabel}</p>
    </div>
  </header>

  {#if loading}
    <div class="text-zinc-600 text-sm py-10 text-center">Loading…</div>
  {:else}
    <!-- Week -->
    <section class="card p-5 mb-4">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-semibold text-zinc-200 flex items-center gap-2">
          <Icon name="calendar" cls="w-4 h-4 text-indigo-400" />
          {isCurrentWeek ? 'This week' : weekLabel}
        </h2>
        <div class="flex items-center gap-1">
          {#if !isCurrentWeek}
            <button class="btn btn-ghost text-xs" onclick={goThisWeek}>This week</button>
          {/if}
          <button class="btn btn-ghost px-2" onclick={() => shiftWeek(-1)} aria-label="Previous week">
            <Icon name="chevronLeft" cls="w-4 h-4" />
          </button>
          <button class="btn btn-ghost px-2" onclick={() => shiftWeek(1)} aria-label="Next week">
            <Icon name="chevronRight" cls="w-4 h-4" />
          </button>
        </div>
      </div>
      <div class="mt-4 grid grid-cols-7 gap-1.5">
        {#each weekDaysList as d (d.iso)}
          {@const dayEvents = weekByDay.get(d.iso) || []}
          <button
            type="button"
            class="min-h-[96px] rounded-lg p-1.5 flex flex-col gap-1 text-left ring-1 transition-colors cursor-pointer {d.iso === today
              ? 'bg-indigo-500/10 ring-indigo-500/40'
              : 'ring-transparent hover:bg-zinc-800/40 hover:ring-zinc-700/50'}"
            title={`Open ${d.iso} in calendar`}
            onclick={() => openDay(d.iso)}
          >
            <span class="flex items-center gap-1.5">
              <span class="text-[10px] uppercase tracking-wide text-zinc-500">{WEEKDAYS[(d.date.getDay() + 6) % 7]}</span>
              <span
                class="text-xs font-medium w-6 h-6 grid place-items-center rounded-full {d.iso === today
                  ? 'bg-indigo-500 text-white'
                  : d.iso > today
                    ? 'text-zinc-300'
                    : 'text-zinc-500'}"
              >
                {d.date.getDate()}
              </span>
            </span>
            {#each dayEvents.slice(0, 3) as ev (ev.uid + ev.start)}
              <span
                class="flex items-center gap-1 rounded border px-1 py-0.5 text-[10px] leading-tight"
                style="background: {ev.calendar_color || '#818cf8'}26; border-color: {ev.calendar_color || '#818cf8'}55"
                title={`${ev.all_day ? 'All day · ' : ''}${ev.title}`}
              >
                <span class="w-1 h-1 rounded-full shrink-0" style="background: {ev.calendar_color || '#818cf8'}"></span>
                <span class="min-w-0 flex-1 truncate text-zinc-300">{#if !ev.all_day}{fmtTime(ev.start)} {/if}{ev.title}</span>
              </span>
            {/each}
            {#if dayEvents.length > 3}
              <span class="text-[10px] text-zinc-500 leading-none pl-1">+{dayEvents.length - 3} more</span>
            {/if}
          </button>
        {/each}
      </div>
    </section>

    <div class="grid gap-4 lg:grid-cols-3">
      <!-- Schedule -->
      <section class="card p-5">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-zinc-200 flex items-center gap-2">
            <Icon name="calendar" cls="w-4 h-4 text-indigo-400" /> Schedule
          </h2>
          <a href="#/calendar" class="text-xs text-zinc-500 hover:text-zinc-300">View month →</a>
        </div>
        <div class="mt-4 space-y-1">
          {#if events.length === 0}
            <p class="text-sm text-zinc-600 py-4 text-center">Nothing scheduled today.</p>
          {/if}
          {#each events as ev}
            <div class="flex gap-3 rounded-lg px-2 py-2 hover:bg-zinc-800/40 -mx-2">
              <div class="w-12 shrink-0 text-right">
                {#if ev.all_day}
                  <span class="chip ring-indigo-500/30 text-indigo-300 bg-indigo-500/10">all day</span>
                {:else}
                  <span class="text-xs font-medium text-zinc-300">{fmtTime(ev.start)}</span>
                {/if}
              </div>
              <div class="min-w-0">
                <p class="text-sm text-zinc-200 truncate flex items-center gap-1.5">
                  <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background: {ev.calendar_color || '#818cf8'}"></span>
                  {ev.title}
                </p>
                {#if ev.location}
                  <p class="text-xs text-zinc-500 truncate">{ev.location}</p>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </section>

      <!-- Routines -->
      <section class="card p-5">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-zinc-200 flex items-center gap-2">
            <Icon name="routines" cls="w-4 h-4 text-indigo-400" /> Routines
          </h2>
          <a href="#/routines" class="text-xs text-zinc-500 hover:text-zinc-300">Manage →</a>
        </div>
        <div class="mt-4 space-y-1">
          {#if routines.length === 0}
            <p class="text-sm text-zinc-600 py-4 text-center">No routines set for today.</p>
          {/if}
          {#each routines as r (r.id)}
            <button
              type="button"
              class="w-full flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-zinc-800/40 -mx-2 cursor-pointer text-left"
              onclick={() => toggleRoutine(r)}
            >
              <span
                class="w-5 h-5 shrink-0 rounded-full grid place-items-center ring-1 transition-colors {r.done
                  ? 'bg-emerald-500/20 ring-emerald-500/60 text-emerald-400'
                  : 'ring-zinc-700 text-transparent'}"
              >
                <Icon name="check" cls="w-3 h-3" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="text-sm {r.done ? 'text-zinc-500 line-through' : 'text-zinc-200'} block truncate">{r.name}</span>
              </span>
              {#if r.streak > 0}
                <span class="chip ring-orange-500/30 text-orange-300 bg-orange-500/10">{r.streak}d</span>
              {/if}
            </button>
          {/each}
        </div>
      </section>

      <!-- Task + shopping column -->
      <div class="space-y-4">
        <section class="card p-5">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-zinc-200 flex items-center gap-2">
              <Icon name="tasks" cls="w-4 h-4 text-indigo-400" /> Due &amp; open
            </h2>
            <a href="#/tasks" class="text-xs text-zinc-500 hover:text-zinc-300">All tasks →</a>
          </div>
          <form class="mt-3 flex gap-2" onsubmit={addTask}>
            <input class="input flex-1" placeholder="Quick add, due today…" bind:value={newTask} />
            <button class="btn btn-ghost px-2" type="submit" aria-label="Add task"><Icon name="plus" cls="w-4 h-4" /></button>
          </form>
          <div class="mt-3 space-y-1">
            {#if tasks.length === 0}
              <p class="text-sm text-zinc-600 py-2 text-center">All clear.</p>
            {/if}
            {#each tasks as t (t.id)}
              <div class="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 -mx-2">
                <button
                  type="button"
                  class="w-[18px] h-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-indigo-400 cursor-pointer"
                  aria-label="Complete"
                  onclick={() => completeTask(t)}
                ></button>
                <span class="text-sm text-zinc-300 truncate flex-1">{t.title}</span>
                {#if t.due}
                  <span class="chip {t.due < today ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">
                    {t.due}
                  </span>
                {/if}
              </div>
            {/each}
          </div>
        </section>

        <section class="card p-5">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-zinc-200 flex items-center gap-2">
              <Icon name="shopping" cls="w-4 h-4 text-indigo-400" /> Shopping
            </h2>
            <a href="#/shopping" class="text-xs text-zinc-500 hover:text-zinc-300">{shopping.length > 0 ? `${shopping.length} items →` : '→'}</a>
          </div>
          <div class="mt-3 space-y-1">
            {#if shopping.length === 0}
              <p class="text-sm text-zinc-600 py-2 text-center">List is empty.</p>
            {/if}
            {#each shopping as s (s.id)}
              <div class="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 -mx-2">
                <button type="button" class="w-[18px] h-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-emerald-400 cursor-pointer" aria-label="Bought" onclick={() => toggleShop(s)}></button>
                <span class="text-sm text-zinc-300 truncate">{s.title}</span>
                {#if s.note}
                  <span class="text-xs text-zinc-500 truncate">· {s.note}</span>
                {/if}
              </div>
            {/each}
          </div>
        </section>
      </div>
    </div>
  {/if}
</div>
