<script>
  import Icon from '../../components/Icon.svelte';
  import { fmtTime, localDayIso, todayIso, relDay } from '../../lib/util.js';
  import { weatherFor } from '../../lib/weather.js';

  let { events, weather = null } = $props();
  const today = todayIso();
  function dayHint(ev) {
    const day = localDayIso(new Date(ev.start));
    return day === today ? '' : relDay(day);
  }
</script>

<div class="space-y-1">
  {#if events.length === 0}
    <p class="py-4 text-center text-sm text-zinc-400">Nothing in the next 24 hours.</p>
  {/if}
  {#each events as ev (ev.uid + ev.start)}
    {@const evDay = localDayIso(new Date(ev.start))}
    <div class="-mx-2 flex gap-3 rounded-lg px-2 py-2 hover:bg-zinc-800/40">
      <div class="w-16 shrink-0 text-right">
        {#if weather && weather[evDay]}
          {@const w = weatherFor(weather[evDay].code)}
          <Icon
            name={w.icon}
            cls="mb-0.5 w-3.5 h-3.5 {w.color}"
            title={`${w.label} · ${weather[evDay].tmin}–${weather[evDay].tmax}°C`}
          />
        {/if}
        {#if dayHint(ev)}
          <p class="mb-0.5 text-[10px] leading-tight text-zinc-400">{dayHint(ev)}</p>
        {/if}
        {#if ev.all_day}
          <span class="chip bg-indigo-500/10 text-indigo-300 ring-indigo-500/30">all day</span>
        {:else}
          <span class="text-xs tabular-nums text-zinc-400">{fmtTime(ev.start)}</span>
        {/if}
      </div>
      <div class="min-w-0">
        <p class="line-clamp-2 text-[15px] font-medium leading-snug text-zinc-100" title={ev.title}>
          <span class="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle" style="background: {ev.calendar_color || '#818cf8'}"></span
          >{ev.title}
        </p>
        {#if ev.location}
          <p class="mt-0.5 line-clamp-1 text-[11px] text-zinc-400" title={ev.location}>{ev.location}</p>
        {/if}
      </div>
    </div>
  {/each}
</div>
