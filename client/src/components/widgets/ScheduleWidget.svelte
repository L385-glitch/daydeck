<script>
  // Schedule tile: the current calendar week (KW), Monday to Sunday, as a time
  // grid. The hours shown run from the earliest to the latest event of the
  // week and stretch to the tile's height, so there's nothing to scroll.
  // Narrow tiles scroll sideways and start at today.
  import Icon from '../../components/Icon.svelte';
  import TimeGrid from '../cal/TimeGrid.svelte';
  import { eventDays, layoutDay } from '../../lib/calLayout.js';
  import { weekDays, isoWeek } from '../../lib/util.js';
  import { weatherFor } from '../../lib/weather.js';

  let { events, weather = null } = $props();

  const week = weekDays(new Date()); // the page remounts when the date changes
  const days = week.map((d) => d.iso);
  const kw = `KW ${isoWeek(week[0].date)}`;

  let width = $state(0);
  const GUT = 38;
  const MIN_COL = 104;
  const narrow = $derived(width > 0 && width < GUT + 7 * MIN_COL);

  // Earliest start and latest end of the week's timed events (whole hours),
  // at least 3 hours tall; 08–18 when the week has none.
  const range = $derived.by(() => {
    let lo = 24 * 60;
    let hi = 0;
    for (const iso of days) {
      for (const it of layoutDay(events, iso)) {
        // The morning part of an overnight event doesn't stretch the range.
        if (it.top === 0 && new Date(it.ev.start) < new Date(`${iso}T00:00`)) continue;
        lo = Math.min(lo, it.top);
        hi = Math.max(hi, it.top + it.height);
      }
    }
    if (hi <= lo) return [8, 18];
    let s = Math.floor(lo / 60);
    let e = Math.ceil(hi / 60);
    while (e - s < 3) {
      if (e < 24) e++;
      else s--;
    }
    return [Math.max(0, s), Math.min(24, e)];
  });

  const openDay = (iso) => (window.location.hash = `#/calendar?date=${iso}&view=day`);
  const openEvent = (ev) => openDay(eventDays(ev).first);
</script>

{#snippet weatherChip(iso)}
  {@const w = weather && weather[iso] ? weatherFor(weather[iso].code) : null}
  {#if w}
    <span class="flex items-center gap-1" title="{w.label}, {weather[iso].tmin}–{weather[iso].tmax} °C">
      <Icon name={w.icon} cls="w-4 h-4 {w.color}" />
      {#if !narrow}<span class="text-[11px] tabular-nums text-zinc-400">{weather[iso].tmax}°</span>{/if}
    </span>
  {/if}
{/snippet}

<div class="h-full" bind:clientWidth={width}>
  <TimeGrid
    {days}
    {events}
    {range}
    fit
    compact
    minCol={narrow ? MIN_COL : 0}
    cornerLabel={kw}
    onOpen={openEvent}
    onDay={openDay}
    dayExtra={weatherChip}
  />
</div>
