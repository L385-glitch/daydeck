<script>
  import Icon from '../../components/Icon.svelte';
  import { weekDays, localDayIso, fmtTime, isoWeek, WEEKDAYS } from '../../lib/util.js';

  let { weeks, today, showNav = true, onShift, onThisWeek, onOpenDay } = $props();

  // weeks: [{ start: Date, events: [] }, ...] in display order (top to bottom).
  // With two entries the first is the current week, the second the following week.

  // Phones: 5 day columns instead of 7 so calendar entries stay readable
  const mobileQuery = window.matchMedia('(max-width: 767px)');
  let isMobile = $state(mobileQuery.matches);
  mobileQuery.addEventListener('change', (e) => (isMobile = e.matches));

  const weekData = $derived.by(() =>
    weeks.map((w) => {
      const fullWeek = weekDays(w.start);
      const isCurrentWeek = fullWeek.some((d) => d.iso === today);
      // Always the full Mon–Sun week; on phones the grid scrolls sideways
      // instead of dropping days (a week that "starts at today" was confusing).
      const daysList = fullWeek;
      const byDay = new Map();
      for (const ev of w.events) {
        const day = localDayIso(new Date(ev.start));
        if (!byDay.has(day)) byDay.set(day, []);
        byDay.get(day).push(ev);
      }
      for (const list of byDay.values()) {
        list.sort((a, b) => (a.all_day === b.all_day ? String(a.start).localeCompare(String(b.start)) : a.all_day ? -1 : 1));
      }
      return { start: w.start, isCurrentWeek, daysList, byDay };
    })
  );
</script>

<div>
  {#if !showNav && weekData.length > 1}
    <div class="flex justify-end">
      <span class="text-[10px] font-medium tabular-nums text-zinc-500">
        KW {weekData.map((wd) => isoWeek(wd.start)).join(' · ')}
      </span>
    </div>
  {/if}
  {#if showNav}
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs font-medium tabular-nums text-zinc-400">
        KW {isoWeek(weekData[0].start)}
      </span>
      <div class="flex items-center gap-1">
        {#if weekData.length && !weekData[0].isCurrentWeek}
          <button class="btn btn-ghost !py-1 text-xs" onclick={onThisWeek}>This week</button>
        {/if}
        <button class="btn btn-ghost !py-1 px-2" onclick={() => onShift(-1)} aria-label="Previous week">
          <Icon name="chevronLeft" cls="w-4 h-4" />
        </button>
        <button class="btn btn-ghost !py-1 px-2" onclick={() => onShift(1)} aria-label="Next week">
          <Icon name="chevronRight" cls="w-4 h-4" />
        </button>
      </div>
    </div>
  {/if}
  {#each weekData as wd, i (wd.start.getTime())}
    <div class="{showNav ? 'mt-2' : i === 0 ? 'mt-0' : 'mt-1.5'}">
      <div class="overflow-x-auto overscroll-x-contain">
      <div class="grid gap-1.5" style="grid-template-columns: repeat(7, minmax({isMobile ? 72 : 96}px, 1fr))">
        {#each wd.daysList as d (d.iso)}
          {@const dayEvents = wd.byDay.get(d.iso) || []}
          <button
            type="button"
            class="min-h-[88px] rounded-lg p-1 flex flex-col gap-1 text-left ring-1 ring-transparent transition-colors cursor-pointer hover:bg-zinc-800/40 hover:ring-zinc-700/50"
            title={`Open ${d.iso} in calendar`}
            onclick={() => onOpenDay(d.iso)}
          >
            <span class="flex items-center gap-1.5">
              <span class="text-[10px] uppercase tracking-wide text-zinc-400">{WEEKDAYS[(d.date.getDay() + 6) % 7]}</span>
              <span
                class="text-xs font-medium w-6 h-6 grid place-items-center rounded-full {d.iso === today
                  ? 'bg-indigo-500 text-white'
                  : d.iso > today
                    ? 'text-zinc-300'
                    : 'text-zinc-400'}"
              >
                {d.date.getDate()}
              </span>
            </span>
            {#each dayEvents.slice(0, 2) as ev (ev.uid + ev.start)}
              <span
                class="flex min-w-0 flex-col rounded border px-1.5 py-0.5"
                style="background: {ev.calendar_color || '#818cf8'}26; border-color: {ev.calendar_color || '#818cf8'}55"
                title={`${ev.all_day ? 'All day' : fmtTime(ev.start)} · ${ev.title}`}
              >
                <span class="flex items-center gap-1.5">
                  <span class="w-1 h-1 rounded-full shrink-0" style="background: {ev.calendar_color || '#818cf8'}"></span>
                  {#if !ev.all_day}
                    <span class="shrink-0 text-[10px] font-medium leading-none tabular-nums text-zinc-400">{fmtTime(ev.start)}</span>
                  {/if}
                </span>
                <span class="mt-0.5 line-clamp-2 text-[13px] font-medium leading-tight text-zinc-200">{ev.title}</span>
              </span>
            {/each}
            {#if dayEvents.length > 2}
              <span class="pl-1 text-[10px] leading-none text-zinc-400">+{dayEvents.length - 2} more</span>
            {:else if dayEvents.length === 0}
              <span class="pl-1.5 text-[10px] leading-none text-zinc-400">No events</span>
            {/if}
          </button>
        {/each}
      </div>
      </div>
    </div>
  {/each}
</div>
