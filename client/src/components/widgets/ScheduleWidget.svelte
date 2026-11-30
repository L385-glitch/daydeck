<script>
  // Schedule tile: the current calendar week (KW), Monday to Sunday, as a time
  // grid. The hours shown run from the earliest to the latest event of the
  // week and stretch to the tile's height, so there's nothing to scroll.
  // Narrow tiles scroll sideways and start at today.
  import Icon from '../../components/Icon.svelte';
  import TimeGrid from '../cal/TimeGrid.svelte';
  import EmptyState from '../EmptyState.svelte';
  import { eventDays, fitRange } from '../../lib/calLayout.js';
  import { weekDays, isoWeek } from '../../lib/util.js';
  import { weatherFor } from '../../lib/weather.js';

  // noCalendars: nothing to show yet because no calendar is set up (not just a free week).
  let { events, weather = null, noCalendars = false } = $props();

  const week = weekDays(new Date()); // the page remounts when the date changes
  const days = week.map((d) => d.iso);
  const kw = `KW ${isoWeek(week[0].date)}`;

  let width = $state(0);
  const GUT = 38;
  const MIN_COL = 104;
  const narrow = $derived(width > 0 && width < GUT + 7 * MIN_COL);

  const range = $derived(fitRange(events, days));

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

{#if noCalendars && !events.length}
  <EmptyState
    compact
    icon="calendar"
    title="Your week shows up here"
    text="Add a calendar — a feed from Google, iCloud or your university, or a CalDAV account."
    action={{ label: 'Add a calendar', href: '#/calendar?accounts=1' }}
  />
{:else}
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
{/if}
