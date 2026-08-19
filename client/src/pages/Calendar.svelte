<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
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

  const now = new Date();
  let viewY = $state(now.getFullYear());
  let viewM = $state(now.getMonth());
  let selected = $state(todayIso());
  let events = $state([]);
  let loading = $state(false);

  const grid = $derived(monthGrid(viewY, viewM));

  const byDay = $derived.by(() => {
    const map = new Map();
    for (const ev of events) {
      const day = localDayIso(new Date(ev.start));
      if (!map.has(day)) map.set(day, []);
      map.get(day).push(ev);
    }
    for (const list of map.values()) list.sort((a, b) => (a.all_day === b.all_day ? String(a.start).localeCompare(String(b.start)) : a.all_day ? -1 : 1));
    return map;
  });

  const selectedEvents = $derived(byDay.get(selected) || []);

  async function load() {
    loading = true;
    const first = grid[0]?.date;
    const last = grid[41]?.date;
    if (!first) return;
    const from = isoDate(addDays(first, -1));
    const to = isoDate(addDays(last, 1));
    try {
      events = await api.get(`/api/events?from=${from}&to=${to}`);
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
          <button
            type="button"
            class="aspect-square min-h-12 md:min-h-16 rounded-lg p-1.5 flex flex-col items-start gap-1 text-left transition-colors cursor-pointer {selected === cell.iso
              ? 'bg-indigo-500/15 ring-1 ring-indigo-500/50'
              : 'hover:bg-zinc-800/50 ring-1 ring-transparent'}"
            onclick={() => (selected = cell.iso)}
          >
            <span
              class="text-xs font-medium w-6 h-6 grid place-items-center rounded-full {cell.iso === todayIso()
                ? 'bg-indigo-500 text-white'
                : cell.inMonth
                  ? 'text-zinc-300'
                  : 'text-zinc-600'}"
            >
              {cell.date.getDate()}
            </span>
            <span class="flex gap-0.5 flex-wrap">
              {#each (byDay.get(cell.iso) || []).slice(0, 3) as ev (ev.uid + ev.start)}
                <span class="w-1.5 h-1.5 rounded-full {ev.all_day ? 'bg-sky-400' : 'bg-indigo-400'}" title={ev.title}></span>
              {/each}
              {#if (byDay.get(cell.iso) || []).length > 3}
                <span class="text-[9px] text-zinc-500 leading-none">+{(byDay.get(cell.iso) || []).length - 3}</span>
              {/if}
            </span>
          </button>
        {/each}
      </div>
      <div class="flex items-center gap-4 mt-3 px-2 text-[11px] text-zinc-500">
        <span class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-indigo-400"></span> Timed</span>
        <span class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-sky-400"></span> All-day</span>
      </div>
    </section>

    <!-- Day agenda -->
    <section class="card p-5 h-fit">
      <h2 class="text-sm font-semibold text-zinc-200 capitalize">{relDay(selected)}</h2>
      <p class="text-xs text-zinc-500">{new Date(`${selected}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</p>
      <div class="mt-4 space-y-1.5">
        {#if loading}
          <p class="text-sm text-zinc-600 py-3 text-center">Loading…</p>
        {:else if selectedEvents.length === 0}
          <p class="text-sm text-zinc-600 py-3 text-center">No events.</p>
        {/if}
        {#each selectedEvents as ev (ev.uid + ev.start)}
          <div class="flex gap-3 rounded-lg p-2.5 bg-zinc-950/50 ring-1 ring-zinc-800/60">
            <div class="w-11 shrink-0 text-right">
              {#if ev.all_day}
                <span class="chip ring-sky-500/30 text-sky-300 bg-sky-500/10">all day</span>
              {:else}
                <div class="text-xs font-semibold text-zinc-200">{fmtTime(ev.start)}</div>
                <div class="text-[10px] text-zinc-500">{fmtTime(ev.end)}</div>
              {/if}
            </div>
            <div class="min-w-0">
              <p class="text-sm text-zinc-200 leading-snug">{ev.title}</p>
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
</div>
