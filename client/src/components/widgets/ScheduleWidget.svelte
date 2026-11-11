<script>
  // Schedule tile. Narrow tiles get an Apple-style "Up Next" list for the next
  // seven days; wide tiles get a time grid with as many days as fit.
  import Icon from '../../components/Icon.svelte';
  import AgendaList from '../cal/AgendaList.svelte';
  import TimeGrid from '../cal/TimeGrid.svelte';
  import { eventDays } from '../../lib/calLayout.js';
  import { addDays, isoDate } from '../../lib/util.js';
  import { weatherFor } from '../../lib/weather.js';

  let { events, weather = null } = $props();

  let width = $state(0);
  const wide = $derived(width >= 560);
  const gridDays = $derived(Math.max(2, Math.min(7, Math.floor((width - 40) / 120))));

  const dayIsos = $derived(Array.from({ length: 7 }, (_, i) => isoDate(addDays(new Date(), i))));

  // Days with events, plus today even when it's empty.
  const groups = $derived(
    dayIsos
      .map((iso) => ({
        iso,
        events: events
          .filter((ev) => {
            const d = eventDays(ev);
            return d.first <= iso && d.last >= iso;
          })
          .sort((a, b) => (a.all_day === b.all_day ? String(a.start).localeCompare(String(b.start)) : a.all_day ? -1 : 1)),
      }))
      .filter((g, i) => i === 0 || g.events.length)
  );

  const openDay = (iso) => (window.location.hash = `#/calendar?date=${iso}&view=day`);
  const openEvent = (ev) => openDay(eventDays(ev).first);
</script>

{#snippet weatherChip(iso)}
  {@const w = weather && weather[iso] ? weatherFor(weather[iso].code) : null}
  {#if w}
    <span class="flex items-center gap-1" title="{w.label}, {weather[iso].tmin}–{weather[iso].tmax} °C">
      <Icon name={w.icon} cls="w-4 h-4 {w.color}" />
      <span class="text-[11px] tabular-nums text-zinc-400">{weather[iso].tmax}°</span>
    </span>
  {/if}
{/snippet}

<div class="h-full" bind:clientWidth={width}>
  {#if wide}
    <TimeGrid days={dayIsos.slice(0, gridDays)} {events} hourHeight={36} compact onOpen={openEvent} onDay={openDay} dayExtra={weatherChip} />
  {:else}
    <AgendaList {groups} hidePast onOpen={openEvent} onDay={openDay} dayExtra={weatherChip} />
  {/if}
</div>
