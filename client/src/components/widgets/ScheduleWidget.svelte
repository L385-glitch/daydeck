<script>
  // Schedule tile: a calendar week (KW), Monday to Sunday, as a time grid —
  // the current one, or another one picked with the arrows. The hours shown run
  // from the earliest to the latest event of the week and stretch to the tile's
  // height, so there's nothing to scroll. Narrow tiles scroll sideways and
  // start at today.
  import Icon from '../../components/Icon.svelte';
  import TimeGrid from '../cal/TimeGrid.svelte';
  import EmptyState from '../EmptyState.svelte';
  import { eventDays, fitRange } from '../../lib/calLayout.js';
  import { weekDays, isoWeek, addDays, isoDate } from '../../lib/util.js';
  import { api } from '../../lib/api.js';
  import { weatherFor } from '../../lib/weather.js';

  // noCalendars: nothing to show yet because no calendar is set up (not just a free week).
  let { events, weather = null, noCalendars = false } = $props();

  // 0 = this week (its events come from the Today page); other weeks load here.
  let offset = $state(0);
  let otherEvents = $state(null);
  const week = $derived(weekDays(addDays(new Date(), offset * 7))); // the page remounts when the date changes
  const days = $derived(week.map((d) => d.iso));
  const kw = $derived(`KW ${isoWeek(week[0].date)}`);
  const shownEvents = $derived(offset === 0 ? events : otherEvents || []);

  $effect(() => {
    if (offset === 0) return;
    const monday = week[0].date;
    const want = offset;
    otherEvents = null;
    api
      .get(`/api/events?from=${isoDate(addDays(monday, -1))}&to=${isoDate(addDays(monday, 7))}`)
      .then((r) => offset === want && (otherEvents = r))
      .catch(() => offset === want && (otherEvents = []));
  });
  const rangeLabel = $derived(
    `${week[0].date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${week[6].date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
  );

  let width = $state(0);
  const GUT = 38;
  const MIN_COL = 104;
  const narrow = $derived(width > 0 && width < GUT + 7 * MIN_COL);

  const range = $derived(fitRange(shownEvents, days));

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

{#if noCalendars && !events.length && offset === 0}
  <EmptyState
    compact
    icon="calendar"
    title="Your week shows up here"
    text="Add a calendar — a feed from Google, iCloud or your university, or a CalDAV account."
    action={{ label: 'Add a calendar', href: '#/calendar?accounts=1' }}
  />
{:else}
<div class="flex h-full flex-col" bind:clientWidth={width}>
  <div class="mb-1 flex shrink-0 items-center justify-between gap-2 text-[11px] text-zinc-500">
    <span class="truncate">{rangeLabel}</span>
    <div class="flex shrink-0 items-center">
      {#if offset !== 0}
        <button type="button" class="tap rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200" onclick={() => (offset = 0)}>This week</button>
      {/if}
      <button type="button" class="tap grid h-6 w-6 place-items-center rounded hover:bg-zinc-800 hover:text-zinc-200" aria-label="Previous week" onclick={() => offset--}><Icon name="chevronLeft" cls="w-3.5 h-3.5" /></button>
      <button type="button" class="tap grid h-6 w-6 place-items-center rounded hover:bg-zinc-800 hover:text-zinc-200" aria-label="Next week" onclick={() => offset++}><Icon name="chevronRight" cls="w-3.5 h-3.5" /></button>
    </div>
  </div>
  <div class="min-h-0 flex-1">
  {#key offset}
  <TimeGrid
    {days}
    events={shownEvents}
    {range}
    fit
    compact
    minCol={narrow ? MIN_COL : 0}
    cornerLabel={kw}
    onOpen={openEvent}
    onDay={openDay}
    dayExtra={weatherChip}
  />
  {/key}
  </div>
</div>
{/if}
