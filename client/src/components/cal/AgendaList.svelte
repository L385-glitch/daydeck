<script>
  // Event list grouped by day, Apple "Up Next" style: a colour bar, the title,
  // the time on its own line, and how soon the next event starts.
  import { loc, tr } from '../../i18n/index.js';
  import { evColor, untilLabel, eventDays } from '../../lib/calLayout.js';
  import { fmtTime, isoDate, relDay } from '../../lib/util.js';

  let {
    groups, // [{ iso, events }]
    onOpen = null,
    onDay = null, // (iso) => void — click on a group heading
    dayExtra = null, // snippet(iso), e.g. weather next to the heading
    showHeadings = true,
    emptyText = tr('No events'),
    hidePast = false, // today: drop events that are over
  } = $props();

  let nowMs = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (nowMs = Date.now()), 30_000);
    return () => clearInterval(t);
  });
  const today = $derived(isoDate(new Date(nowMs)));

  const shown = $derived(
    groups.map((g) => ({
      ...g,
      events: g.events.filter((ev) => !(hidePast && g.iso === today && !ev.all_day && new Date(ev.end).getTime() <= nowMs)),
    }))
  );
  // Only the first upcoming timed event gets an "in 20 min" label.
  const nextId = $derived.by(() => {
    for (const g of shown) {
      if (g.iso !== today) continue;
      for (const ev of g.events) if (!ev.all_day && untilLabel(ev, nowMs)) return ev.id ?? ev.uid + ev.start;
    }
    return null;
  });

  function when(ev, iso) {
    if (ev.all_day) {
      const d = eventDays(ev);
      return d.first === d.last ? tr('All day') : tr('All day, until {date}', { date: new Date(`${d.last}T12:00`).toLocaleDateString(loc, { day: 'numeric', month: 'short' }) });
    }
    const startsToday = isoDate(new Date(ev.start)) === iso;
    const endsToday = isoDate(new Date(new Date(ev.end).getTime() - 1)) === iso;
    if (!startsToday && !endsToday) return tr('All day');
    if (!startsToday) return tr('Until {time}', { time: fmtTime(ev.end) });
    return `${fmtTime(ev.start)} – ${fmtTime(ev.end)}`;
  }

  const noon = (iso) => new Date(`${iso}T12:00`);
  function heading(iso) {
    const r = relDay(iso);
    return [tr('Today'), tr('Tomorrow'), tr('Yesterday')].includes(r) ? r : noon(iso).toLocaleDateString(loc, { weekday: 'long' });
  }
  const subheading = (iso) => noon(iso).toLocaleDateString(loc, { day: 'numeric', month: 'long' });
</script>

<div class="space-y-3">
  {#each shown as g (g.iso)}
    <section>
      {#if showHeadings}
        <button
          type="button"
          class="mb-1 flex w-full items-baseline gap-2 px-1 text-left {onDay ? 'cursor-pointer' : 'cursor-default'}"
          onclick={() => onDay?.(g.iso)}
          tabindex={onDay ? 0 : -1}
        >
          <span class="text-[13px] font-semibold capitalize {g.iso === today ? 'text-today' : 'text-zinc-200'}">{heading(g.iso)}</span>
          <span class="truncate text-xs text-zinc-500">{subheading(g.iso)}</span>
          {#if dayExtra}<span class="ml-auto shrink-0 self-center">{@render dayExtra(g.iso)}</span>{/if}
        </button>
      {/if}
      {#if g.events.length === 0}
        <p class="px-1 py-1 text-[13px] text-zinc-500">{g.iso === today && hidePast ? tr('Nothing else today') : emptyText}</p>
      {/if}
      {#each g.events as ev (ev.id ?? ev.uid + ev.start)}
        {@const key = ev.id ?? ev.uid + ev.start}
        {@const past = !ev.all_day && new Date(ev.end).getTime() <= nowMs}
        {@const label = key === nextId ? untilLabel(ev, nowMs) : null}
        <button
          type="button"
          class="group flex w-full items-stretch gap-2.5 rounded-lg px-1 py-1.5 text-left hover:bg-zinc-800/50 {past ? 'opacity-50' : ''}"
          onclick={() => onOpen?.(ev)}
        >
          <span class="ev-dot w-[3px] shrink-0 rounded-full" style="--ev: {evColor(ev)}"></span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[13.5px] font-medium leading-snug text-zinc-100">{ev.title}</span>
            <span class="block truncate text-xs tabular-nums leading-snug text-zinc-400">{when(ev, g.iso)}</span>
            {#if ev.location}
              <span class="block truncate text-xs leading-snug text-zinc-500">{ev.location}</span>
            {/if}
          </span>
          {#if label}
            <span class="shrink-0 self-start pt-0.5 text-xs font-medium {label === 'now' ? 'text-today' : 'text-zinc-300'}">{label}</span>
          {/if}
        </button>
      {/each}
    </section>
  {/each}
</div>
