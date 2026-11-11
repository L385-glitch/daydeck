<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import EventDialog from '../components/EventDialog.svelte';
  import CalDavDialog from '../components/CalDavDialog.svelte';
  import {
    isoDate,
    todayIso,
    fmtTime,
    fmtMonthYear,
    monthGrid,
    localDayIso,
    relDay,
    addDays,
    WEEKDAYS,
  } from '../lib/util.js';

  const initial = (() => {
    const m = (window.location.hash || '').match(/date=(\d{4}-\d{2}-\d{2})/);
    return m ? new Date(`${m[1]}T12:00:00`) : new Date();
  })();
  let viewY = $state(initial.getFullYear());
  let viewM = $state(initial.getMonth());
  let selected = $state(isoDate(initial));
  let events = $state([]);
  let calendars = $state([]);
  let hidden = $state(new Set());
  let loading = $state(false);
  let caldav = $state(null);

  let dialogOpen = $state(false);
  let dialogEvent = $state(null);
  let davOpen = $state(false);

  function openCreate(isoDay) {
    dialogEvent = { __new: true };
    dialogDate = isoDay || selected;
    dialogOpen = true;
  }
  let dialogDate = $state(null);

  function openEvent(ev) {
    dialogEvent = ev;
    dialogDate = null;
    dialogOpen = true;
  }

  // Phones: fewer event chips per day cell so titles stay readable in the
  // narrow 7-column month grid.
  const mobileQuery = window.matchMedia('(max-width: 767px)');
  let isMobile = $state(mobileQuery.matches);
  mobileQuery.addEventListener('change', (e) => (isMobile = e.matches));
  const maxChips = $derived(isMobile ? 2 : 3);

  const grid = $derived(monthGrid(viewY, viewM));

  const visibleEvents = $derived(events.filter((ev) => !hidden.has(ev.calendar_id)));

  const byDay = $derived.by(() => {
    const map = new Map();
    for (const ev of visibleEvents) {
      const day = localDayIso(new Date(ev.start));
      if (!map.has(day)) map.set(day, []);
      map.get(day).push(ev);
    }
    for (const list of map.values()) list.sort((a, b) => (a.all_day === b.all_day ? String(a.start).localeCompare(String(b.start)) : a.all_day ? -1 : 1));
    return map;
  });

  const selectedEvents = $derived(byDay.get(selected) || []);

  function dotColor(ev) {
    return ev.calendar_color || (ev.all_day ? '#38bdf8' : '#818cf8');
  }

  function toggleCalendar(id) {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    hidden = next;
  }

  async function load() {
    loading = true;
    const first = grid[0]?.date;
    const last = grid[41]?.date;
    if (!first) return;
    const from = isoDate(addDays(first, -1));
    const to = isoDate(addDays(last, 1));
    try {
      [events, calendars] = await Promise.all([
        api.get(`/api/events?from=${from}&to=${to}`),
        api.get('/api/calendars'),
      ]);
      caldav = await api.get('/api/caldav').catch(() => null);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    viewY;
    viewM;
    load();
  });

  function shiftMonth(delta) {
    const d = new Date(viewY, viewM + delta, 1);
    viewY = d.getFullYear();
    viewM = d.getMonth();
  }

  function goToday() {
    const d = new Date();
    viewY = d.getFullYear();
    viewM = d.getMonth();
    selected = todayIso();
  }
</script>

<div>
  <header class="flex flex-wrap items-center justify-between gap-3 mb-5">
    <h1 class="text-xl font-semibold text-zinc-100 capitalize">{fmtMonthYear(viewY, viewM)}</h1>
    <div class="flex items-center gap-1">
      <button class="btn btn-ghost px-2" onclick={() => shiftMonth(-1)} aria-label="Previous month"><Icon name="chevronLeft" cls="w-4 h-4" /></button>
      <button class="btn btn-ghost" onclick={goToday}>Today</button>
      <button class="btn btn-ghost px-2" onclick={() => shiftMonth(1)} aria-label="Next month"><Icon name="chevronRight" cls="w-4 h-4" /></button>
      <button class="btn btn-primary text-xs ml-2" onclick={() => openCreate(selected)}><Icon name="plus" cls="w-3.5 h-3.5" /> New event</button>
    </div>
  </header>

  <div class="grid gap-4 lg:grid-cols-[1fr_320px]">
    <!-- Month grid -->
    <section class="card p-3">
      <div class="grid grid-cols-7 mb-1">
        {#each WEEKDAYS as wd}
          <div class="text-center text-[11px] font-medium text-zinc-500 py-1.5">{wd}</div>
        {/each}
      </div>
      <div class="grid grid-cols-7 gap-1">
        {#each grid as cell (cell.iso)}
          {@const dayEvents = byDay.get(cell.iso) || []}
          <button
            type="button"
            class="min-h-[64px] md:min-h-[104px] rounded-lg p-1 md:p-1.5 flex flex-col items-stretch gap-1 text-left transition-colors cursor-pointer {selected === cell.iso
              ? 'bg-indigo-500/15 ring-1 ring-indigo-500/50'
              : 'hover:bg-zinc-800/50 ring-1 ring-transparent'}"
            onclick={(e) => (selected = cell.iso)}
            ondblclick={() => openCreate(cell.iso)}
            title={cell.iso !== selected ? 'Click to select, double-click for new event' : ''}
          >
            <span
              class="self-start text-xs font-medium w-6 h-6 grid place-items-center rounded-full {cell.iso === todayIso()
                ? 'bg-indigo-500 text-white'
                : cell.inMonth
                  ? 'text-zinc-300'
                  : 'text-zinc-600'}"
            >
              {cell.date.getDate()}
            </span>
            {#each dayEvents.slice(0, maxChips) as ev (ev.uid + ev.start)}
              <span
                class="flex items-center gap-1 rounded border px-1 py-0.5 text-[10px] leading-tight cursor-pointer hover:brightness-125"
                role="button"
                tabindex="0"
                onclick={(e) => { e.stopPropagation(); openEvent(ev); }}
                onkeydown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); openEvent(ev); } }}
                style="background: {dotColor(ev)}26; border-color: {dotColor(ev)}55"
                title={`${ev.all_day ? 'All day · ' : ''}${ev.title}${ev.calendar_name ? ` (${ev.calendar_name})` : ''}`}
              >
                <span class="w-1 h-1 rounded-full shrink-0" style="background: {dotColor(ev)}"></span>
                <span class="flex min-w-0 flex-1 items-center gap-1 text-zinc-300">
                  <span class="min-w-0 truncate">{ev.title}</span>
                </span>
              </span>
            {/each}
            {#if dayEvents.length > maxChips}
              <span class="text-[10px] text-zinc-500 leading-none pl-1">+{dayEvents.length - maxChips} more</span>
            {/if}
          </button>
        {/each}
      </div>
      {#if calendars.length > 0}
        <div class="flex flex-wrap items-center gap-2 mt-3 px-2">
          {#each calendars as cal (cal.id)}
            <button
              type="button"
              class="flex items-center gap-1.5 text-[11px] cursor-pointer rounded-full px-2 py-0.5 ring-1 transition-colors {hidden.has(cal.id)
                ? 'text-zinc-600 ring-transparent'
                : 'text-zinc-400 ring-zinc-800 hover:bg-zinc-800/50'}"
              onclick={() => toggleCalendar(cal.id)}
              title={hidden.has(cal.id) ? 'Show events' : 'Hide events'}
            >
              <span class="w-1.5 h-1.5 rounded-full {hidden.has(cal.id) ? 'bg-zinc-700' : ''}" style="background: {hidden.has(cal.id) ? '' : cal.color}"></span>
              {cal.name}
            </button>
          {/each}
          <button
            type="button"
            class="ml-auto text-zinc-600 hover:text-zinc-400 cursor-pointer p-1 rounded"
            title="Calendar sync & CalDAV settings"
            aria-label="Calendar sync settings"
            onclick={() => (davOpen = true)}
          >
            <Icon name="gear" cls="w-3.5 h-3.5" />
          </button>
        </div>
      {/if}
    </section>

    <!-- Day agenda -->
    <section class="card p-5 h-fit">
      <div class="flex items-start justify-between gap-2">
        <div>
          <h2 class="text-sm font-semibold text-zinc-200 capitalize">{relDay(selected)}</h2>
          <p class="text-xs text-zinc-500">{new Date(`${selected}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</p>
        </div>
        <button class="btn btn-ghost px-1.5 text-xs" onclick={() => openCreate(selected)} aria-label="New event on this day" title="New event"><Icon name="plus" cls="w-4 h-4" /></button>
      </div>
      <div class="mt-4 space-y-1.5">
        {#if loading}
          <p class="text-sm text-zinc-600 py-3 text-center">Loading…</p>
        {:else if selectedEvents.length === 0}
          <p class="text-sm text-zinc-600 py-3 text-center">No events.</p>
        {/if}
        {#each selectedEvents as ev (ev.uid + ev.start)}
          <div
            class="flex gap-3 rounded-lg p-2.5 bg-zinc-950/50 ring-1 ring-zinc-800/60 cursor-pointer hover:ring-zinc-700 transition-colors"
            role="button"
            tabindex="0"
            onclick={() => openEvent(ev)}
            onkeydown={(e) => e.key === 'Enter' && openEvent(ev)}
          >
            <div class="w-11 shrink-0 text-right">
              {#if ev.all_day}
                <span class="chip ring-sky-500/30 text-sky-300 bg-sky-500/10">all day</span>
              {:else}
                <div class="text-xs font-semibold text-zinc-200">{fmtTime(ev.start)}</div>
                <div class="text-[10px] text-zinc-500">{fmtTime(ev.end)}</div>
              {/if}
            </div>
            <div class="min-w-0">
              <p class="text-sm text-zinc-200 leading-snug flex items-center gap-1.5">
                <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background: {dotColor(ev)}"></span>
                {ev.title}
              </p>
              {#if ev.calendar_name}
                <p class="mt-0.5 text-[11px] text-zinc-500">{ev.calendar_name}</p>
              {/if}
              {#if ev.location}
                <p class="mt-0.5 text-xs text-zinc-500">{ev.location}</p>
              {/if}
              {#if ev.description}
                <p class="mt-1 text-xs text-zinc-500 whitespace-pre-line line-clamp-2">{ev.description}</p>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    </section>
  </div>

  <EventDialog bind:open={dialogOpen} event={dialogEvent} calendars={calendars} defaultDate={dialogDate} onsaved={load} />
  <CalDavDialog bind:open={davOpen} onsaved={load} />
</div>
