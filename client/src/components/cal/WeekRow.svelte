<script>
  // One week of a month-style grid: multi-day events as bars across the days,
  // timed events as "● title  09:00" lines, and as many lines as the cell's
  // height allows before "+N more". Used by the month view and the Week widget.
  import { loc, tr } from '../../i18n/index.js';
  import { layoutBars, dayItems, evColor, dayDiff, eventDays } from '../../lib/calLayout.js';
  import { fmtTime } from '../../lib/util.js';
  import { dragMove } from '../../lib/dragMove.js';

  let {
    days, // [{ iso, date, inMonth? }] × 7
    events = [],
    today,
    selected = null,
    showWeekday = false, // "Mon 16" in each cell (no separate header row)
    dots = false, // phone month view: numbers + coloured dots only
    onSelect = null, // (iso) => void
    onOpen = null, // (ev) => void
    onCreate = null, // (iso) => void — double-click
    onMove = null, // (ev, { days }) => void — an event was dropped on another day
    dropDay = null, // day highlighted as the drop target (shared across rows)
    onDragOver = null, // (iso | null) => void
  } = $props();

  // ---- drag to another day --------------------------------------------------------
  const keyOf = (ev) => ev.id ?? ev.uid + ev.start;
  // Events on a CalDAV calendar, and reminders on one (moving a reminder changes its due date).
  const canMove = (ev) => !!onMove && ((ev.calendar_kind === 'caldav' && !ev.readonly) || !!ev.reminder?.writable);
  let drag = $state(null); // { key, ev, dx, dy }
  const dayAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-day]')?.getAttribute('data-day') || null;
  const dragOpts = (ev) => ({
    enabled: canMove(ev),
    onStart: () => (drag = { key: keyOf(ev), ev, dx: 0, dy: 0 }),
    onMove: ({ dx, dy, x, y }) => {
      // The day it was grabbed on (a long bar can be grabbed in any week).
      const from = drag.from || dayAt(x - dx, y - dy) || eventDays(ev).first;
      drag = { ...drag, dx, dy, from };
      onDragOver?.(dayAt(x, y));
    },
    onEnd: ({ x, y }) => {
      const target = dayAt(x, y);
      const from = drag?.from || eventDays(ev).first;
      drag = null;
      onDragOver?.(null);
      if (target) {
        const days = dayDiff(from, target);
        if (days) onMove(ev, { days });
      }
    },
    onCancel: () => {
      drag = null;
      onDragOver?.(null);
    },
  });
  const dragStyle = (ev) =>
    drag && drag.key === keyOf(ev) ? `transform: translate(${drag.dx}px, ${drag.dy}px); z-index: 30; pointer-events: none; opacity: 0.9;` : '';

  const LINE = 19;
  const HEAD = $derived(dots ? 30 : 28);

  let height = $state(0);
  const lines = $derived(Math.max(1, Math.floor((height - HEAD - 2) / LINE)));
  const isos = $derived(days.map((d) => d.iso));
  const bars = $derived(layoutBars(events, isos));
  const perDay = $derived(isos.map((iso) => dayItems(events, iso)));

  // How many bar lanes fit, and what each day shows.
  const plan = $derived.by(() => {
    const numLanes = bars.reduce((n, b) => Math.max(n, b.lane + 1), 0);
    const covering = (i) => bars.filter((b) => b.start <= i && b.start + b.span > i);
    const demand = (cap) =>
      isos.map((_, i) => {
        const cov = covering(i);
        const occ = cov.filter((b) => b.lane < cap).reduce((n, b) => Math.max(n, b.lane + 1), 0);
        return { occ, hidden: cov.filter((b) => b.lane >= cap).length, items: perDay[i] };
      });
    let cap = Math.min(numLanes, lines);
    let d = demand(cap);
    if (d.some((x) => x.occ + x.items.length + x.hidden > lines)) {
      cap = Math.min(cap, lines - 1);
      d = demand(cap);
    }
    const daysPlan = d.map((x) => {
      const space = lines - x.occ;
      if (x.items.length + x.hidden <= space) return { occ: x.occ, show: x.items, more: 0 };
      const n = Math.max(0, space - 1);
      return { occ: x.occ, show: x.items.slice(0, n), more: x.items.length - n + x.hidden };
    });
    return { cap, days: daysPlan };
  });

  function dotColors(i) {
    const seen = [];
    const covering = bars.filter((b) => b.start <= i && b.start + b.span > i).map((b) => b.ev);
    for (const ev of [...covering, ...perDay[i]]) {
      const c = evColor(ev);
      if (!seen.includes(c)) seen.push(c);
    }
    return seen.slice(0, 3);
  }

  const isWeekend = (d) => d.date.getDay() === 0 || d.date.getDay() === 6;
  const weekday = (d) => d.date.toLocaleDateString(loc, { weekday: 'short' });
</script>

<div class="relative grid h-full grid-cols-7" bind:clientHeight={height}>
  {#each days as d, i (d.iso)}
    {@const isToday = d.iso === today}
    {@const isSel = d.iso === selected}
    {@const p = plan.days[i]}
    <div
      data-day={d.iso}
      class="@container relative min-w-0 border-zinc-800/70 {i > 0 ? 'border-l' : ''} {d.inMonth === false ? 'bg-zinc-950/35' : ''} {isSel && !dots ? 'bg-indigo-500/[0.07]' : ''} {dropDay === d.iso ? '!bg-indigo-500/20 ring-2 ring-inset ring-indigo-500/60' : ''}"
    >
      <button
        type="button"
        class="absolute inset-0 z-0 cursor-pointer rounded-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500"
        aria-label={d.date.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' })}
        onclick={() => onSelect?.(d.iso)}
        ondblclick={() => onCreate?.(d.iso)}
      ></button>
      <div class="pointer-events-none relative flex items-center gap-1 px-1.5 pt-1 {dots ? 'flex-col justify-start gap-1 px-0' : 'justify-between'}" style="height: {HEAD}px">
        {#if showWeekday && !dots}
          <span class="truncate text-[11px] {isToday ? 'font-semibold text-today' : isWeekend(d) ? 'text-zinc-500' : 'text-zinc-400'}">{weekday(d)}</span>
        {/if}
        <span
          class="grid h-6 min-w-6 place-items-center rounded-full px-1 text-[13px] tabular-nums {showWeekday || dots ? '' : 'ml-auto'} {isToday
            ? 'bg-today font-semibold text-white'
            : isSel && dots
              ? 'bg-zinc-100 font-semibold text-zinc-900'
              : d.inMonth === false
                ? 'text-zinc-600'
                : isWeekend(d)
                  ? 'text-zinc-500'
                  : 'text-zinc-200'}"
        >{d.date.getDate()}</span>
      </div>

      {#if dots}
        <div class="pointer-events-none flex justify-center gap-0.5">
          {#each dotColors(i) as c (c)}
            <span class="ev-dot h-1.5 w-1.5 rounded-full" style="--ev: {c}"></span>
          {/each}
        </div>
      {:else}
        <div class="relative px-1" style="margin-top: {p.occ * LINE}px">
          {#each p.show as ev (ev.id ?? ev.uid + ev.start)}
            <button
              type="button"
              class="relative z-[1] flex w-full min-w-0 items-center gap-1.5 rounded px-1 text-left text-[11.5px] hover:bg-zinc-800/70"
              style="height: {LINE}px; {dragStyle(ev)}"
              title="{fmtTime(ev.start)} {ev.title}"
              use:dragMove={dragOpts(ev)}
              onclick={() => onOpen?.(ev)}
            >
              <span class="ev-dot h-1.5 w-1.5 shrink-0 rounded-full" style="--ev: {evColor(ev)}"></span>
              <span class="min-w-0 flex-1 truncate text-zinc-200">{ev.title}</span>
              <span class="hidden shrink-0 tabular-nums text-[10.5px] text-zinc-500 @[7.5rem]:inline">{fmtTime(ev.start)}</span>
            </button>
          {/each}
          {#if p.more}
            <button
              type="button"
              class="relative z-[1] w-full px-1 text-left text-[11px] text-zinc-500 hover:text-zinc-300"
              style="height: {LINE}px"
              onclick={() => onSelect?.(d.iso)}
            >{tr('{more} more', { more: p.more })}</button>
          {/if}
        </div>
      {/if}
    </div>
  {/each}

  {#if !dots}
    {#each bars.filter((b) => b.lane < plan.cap) as b (b.ev.id ?? b.ev.uid + b.ev.start)}
      <button
        type="button"
        class="ev-bar absolute z-[2] truncate px-1.5 text-left text-[11px] font-medium {b.clipStart ? 'rounded-l-none' : 'rounded-l-md'} {b.clipEnd ? 'rounded-r-none' : 'rounded-r-md'}"
        style="--ev: {evColor(b.ev)}; top: {HEAD + b.lane * LINE + 1}px; height: {LINE - 2}px; line-height: {LINE - 2}px; left: calc({(b.start / 7) * 100}% + {b.clipStart ? 0 : 3}px); width: calc({(b.span / 7) * 100}% - {(b.clipStart ? 0 : 3) + (b.clipEnd ? 0 : 3)}px); {dragStyle(b.ev)}"
        title={b.ev.title}
        use:dragMove={dragOpts(b.ev)}
        onclick={() => onOpen?.(b.ev)}
      >{b.ev.title}</button>
    {/each}
  {/if}
</div>
