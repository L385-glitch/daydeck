<script>
  import Icon from '../../components/Icon.svelte';
  import { fmtTime, fmtDate, localDayIso, todayIso, relDay } from '../../lib/util.js';
  import { weatherFor } from '../../lib/weather.js';

  let { events, weather = null } = $props();
  const today = todayIso();

  // Events arrive sorted by start; keep them in order but grouped per calendar day.
  const groups = $derived.by(() => {
    const out = [];
    for (const ev of events) {
      const day = localDayIso(new Date(ev.start));
      const last = out[out.length - 1];
      if (last && last.day === day) last.events.push(ev);
      else out.push({ day, events: [ev] });
    }
    return out;
  });

  function dayHead(day) {
    const rel = relDay(day);
    // relDay already returns the plain date for far-away days; avoid duplicating it.
    if (rel === 'Today' || rel === 'Tomorrow' || rel === 'Yesterday') return { main: rel, sub: fmtDate(day) };
    return { main: rel, sub: null };
  }
</script>

<div class="space-y-3">
  {#if events.length === 0}
    <p class="py-4 text-center text-sm text-zinc-400">Nothing in the next 24 hours.</p>
  {/if}
  {#each groups as group (group.day)}
    {@const head = dayHead(group.day)}
    {@const w = weather && weather[group.day] ? weatherFor(weather[group.day].code) : null}
    <div>
      <div class="mb-1 flex items-center justify-between gap-2 border-b border-zinc-700/70 pb-1">
        <div class="flex min-w-0 items-baseline gap-2">
          <span class="text-xs font-semibold uppercase tracking-wider {group.day === today ? 'text-indigo-300' : 'text-zinc-300'}">{head.main}</span>
          {#if head.sub}
            <span class="truncate text-[11px] text-zinc-500">{head.sub}</span>
          {/if}
        </div>
        {#if w}
          <div class="flex shrink-0 items-center gap-1.5" title={`${w.label} · ${weather[group.day].tmin}–${weather[group.day].tmax}°C`}>
            <span class="text-xs tabular-nums text-zinc-400">{weather[group.day].tmin}–{weather[group.day].tmax}°</span>
            <Icon name={w.icon} cls="w-7 h-7 {w.color}" />
          </div>
        {/if}
      </div>
      <div class="mt-0.5">
        {#each group.events as ev, i (ev.uid + ev.start)}
          <div class="flex gap-0 {i > 0 ? 'border-t border-zinc-800/70' : ''}">
            <div class="w-[3.9rem] shrink-0 py-1.5 pr-2.5 text-right">
              {#if ev.all_day}
                <span class="chip bg-indigo-500/10 text-indigo-300 ring-indigo-500/30">all day</span>
              {:else}
                <span class="text-[13px] font-semibold tabular-nums text-zinc-100">{fmtTime(ev.start)}</span>
              {/if}
            </div>
            <div class="min-w-0 flex-1 border-l border-zinc-700/50 py-1.5 pl-3">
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
    </div>
  {/each}
</div>
