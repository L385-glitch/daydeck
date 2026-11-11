<script>
  // Week tile: one (or two) Mon–Sun rows in the month-view style — events that
  // span days as bars, others as "● title  09:00" lines, as many as fit.
  import Icon from '../../components/Icon.svelte';
  import WeekRow from '../cal/WeekRow.svelte';
  import { weekDays, isoWeek } from '../../lib/util.js';

  let { weeks, today, showNav = true, onShift, onThisWeek, onOpenDay } = $props();

  // weeks: [{ start: Date, events: [] }, ...] in display order (top to bottom).
  const mobileQuery = window.matchMedia('(max-width: 767px)');
  let isMobile = $state(mobileQuery.matches);
  mobileQuery.addEventListener('change', (e) => (isMobile = e.matches));

  const weekData = $derived(
    weeks.map((w) => {
      const days = weekDays(w.start).map((d) => ({ ...d, inMonth: true }));
      return { start: w.start, days, isCurrent: days.some((d) => d.iso === today) };
    })
  );

  const openEvent = (ev) => onOpenDay(String(ev.all_day ? ev.start.slice(0, 10) : new Date(ev.start).toLocaleDateString('sv-SE')));
</script>

<div class="flex h-full flex-col">
  {#if showNav}
    <div class="mb-1.5 flex items-center justify-between gap-2">
      <span class="text-xs tabular-nums text-zinc-500">KW {isoWeek(weekData[0].start)}</span>
      <div class="flex items-center gap-0.5">
        {#if weekData.length && !weekData[0].isCurrent}
          <button class="btn btn-ghost !py-1 text-xs" onclick={onThisWeek}>This week</button>
        {/if}
        <button class="btn btn-ghost !p-1" onclick={() => onShift(-1)} aria-label="Previous week"><Icon name="chevronLeft" cls="w-4 h-4" /></button>
        <button class="btn btn-ghost !p-1" onclick={() => onShift(1)} aria-label="Next week"><Icon name="chevronRight" cls="w-4 h-4" /></button>
      </div>
    </div>
  {:else if weekData.length > 1}
    <span class="mb-1 self-end text-[11px] tabular-nums text-zinc-500">KW {weekData.map((wd) => isoWeek(wd.start)).join(' and ')}</span>
  {/if}

  <div class="-mx-1 flex-1 overflow-x-auto overscroll-x-contain">
    <div class="flex h-full flex-col {isMobile ? 'min-w-[560px]' : ''}">
      {#each weekData as wd, i (wd.start.getTime())}
        <div class="min-h-[96px] flex-1 {i > 0 ? 'mt-2 border-t border-zinc-800/70 pt-2' : ''}">
          <WeekRow days={wd.days} events={weeks[i].events} {today} showWeekday onSelect={onOpenDay} onOpen={openEvent} />
        </div>
      {/each}
    </div>
  </div>
</div>
