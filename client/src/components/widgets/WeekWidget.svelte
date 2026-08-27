<script>
  import Icon from '../../components/Icon.svelte';
  import { weekDays, localDayIso, fmtTime, isoDate, addDays, WEEKDAYS } from '../../lib/util.js';
  import { weatherFor } from '../../lib/weather.js';

  let { weekStart, weekEvents, today, weather = null, onShift, onThisWeek, onOpenDay } = $props();

  // Phones: 5 day columns instead of 7 so calendar entries stay readable
  const mobileQuery = window.matchMedia('(max-width: 767px)');
  let isMobile = $state(mobileQuery.matches);
  mobileQuery.addEventListener('change', (e) => (isMobile = e.matches));

  const fullWeek = $derived(weekDays(weekStart));
  const isCurrentWeek = $derived(fullWeek.some((d) => d.iso === today));

  const weekDaysList = $derived.by(() => {
    if (!isMobile) return fullWeek;
    // Next 5 days: from today in the current week, else Monday–Friday of the shown week
    const start = isCurrentWeek ? new Date(`${today}T12:00:00`) : weekStart;
    return Array.from({ length: 5 }, (_, i) => {
      const date = addDays(start, i);
      return { date, iso: isoDate(date) };
    });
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
</script>

<div>
  <div class="flex items-center justify-end gap-1">
    {#if !isCurrentWeek}
      <button class="btn btn-ghost text-xs" onclick={onThisWeek}>This week</button>
    {/if}
    <button class="btn btn-ghost px-2" onclick={() => onShift(-1)} aria-label="Previous week">
      <Icon name="chevronLeft" cls="w-4 h-4" />
    </button>
    <button class="btn btn-ghost px-2" onclick={() => onShift(1)} aria-label="Next week">
      <Icon name="chevronRight" cls="w-4 h-4" />
    </button>
  </div>
  <div class="mt-3 grid gap-1.5 {isMobile ? 'grid-cols-5' : 'grid-cols-7'}">
    {#each weekDaysList as d (d.iso)}
      {@const dayEvents = weekByDay.get(d.iso) || []}
      <button
        type="button"
        class="min-h-[96px] rounded-lg p-1.5 flex flex-col gap-1 text-left ring-1 transition-colors cursor-pointer {d.iso === today
          ? 'bg-indigo-500/10 ring-indigo-500/40'
          : 'ring-transparent hover:bg-zinc-800/40 hover:ring-zinc-700/50'}"
        title={`Open ${d.iso} in calendar`}
        onclick={() => onOpenDay(d.iso)}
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
          {#if weather && weather[d.iso]}
            {@const w = weatherFor(weather[d.iso].code)}
            <Icon
              name={w.icon}
              cls="w-3.5 h-3.5 {w.color}"
              title={`${w.label} · ${weather[d.iso].tmin}–${weather[d.iso].tmax}°C`}
            />
          {/if}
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
</div>
