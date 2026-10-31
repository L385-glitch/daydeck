<script>
  import Icon from '../../components/Icon.svelte';
  import { fmtTime, localDayIso, todayIso, addDays, isoDate } from '../../lib/util.js';
  import { weatherFor } from '../../lib/weather.js';

  let { events, weather = null } = $props();
  const today = todayIso();

  // Keep the "now" line moving without a full reload.
  let nowMs = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (nowMs = Date.now()), 60_000);
    return () => clearInterval(t);
  });

  const ROW = 40; // px per hour row
  const GUT = 36; // px hour-label gutter inside each column
  const MIN_COL = 122; // min column width → narrow tiles show fewer days and scroll

  // 7 consecutive day columns starting today; the visible number adapts to tile
  // width via the grid (minmax + overflow-x).
  const days = $derived.by(() => {
    const out = [];
    const base = new Date();
    for (let i = 0; i < 7; i++) {
      const date = addDays(base, i);
      const iso = isoDate(date);
      const dayStart = date.getTime();
      const dayEnd = dayStart + 864e5;
      const timed = [];
      const allDay = [];
      for (const ev of events) {
        const s = new Date(ev.start);
        if (ev.all_day) {
          if (localDayIso(s) === iso) allDay.push(ev);
          continue;
        }
        const e = new Date(Math.min(ev.end ? new Date(ev.end).getTime() : s.getTime(), dayEnd));
        if (s < dayEnd && e > dayStart) {
          timed.push({ ev, s: new Date(Math.max(s.getTime(), dayStart)), e });
        }
      }
      // On today, timed events that already finished are not upcoming — hide them.
      if (iso === today) timed.forEach((t) => (t.hidden = t.e.getTime() < nowMs));
      timed.sort((a, b) => a.s - b.s);

      // Lanes for overlapping events (offset right, keep full width otherwise).
      const laneEnds = [];
      for (const t of timed) {
        let lane = laneEnds.findIndex((end) => end <= t.s.getTime());
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(t.e.getTime());
        } else laneEnds[lane] = t.e.getTime();
        t.lane = lane;
      }

      // Auto-fit the hour range to that day's events (rounded to whole hours);
      // on today the range also covers "now" so the red line has context.
      let rangeStart = 24, rangeEnd = 0;
      for (const t of timed) {
        rangeStart = Math.min(rangeStart, Math.floor((t.s.getTime() - dayStart) / 3600e3));
        rangeEnd = Math.max(rangeEnd, Math.ceil((t.e.getTime() - dayStart) / 3600e3));
      }
      if (iso === today && timed.length) {
        const nowMin = new Date(nowMs).getHours();
        rangeStart = Math.min(rangeStart, nowMin);
      }
      if (rangeEnd <= rangeStart) rangeEnd = Math.min(rangeStart + 1, 24);

      const vis = timed.filter((t) => !t.hidden);
      out.push({
        iso,
        date,
        timed: vis,
        allDay,
        rangeStart,
        rangeEnd,
        w: weather && weather[iso] ? weatherFor(weather[iso].code) : null,
      });
    }
    return out;
  });

  const anyEvent = $derived(days.some((d) => d.timed.length || d.allDay.length));

  function headName(iso) {
    if (iso === today) return 'Today';
    return new Date(`${iso}T12:00`).toLocaleDateString(undefined, { weekday: 'short' });
  }
  function headDate(iso) {
    return new Date(`${iso}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }
</script>

<div class="space-y-2">
  {#if !anyEvent}
    <p class="py-4 text-center text-sm text-zinc-400">No events this week.</p>
  {:else}
    <div
      class="grid items-start gap-x-2 overflow-x-auto pb-1"
      style="grid-template-columns: repeat(7, minmax({MIN_COL}px, 1fr));"
    >
      {#each days as d (d.iso)}
        {@const isToday = d.iso === today}
        {@const hours = Array.from({ length: d.rangeEnd - d.rangeStart + 1 }, (_, i) => d.rangeStart + i)}
        <div class="min-w-0 {isToday ? '' : 'border-l border-zinc-800/60 pl-2'}">
          <!-- day header -->
          <div class="sticky top-0 z-10 mb-1 bg-zinc-900/95 pb-1 backdrop-blur-sm">
            <div class="flex items-start justify-between gap-1.5">
              <div class="min-w-0">
                <p class="text-[11px] font-semibold uppercase tracking-wider {isToday ? 'text-red-400' : 'text-zinc-400'}">
                  {headName(d.iso)}
                </p>
                {#if isToday}
                  <p class="text-2xl font-bold leading-tight text-zinc-100">{d.date.getDate()}</p>
                {:else}
                  <p class="text-xs text-zinc-500">{headDate(d.iso)}</p>
                {/if}
              </div>
              {#if d.w}
                <div class="flex shrink-0 items-center gap-1" title={`${d.w.label} · ${weather[d.iso].tmin}–${weather[d.iso].tmax}°C`}>
                  <span class="text-[10px] tabular-nums text-zinc-400">{weather[d.iso].tmin}–{weather[d.iso].tmax}°</span>
                  <Icon name={d.w.icon} cls="w-5 h-5 {d.w.color}" />
                </div>
              {/if}
            </div>
            {#if d.allDay.length}
              <div class="mt-1 flex flex-wrap gap-1">
                {#each d.allDay as ev (ev.uid + ev.start)}
                  <span
                    class="max-w-full truncate rounded px-1.5 py-0.5 text-[10px] font-medium ring-1"
                    style="background: {(ev.calendar_color || '#818cf8')}22; color: {ev.calendar_color || '#818cf8'}; --tw-ring-color: {(ev.calendar_color || '#818cf8')}55;"
                    title={ev.title}
                  >{ev.title}</span>
                {/each}
              </div>
            {/if}
          </div>

          <!-- hour grid + event blocks -->
          {#if d.timed.length}
            <div class="relative pt-2" style="height: {(d.rangeEnd - d.rangeStart) * ROW + 8}px">
              {#each hours as h, i}
                <div
                  class="absolute inset-x-0 top-0 border-t border-zinc-800/50"
                  style="top: {i * ROW}px;"
                ></div>
                {#if i > 0}
                  <span
                    class="absolute left-0 w-[{GUT - 6}px -translate-y-[55%] text-[10px] tabular-nums text-zinc-500"
                    style="top: {i * ROW}px;"
                  >{String(h % 24).padStart(2, '0')}:00</span>
                {:else}
                  <span
                    class="absolute left-0 top-[2px] text-[10px] tabular-nums text-zinc-500"
                  >{String(h % 24).padStart(2, '0')}:00</span>
                {/if}
              {/each}
              {#each d.timed as t (t.ev.uid + t.ev.start)}
                {@const top = ((t.s.getTime() - d.date.getTime()) / 3600e3 - d.rangeStart) * ROW}
                {@const hpx = Math.max(((t.e.getTime() - t.s.getTime()) / 3600e3) * ROW, 24)}
                {@const color = t.ev.calendar_color || '#818cf8'}
                <div
                  class="absolute overflow-hidden rounded-md bg-zinc-800/70 px-1.5 py-0.5"
                  style="top: {top}px; height: {hpx}px; left: calc({GUT}px + {t.lane * 24}%); width: calc(100% - {GUT}px - {t.lane * 24}% - 2px); border-left: 3px solid {color};"
                  title="{t.ev.title} · {fmtTime(t.ev.start)}{t.ev.location ? ' · ' + t.ev.location : ''}"
                >
                  <p class="truncate text-[11.5px] font-medium leading-snug text-zinc-100">{t.ev.title}</p>
                  {#if hpx >= 38}
                    <p class="truncate text-[10px] tabular-nums text-zinc-400">{fmtTime(t.ev.start)}</p>
                  {/if}
                  {#if hpx >= 56 && t.ev.location}
                    <p class="truncate text-[10px] text-zinc-500">{t.ev.location}</p>
                  {/if}
                </div>
              {/each}
              {#if isToday}
                {@const nowTop = ((new Date(nowMs).getHours() * 60 + new Date(nowMs).getMinutes()) / 60 - d.rangeStart) * ROW}
                {#if nowTop >= 0 && nowTop <= (d.rangeEnd - d.rangeStart) * ROW}
                  <div class="pointer-events-none absolute right-0" style="top: {nowTop}px; left: {GUT}px;">
                    <div class="h-[2px] bg-red-500/80"></div>
                    <div class="absolute -left-[5px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-red-500"></div>
                  </div>
                {/if}
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>
