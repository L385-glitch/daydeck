<script>
  // The time grid shared by the Quests Plan and Calendar tabs: a column per
  // day, blocks side by side where they overlap, a "now" line, and an optional
  // all-day row on top. It reaches down to the bottom of the screen.
  //
  //  - With a `range` ([startHour, endHour], see fitBlocks in calLayout.js) it
  //    shows only those hours, stretched to the height (like the Calendar
  //    page's week view); without one, all 24 hours, scrollable.
  //
  //  - Click a block to open it; drag it to move it (also to another day);
  //    drag its lower edge to change its end.
  //  - Click an empty slot to create something there.
  //  - Tasks dragged in from outside (HTML drag & drop, type TASK_MIME) can be
  //    dropped on a time slot or on a day's all-day cell.
  import { fillHeight } from '../../lib/fillHeight.js';
  import { isoDate } from '../../lib/util.js';
  import { TASK_MIME } from '../../lib/quests.svelte.js';

  let {
    days, // Date[] (local midnights)
    items = [], // { key, start, end (ms), color, title, sub?, done?, dim?, running?, timing? (focus timer on it: moving ring), movable?, resizable?, ref }
    allDay = null, // { [iso]: [{ key, title, color, done?, fixed?, ref }] } — shows the all-day row (fixed: can't be dragged)
    shade = null, // 'future' | 'past': grey out that side of now
    now = Date.now(),
    onSlot = null, // (day: Date, minutes) => void
    onOpen = null, // (ref) => void — a block or an all-day chip
    onChange = null, // (ref, { start, end }) => void — moved / resized
    onDropTask = null, // ({ iso, minutes | null, id }) => void
    allDayLabel = 'no time',
    range = null, // [startHour, endHour] to show only part of the day
    onAddTask = null, // ({ iso, title }) => void — shows an "Add a task" field at the top of each day
    addPlaceholder = '+ Add a task',
    dayTask = null, // snippet (chip) — draws a task chip of the all-day row
  } = $props();

  const HOUR = 44; // px per hour (full day)
  const SNAP = 5; // minutes when dragging
  const DROP_SNAP = 15; // minutes when dropping a task
  const DAY = 86400000;

  let scroller = $state(null);
  let viewH = $state(0);
  let grid = $state(null);
  let drag = $state(null); // { key, kind: 'move' | 'end', x0, y0, dMin, dDay, moved }
  let suppressClick = false;
  let dropHint = $state(null); // { iso, minutes | null }
  let addText = $state({}); // { [iso]: text being typed into that day's add field }
  let expanded = $state({}); // { [iso]: true } — days whose all-day row shows every chip

  const todayIso = $derived(isoDate(new Date(now)));
  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

  // The hours shown. Fitted: they share the height (within reason, else it scrolls).
  const startH = $derived(range ? range[0] : 0);
  const endH = $derived(range ? range[1] : 24);
  const hourPx = $derived(range && viewH ? Math.max(20, Math.min(72, (viewH - 4) / (endH - startH))) : HOUR);
  const topOf = (min) => ((min - startH * 60) / 60) * hourPx; // minutes after midnight → px from the top

  /** Blocks of one day: clipped to the shown hours, side by side where they overlap. */
  function blocks(day) {
    const start = dayStart(day);
    const end = dayStart(new Date(start + DAY + 3600000)); // DST-safe next midnight
    const from = new Date(day.getFullYear(), day.getMonth(), day.getDate(), startH).getTime();
    const to = new Date(day.getFullYear(), day.getMonth(), day.getDate(), endH).getTime();
    const segs = [];
    for (const it of items) {
      let s = it.start;
      let f = it.end;
      if (drag?.key === it.key && drag.moved) {
        if (drag.kind === 'move') {
          s += drag.dMin * 60000 + drag.dDay * DAY;
          f += drag.dMin * 60000 + drag.dDay * DAY;
        } else f = Math.max(s + SNAP * 60000, f + drag.dMin * 60000);
      }
      // The block being dragged is only clipped to the day, so it stays visible.
      const dragging = drag?.key === it.key && drag.moved;
      const a = Math.max(s, dragging ? start : from);
      const b = Math.min(f, dragging ? end : to);
      if (b <= a) continue;
      segs.push({ it, a, b, top: ((a - from) / 3600000) * hourPx, height: Math.max(16, ((b - a) / 3600000) * hourPx), lane: 0, lanes: 1, isEnd: b === f });
    }
    segs.sort((x, y) => x.a - y.a || y.b - x.b);
    let group = [];
    let groupEnd = -Infinity;
    const flush = () => {
      const n = Math.max(1, ...group.map((g) => g.lane + 1));
      for (const g of group) g.lanes = n;
      group = [];
    };
    for (const s of segs) {
      if (s.a >= groupEnd) {
        flush();
        groupEnd = -Infinity;
      }
      const used = new Set(group.filter((g) => g.b > s.a).map((g) => g.lane));
      while (used.has(s.lane)) s.lane++;
      group.push(s);
      groupEnd = Math.max(groupEnd, s.b);
    }
    flush();
    return segs;
  }

  // Full day: start scrolled to just before now (or the morning). Fitted: the top.
  let scrolledFor = null;
  $effect(() => {
    const mode = range ? 'fit' : 'full';
    if (!scroller || scrolledFor === mode) return;
    if (range) scroller.scrollTop = 0;
    else {
      const d = new Date(now);
      const hour = days.some((x) => isoDate(x) === todayIso) ? Math.max(0, d.getHours() - 2) : 7.5;
      scroller.scrollTop = Math.min(hour, 16) * HOUR;
    }
    scrolledFor = mode;
  });

  const nowMin = $derived(new Date(now).getHours() * 60 + new Date(now).getMinutes());
  const nowShown = $derived(nowMin >= startH * 60 && nowMin <= endH * 60);
  const fmtHm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  /** Minutes after midnight at the pointer (snapped), within the shown hours. */
  const minutesAt = (e, el, snap) => {
    const py = e.clientY - el.getBoundingClientRect().top;
    const min = startH * 60 + Math.floor(((py / hourPx) * 60) / snap) * snap;
    return Math.max(startH * 60, Math.min(endH * 60 - snap, min));
  };

  // ---------- blocks: click / drag / resize ----------
  function pointerDown(ev, it, kind) {
    if (ev.button !== 0 || !onChange) return;
    if (kind === 'move' && !it.movable) return;
    if (kind === 'end' && !it.resizable) return;
    ev.stopPropagation();
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    drag = { key: it.key, kind, x0: ev.clientX, y0: ev.clientY, dMin: 0, dDay: 0, moved: false };
  }
  function pointerMove(ev) {
    if (!drag) return;
    const dy = ev.clientY - drag.y0;
    const dx = ev.clientX - drag.x0;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    const colWidth = grid ? grid.getBoundingClientRect().width / days.length : 100;
    drag = {
      ...drag,
      moved: true,
      dMin: Math.round(((dy / hourPx) * 60) / SNAP) * SNAP,
      dDay: drag.kind === 'move' ? Math.round(dx / colWidth) : 0,
    };
  }
  function pointerUp(it) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) return; // a plain click: handled by onclick (after pointerup)
    suppressClick = true; // the click that follows a drag isn't an "open"
    const shift = d.dMin * 60000 + d.dDay * DAY;
    if (d.kind === 'move') onChange(it.ref, { start: it.start + shift, end: it.end + shift });
    else onChange(it.ref, { start: it.start, end: Math.max(it.start + SNAP * 60000, it.end + d.dMin * 60000) });
  }
  function clickBlock(e, it) {
    e.stopPropagation();
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    onOpen?.(it.ref);
  }

  function clickSlot(e, day) {
    if (e.target !== e.currentTarget || !onSlot) return;
    onSlot(day, Math.floor(minutesAt(e, e.currentTarget, 15) / 15) * 15);
  }

  // ---------- tasks dropped in from outside ----------
  const isTaskDrag = (e) => onDropTask && [...(e.dataTransfer?.types || [])].includes(TASK_MIME);
  function overSlot(e, iso) {
    if (!isTaskDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    dropHint = { iso, minutes: minutesAt(e, e.currentTarget, DROP_SNAP) };
  }
  function overAllDay(e, iso) {
    if (!isTaskDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    dropHint = { iso, minutes: null };
  }
  function dropOn(e, iso, timed) {
    if (!isTaskDrag(e)) return;
    e.preventDefault();
    const id = Number(e.dataTransfer.getData(TASK_MIME));
    const minutes = timed ? minutesAt(e, e.currentTarget, DROP_SNAP) : null;
    dropHint = null;
    if (id) onDropTask({ iso, minutes, id });
  }
  const leave = (e) => !e.currentTarget.contains(e.relatedTarget) && (dropHint = null);

  function chipDragStart(e, chip) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(TASK_MIME, String(chip.ref.id));
    e.dataTransfer.setData('text/plain', chip.title);
  }

  function addKey(e, iso) {
    if (e.key === 'Escape') {
      addText[iso] = '';
      e.currentTarget.blur();
    }
  }
  function submitAdd(e, iso) {
    e.preventDefault();
    const title = (addText[iso] || '').trim();
    if (!title) return;
    addText[iso] = ''; // the field stays focused, ready for the next one
    onAddTask?.({ iso, title });
  }

  const cols = $derived(`repeat(${days.length}, minmax(0, 1fr))`);
  const isShaded = (iso) => (shade === 'future' ? iso > todayIso : shade === 'past' ? iso < todayIso : false);
</script>

<div class="card flex min-h-0 flex-col overflow-hidden" use:fillHeight>
  <!-- day headers -->
  <div class="grid shrink-0 border-b border-zinc-800/70 pl-11" style="grid-template-columns: {cols}">
    {#each days as d (d.getTime())}
      {@const iso = isoDate(d)}
      <!-- A week on a phone: the weekday above its number, side by side they overlap. -->
      <div class="flex min-w-0 items-center justify-center gap-1.5 px-1 py-2 text-[11px] {days.length > 1 ? 'max-sm:flex-col max-sm:gap-0.5 max-sm:px-0 max-sm:py-1.5' : ''} {iso === todayIso ? 'text-today font-semibold' : 'text-zinc-500'}">
        <span>{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
        <span class="grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs tabular-nums {iso === todayIso ? 'bg-today text-white' : 'text-zinc-300'}">{d.getDate()}</span>
      </div>
    {/each}
  </div>

  <!-- all-day row: tasks with a day but no time -->
  {#if allDay}
    <div class="flex shrink-0 border-b border-zinc-800/70">
      <div class="w-11 shrink-0 pr-1 pt-1.5 text-right text-[9.5px] leading-tight text-zinc-600">{allDayLabel}</div>
      <div class="grid flex-1" style="grid-template-columns: {cols}">
        {#each days as d (d.getTime())}
          {@const iso = isoDate(d)}
          {@const chips = allDay[iso] || []}
          {@const limit = expanded[iso] ? chips.length : 4}
          <div
            class="flex min-h-9 min-w-0 flex-col gap-0.5 border-l border-zinc-800/50 p-1 {dropHint && dropHint.iso === iso && dropHint.minutes === null ? 'bg-indigo-500/15' : ''}"
            role="group"
            aria-label="Tasks without a time"
            ondragover={(e) => overAllDay(e, iso)}
            ondragleave={leave}
            ondrop={(e) => dropOn(e, iso, false)}
          >
            {#if onAddTask}
              <form onsubmit={(e) => submitAdd(e, iso)}>
                <input
                  class="w-full min-w-0 rounded px-1 py-1 text-[11px] leading-tight text-zinc-200 placeholder-zinc-600 outline-none ring-1 ring-transparent transition-colors hover:bg-zinc-800/50 hover:placeholder-zinc-400 focus:bg-zinc-900 focus:ring-indigo-500/60"
                  placeholder={addPlaceholder}
                  aria-label="{addPlaceholder.replace(/^\+\s*/, '')} on {d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}"
                  enterkeyhint="done"
                  autocomplete="off"
                  data-add-day={iso}
                  bind:value={() => addText[iso] ?? '', (v) => (addText[iso] = v)}
                  onkeydown={(e) => addKey(e, iso)}
                />
              </form>
            {/if}
            {#each chips.slice(0, limit) as c (c.key)}
              {#if dayTask && !c.fixed}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div
                  class="min-w-0 {!c.done && onDropTask ? 'cursor-grab active:cursor-grabbing' : ''}"
                  draggable={!c.done && !!onDropTask}
                  ondragstart={(e) => chipDragStart(e, c)}
                  ondragend={() => (dropHint = null)}
                >
                  {@render dayTask(c)}
                </div>
              {:else}
              <button
                type="button"
                draggable={!c.done && !c.fixed && !!onDropTask}
                ondragstart={(e) => chipDragStart(e, c)}
                ondragend={() => (dropHint = null)}
                onclick={() => onOpen?.(c.ref)}
                class="flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left text-[10.5px] leading-tight {c.done ? 'text-zinc-600 line-through' : 'text-zinc-200'} {!c.done && !c.fixed && onDropTask ? 'cursor-grab' : ''} {c.fixed ? 'italic opacity-80' : ''}"
                style="background: {c.color}26"
                title={c.title}
              >
                <span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {c.color}"></span>
                <span class="truncate">{c.title}</span>
              </button>
              {/if}
            {/each}
            {#if chips.length > 4}
              {#if dayTask}
                <button type="button" class="tap self-start rounded px-1 text-[10px] text-zinc-500 hover:text-zinc-300" aria-expanded={!!expanded[iso]} onclick={() => (expanded[iso] = !expanded[iso])}>
                  {expanded[iso] ? 'Show less' : `+${chips.length - 4} more`}
                </button>
              {:else}<span class="px-1 text-[10px] text-zinc-500">+{chips.length - 4} more</span>{/if}
            {/if}
          </div>
        {/each}
      </div>
    </div>
  {/if}

  <!-- hours -->
  <div bind:this={scroller} bind:clientHeight={viewH} class="relative min-h-0 flex-1 overflow-y-auto overscroll-contain" data-hours="{startH}-{endH}">
    <div class="relative flex" style="height: {(endH - startH) * hourPx}px">
      <div class="relative w-11 shrink-0" data-hour-labels>
        {#each Array.from({ length: endH - startH - 1 }, (_, i) => startH + i + 1) as h (h)}
          <span class="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums text-zinc-600" style="top: {topOf(h * 60)}px">{String(h).padStart(2, '0')}:00</span>
        {/each}
      </div>
      <div bind:this={grid} class="relative grid flex-1" style="grid-template-columns: {cols}">
        {#each Array.from({ length: endH - startH }, (_, i) => startH + i) as h (h)}
          <div class="pointer-events-none absolute inset-x-0 border-t border-zinc-800/50" style="top: {topOf(h * 60)}px"></div>
        {/each}
        {#each days as d (d.getTime())}
          {@const iso = isoDate(d)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            class="relative border-l border-zinc-800/50 {iso === todayIso ? 'bg-indigo-500/[0.04]' : ''} {isShaded(iso) ? 'bg-zinc-950/40' : onSlot ? 'cursor-cell' : ''}"
            onclick={(e) => clickSlot(e, d)}
            ondragover={(e) => overSlot(e, iso)}
            ondragleave={leave}
            ondrop={(e) => dropOn(e, iso, true)}
          >
            {#if iso === todayIso && nowShown}
              <div class="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-today" style="top: {topOf(nowMin)}px">
                <span class="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-today"></span>
              </div>
            {/if}
            {#if dropHint && dropHint.iso === iso && dropHint.minutes !== null}
              <div class="pointer-events-none absolute inset-x-0.5 z-20 rounded border border-dashed border-indigo-400 bg-indigo-500/15 px-1 text-[10px] text-indigo-200" style="top: {topOf(dropHint.minutes)}px; height: {hourPx / 2}px">
                {String(Math.floor(dropHint.minutes / 60)).padStart(2, '0')}:{String(dropHint.minutes % 60).padStart(2, '0')}
              </div>
            {/if}
            {#each blocks(d) as b (b.it.key)}
              {@const it = b.it}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div
                class="absolute z-10 select-none overflow-hidden rounded-md px-1.5 py-0.5 text-[10.5px] leading-tight ring-1 touch-none
                  {drag?.key === it.key && drag.moved ? 'opacity-80 shadow-lg' : ''}
                  {it.running ? 'animate-pulse motion-reduce:animate-none' : it.movable ? 'cursor-grab' : 'cursor-pointer'}
                  {it.dim ? 'opacity-60' : ''}
                  {it.timing ? 'dd-running-ring' : ''}"
                style:--dd-ring={it.timing ? it.color : undefined}
                style="top: {b.top}px; height: {b.height}px; left: calc({(b.lane / b.lanes) * 100}% + 2px); width: calc({100 / b.lanes}% - 4px); background: {it.color}{it.dim ? '1f' : '33'}; --tw-ring-color: {it.color}88; color: #e4e4e7"
                role="button"
                tabindex="0"
                aria-label="{it.title}, {fmtHm(b.a)} to {it.running ? 'now' : fmtHm(b.b)}"
                onpointerdown={(ev) => pointerDown(ev, it, 'move')}
                onpointermove={pointerMove}
                onpointerup={() => pointerUp(it)}
                onpointercancel={() => (drag = null)}
                onclick={(ev) => clickBlock(ev, it)}
                onkeydown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), onOpen?.(it.ref))}
              >
                <span class="block truncate font-medium {it.done ? 'line-through opacity-60' : ''}">{it.title}</span>
                {#if b.height > 26}<span class="block truncate text-zinc-400">{it.sub ?? `${fmtHm(b.a)}–${it.running ? 'now' : fmtHm(b.b)}`}</span>{/if}
                {#if b.isEnd && it.resizable}
                  <span class="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" onpointerdown={(ev) => pointerDown(ev, it, 'end')} aria-hidden="true"></span>
                {/if}
              </div>
            {/each}
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>
