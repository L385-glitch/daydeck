<script>
  // Day/week time grid in the style of Apple Calendar: all-day bars on top,
  // 24 scrollable hours, overlapping events side by side, a red "now" line,
  // and empty slots that create an event at that time.
  import { loc, tr } from '../../i18n/index.js';
  import { layoutDay, layoutBars, evColor } from '../../lib/calLayout.js';
  import { fmtTime, isoDate } from '../../lib/util.js';
  import { dragMove } from '../../lib/dragMove.js';

  let {
    days, // ['YYYY-MM-DD', …]
    events = [],
    hourHeight = 48,
    minCol = 0, // px; >0 lets narrow screens scroll sideways instead of squeezing
    compact = false,
    onOpen = null,
    onCreate = null, // ({ date, time }) => void
    onDay = null, // (iso) => void — click on a day header
    dayExtra = null, // snippet(iso) rendered in the day header, e.g. weather
    range = null, // [startHour, endHour] to show only part of the day
    fit = false, // stretch the hours to the available height (no vertical scroll)
    cornerLabel = '', // text in the top-left corner, e.g. "W46"
    onMove = null, // (ev, { days, minutes }) => void — an event was dragged
  } = $props();

  // ---- drag to move -------------------------------------------------------------
  const keyOf = (ev) => ev.id ?? ev.uid + ev.start;
  // Events on a CalDAV calendar, and reminders on one (moving a reminder changes its due date).
  const canMove = (ev) => !!onMove && ((ev.calendar_kind === 'caldav' && !ev.readonly) || !!ev.reminder?.writable);
  let drag = $state(null); // { key, ev, kind, col, rects, days, minutes, offX, offY }

  function startDrag(ev, kind, col) {
    const sel = kind === 'bar' ? '[data-day]' : '[data-col]';
    const rects = [...scroller.querySelectorAll(sel)].map((el) => el.getBoundingClientRect());
    drag = { key: keyOf(ev), ev, kind, col, rects, days: 0, minutes: 0, offX: 0, offY: 0 };
  }
  const colAt = (r, x) => {
    const i = r.findIndex((b) => x >= b.left && x < b.right);
    return i >= 0 ? i : x < r[0].left ? 0 : r.length - 1;
  };
  function moveDrag({ x, dx, dy }) {
    if (!drag) return;
    const r = drag.rects;
    // Measure from the column it was grabbed in (a long bar spans several).
    if (drag.from === undefined) drag.from = colAt(r, x - dx);
    const i = colAt(r, x);
    const days = i - drag.from;
    const minutes = drag.kind === 'bar' ? 0 : Math.round(((dy / hourPx) * 60) / 15) * 15;
    drag = { ...drag, days, minutes, offX: r[i].left - r[drag.from].left, offY: len(minutes) };
  }
  function endDrag() {
    const d = drag;
    drag = null;
    if (d && (d.days || d.minutes)) onMove(d.ev, { days: d.days, minutes: d.minutes });
  }
  const dragOpts = (ev, kind, col) => ({
    enabled: canMove(ev),
    onStart: () => startDrag(ev, kind, col),
    onMove: moveDrag,
    onEnd: endDrag,
    onCancel: () => (drag = null),
  });
  const dragStyle = (ev) =>
    drag && drag.key === keyOf(ev) ? `transform: translate(${drag.offX}px, ${drag.offY}px); z-index: 30; pointer-events: none;` : '';
  const dragTime = (ev) => {
    const s = new Date(new Date(ev.start).getTime() + drag.minutes * 60000);
    s.setDate(s.getDate() + drag.days);
    return fmtTime(s.toISOString());
  };

  const GUT = $derived(compact ? 38 : 52);
  const BAR_H = 20;
  const MAX_BAR_LANES = 3;

  let nowMs = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (nowMs = Date.now()), 30_000);
    return () => clearInterval(t);
  });
  const today = $derived(isoDate(new Date(nowMs)));

  const columns = $derived(days.map((iso) => ({ iso, items: layoutDay(events, iso) })));
  const bars = $derived(layoutBars(events, days));
  const laneCount = $derived(bars.reduce((n, b) => Math.max(n, b.lane + 1), 0));
  let barsOpen = $state(false);
  const shownLanes = $derived(barsOpen || laneCount <= MAX_BAR_LANES ? laneCount : MAX_BAR_LANES - 1);
  const hiddenPerDay = $derived(
    days.map((_, i) => bars.filter((b) => b.lane >= shownLanes && b.start <= i && b.start + b.span > i).length)
  );

  const cols = $derived(`${GUT}px repeat(${days.length}, minmax(${minCol}px, 1fr))`);
  const nowMin = $derived(new Date(nowMs).getHours() * 60 + new Date(nowMs).getMinutes());
  let viewH = $state(0);
  let headH = $state(0);
  const MAX_HOUR = 72; // px
  // Fitted, but with too few hours to fill the height (a week with one event):
  // show more of the day instead of leaving the space empty.
  const span = $derived.by(() => {
    let [s, e] = range || [0, 24];
    if (!fit || !viewH) return [s, e];
    const want = Math.min(24, Math.ceil((viewH - headH - 4) / MAX_HOUR));
    // Later and earlier in turns, the night last.
    for (let later = true; e - s < want; later = !later) {
      const late = e < 22;
      const early = s > 6;
      if (late && (later || !early)) e++;
      else if (early) s--;
      else if (e < 24) e++;
      else s--;
    }
    return [s, e];
  });
  const startH = $derived(span[0]);
  const endH = $derived(span[1]);
  // Fitted: the hours share the height left under the header (within reason).
  const hourPx = $derived(fit && viewH ? Math.max(12, Math.min(MAX_HOUR, (viewH - headH - 4) / (endH - startH))) : hourHeight);
  // Tight hours: label every second one so the labels don't collide.
  const labelEvery = $derived(hourPx < 17 ? 2 : 1);
  const px = (min) => ((min - startH * 60) / 60) * hourPx; // position from the top
  const len = (min) => (min / 60) * hourPx; // height of a duration
  const nowShown = $derived(days.includes(today) && nowMin >= startH * 60 && nowMin <= endH * 60);
  // Events clipped to the visible hours.
  const visibleColumns = $derived(
    columns.map((c) => ({
      ...c,
      items: c.items
        .map((it) => {
          const top = Math.max(it.top, startH * 60);
          const bottom = Math.min(it.top + it.height, endH * 60);
          return bottom > top ? { ...it, top, height: bottom - top } : null;
        })
        .filter(Boolean),
    }))
  );

  // Scroll to something useful once per set of days: now (today shown), else
  // the first event, else 8:00.
  let scroller = $state(null);
  let scrolledFor = '';
  $effect(() => {
    const key = `${days.join()}:${minCol}:${fit}:${range ? range.join('-') : ''}`;
    if (!scroller || scrolledFor === key) return;
    if (minCol) {
      // Narrow: bring today's column into view sideways.
      const cell = scroller.querySelector(`[data-day="${today}"]`);
      if (cell) scroller.scrollLeft = Math.max(0, cell.offsetLeft - GUT);
    }
    if (fit || range) {
      scrolledFor = key;
      return;
    }
    const firstTop = Math.min(...columns.flatMap((c) => c.items.map((i) => i.top)), Infinity);
    if (!events.length && !days.includes(today)) return; // wait for data
    const target = days.includes(today) ? nowMin - 90 : firstTop < Infinity ? firstTop - 30 : 8 * 60;
    scroller.scrollTop = Math.max(0, px(target));
    scrolledFor = key;
  });

  function createAt(e, iso) {
    if (!onCreate) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const min = Math.max(0, Math.min(23 * 60 + 30, startH * 60 + Math.floor(((e.clientY - rect.top) / hourPx) * 2) * 30));
    onCreate({ date: iso, time: `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}` });
  }

  function weekday(iso) {
    return new Date(`${iso}T12:00`).toLocaleDateString(loc, { weekday: compact ? 'short' : days.length === 1 ? 'long' : 'short' });
  }
  const isWeekend = (iso) => [0, 6].includes(new Date(`${iso}T12:00`).getDay());
  const timeRange = (ev) => `${fmtTime(ev.start)} – ${fmtTime(ev.end)}`;
</script>

<div bind:this={scroller} bind:clientHeight={viewH} class="relative isolate h-full min-h-0 overflow-auto overscroll-contain">
  <div class="min-w-fit">
    <!-- day headers + all-day bars stay put while the hours scroll -->
    <div class="sticky top-0 z-20" bind:clientHeight={headH} style="background: color-mix(in srgb, var(--dd-zinc-900) 70%, var(--dd-zinc-950));">
      <div class="grid" style="grid-template-columns: {cols}">
        <div class="sticky left-0 z-10 flex items-center justify-end whitespace-nowrap pb-1.5 pr-1 text-[10px] tabular-nums text-zinc-500" style="background: color-mix(in srgb, var(--dd-zinc-900) 70%, var(--dd-zinc-950));">{cornerLabel}</div>
        {#each days as iso (iso)}
          {@const isToday = iso === today}
          <button
            type="button"
            data-day={iso}
            class="flex min-w-0 items-center gap-1.5 px-1.5 pb-1.5 text-left {onDay ? 'cursor-pointer' : 'cursor-default'} {days.length === 1 || dayExtra ? '' : 'justify-center'}"
            onclick={() => onDay?.(iso)}
            tabindex={onDay ? 0 : -1}
          >
            <span class="truncate {compact ? 'text-[11px]' : 'text-xs'} {isToday ? 'text-today font-semibold' : isWeekend(iso) ? 'text-zinc-500' : 'text-zinc-400'}">{weekday(iso)}</span>
            <span
              class="grid shrink-0 place-items-center rounded-full tabular-nums font-semibold {compact ? 'h-6 min-w-6 px-1 text-xs' : 'h-7 min-w-7 px-1.5 text-sm'} {isToday ? 'bg-today text-white' : isWeekend(iso) ? 'text-zinc-500' : 'text-zinc-200'}"
            >{Number(iso.slice(8))}</span>
            {#if dayExtra}<span class="ml-1 shrink-0">{@render dayExtra(iso)}</span>{/if}
          </button>
        {/each}
      </div>

      {#if laneCount > 0}
        <div class="grid border-b border-zinc-800 pb-1" style="grid-template-columns: {cols}; grid-auto-rows: {BAR_H}px; row-gap: 2px;">
          <div class="sticky left-0 z-10 self-stretch pr-2 text-right text-[10px] leading-[20px] text-zinc-500" style="grid-column: 1; grid-row: 1 / span {Math.max(1, shownLanes + (laneCount > shownLanes || barsOpen ? 1 : 0))}; background: color-mix(in srgb, var(--dd-zinc-900) 70%, var(--dd-zinc-950));">{compact ? '' : tr('all-day')}</div>
          {#each bars.filter((b) => b.lane < shownLanes) as b (b.ev.id ?? b.ev.uid + b.ev.start)}
            <button
              type="button"
              class="ev-bar mx-px min-w-0 truncate px-1.5 text-left text-[11px] font-medium leading-[20px] {b.clipStart ? 'rounded-l-none' : 'rounded-l-md'} {b.clipEnd ? 'rounded-r-none' : 'rounded-r-md'}"
              style="--ev: {evColor(b.ev)}; grid-column: {b.start + 2} / span {b.span}; grid-row: {b.lane + 1}; {dragStyle(b.ev)}"
              title={b.ev.title}
              use:dragMove={dragOpts(b.ev, 'bar', b.start)}
              onclick={() => onOpen?.(b.ev)}
            >{b.ev.title}</button>
          {/each}
          {#if laneCount > shownLanes || barsOpen}
            {#each days as iso, i (iso)}
              {#if hiddenPerDay[i] || (barsOpen && i === 0)}
                <button
                  type="button"
                  class="px-1.5 text-left text-[11px] text-zinc-400 hover:text-zinc-200"
                  style="grid-column: {i + 2}; grid-row: {shownLanes + 1};"
                  onclick={() => (barsOpen = !barsOpen)}
                >{barsOpen ? tr('Show less') : tr('{hiddenPerDay} more', { hiddenPerDay: hiddenPerDay[i] })}</button>
              {/if}
            {/each}
          {/if}
        </div>
      {:else}
        <div class="border-b border-zinc-800"></div>
      {/if}
    </div>

    <!-- hours -->
    <div class="relative grid" style="grid-template-columns: {cols}; height: {px(endH * 60)}px;">
      <div class="sticky left-0 z-10" style="background: color-mix(in srgb, var(--dd-zinc-900) 70%, var(--dd-zinc-950));">
        {#each Array.from({ length: endH - startH }, (_, i) => startH + i).filter((h) => h > startH && (h - startH) % labelEvery === 0) as h (h)}
          <span
            class="absolute right-2 -translate-y-1/2 tabular-nums text-zinc-500 {compact ? 'text-[10px]' : 'text-[11px]'}"
            style="top: {px(h * 60)}px"
            class:invisible={nowShown && Math.abs(h * 60 - nowMin) < 14}
          >{String(h).padStart(2, '0')}:00</span>
        {/each}
        {#if nowShown}
          <span
            class="absolute right-1 z-10 -translate-y-1/2 rounded bg-today px-1 tabular-nums font-semibold text-white {compact ? 'text-[10px]' : 'text-[11px]'}"
            style="top: {px(nowMin)}px"
          >{fmtTime(new Date(nowMs).toISOString())}</span>
        {/if}
      </div>

      {#each visibleColumns as col, ci (col.iso)}
        <!-- Clicking an empty slot creates an event there (the New event button covers keyboards). -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div
          role="button"
          tabindex="-1"
          data-col={col.iso}
          aria-label={tr('New event on {iso}', { iso: col.iso })}
          class="relative border-l border-zinc-800/70 {onCreate ? 'cursor-cell' : ''} {isWeekend(col.iso) && days.length > 1 ? 'bg-zinc-800/15' : ''}"
          style="background-image: linear-gradient(to bottom, color-mix(in srgb, var(--dd-zinc-700) 45%, transparent) 1px, transparent 1px); background-size: 100% {hourPx}px;"
          onclick={(e) => createAt(e, col.iso)}
        >
          {#each col.items as it (it.ev.id ?? it.ev.uid + it.ev.start)}
            {@const h = Math.max(len(it.height), 19)}
            {@const past = new Date(it.ev.end).getTime() < nowMs}
            {@const dragging = drag && drag.key === keyOf(it.ev)}
            <button
              type="button"
              class="ev-block absolute overflow-hidden rounded-md px-1.5 text-left {h < 30 ? 'py-0' : 'py-1'} {past && !dragging ? 'opacity-60' : ''} {dragging ? 'shadow-lg shadow-black/40 ring-1 ring-white/20' : ''}"
              style="--ev: {evColor(it.ev)}; top: {px(it.top) + 1}px; height: {h - 2}px; left: calc({(it.col / it.cols) * 100}% + 1px); width: calc({100 / it.cols}% - 3px); {dragStyle(it.ev)}"
              use:dragMove={dragOpts(it.ev, 'timed', ci)}
              title="{it.ev.title} · {timeRange(it.ev)}{it.ev.location ? `\n${it.ev.location}` : ''}"
              onclick={(e) => {
                e.stopPropagation();
                onOpen?.(it.ev);
              }}
            >
              {#if h < 30}
                <span class="block truncate text-[11px] font-semibold leading-[18px]">{it.ev.title}<span class="ml-1 font-normal tabular-nums opacity-75">{dragging ? dragTime(it.ev) : fmtTime(it.ev.start)}</span></span>
              {:else}
                {@const narrow = it.cols > 1 && (compact || it.cols > 2)}
                <span class="block text-[11.5px] font-semibold leading-tight {h < 48 || narrow ? 'truncate' : 'line-clamp-2'}">{it.ev.title}</span>
                {#if !narrow || h >= 48}
                  <span class="block truncate text-[10.5px] tabular-nums opacity-80">{dragging ? dragTime(it.ev) : fmtTime(it.ev.start)}</span>
                {/if}
                {#if h >= 64 && it.ev.location}
                  <span class="block truncate text-[10.5px] opacity-70">{it.ev.location}</span>
                {/if}
              {/if}
            </button>
          {/each}

          {#if col.iso === today && nowShown}
            <div class="pointer-events-none absolute inset-x-0 z-10" style="top: {px(nowMin)}px">
              <div class="h-[2px] -translate-y-1/2 bg-today"></div>
              <div class="absolute -left-[5px] top-0 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-today"></div>
            </div>
          {/if}
        </div>
      {/each}
    </div>
  </div>
</div>
