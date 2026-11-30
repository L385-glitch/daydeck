<script>
  // Calendar tab: the time log. Every timer run (and time logged by hand) is a
  // block in its quest's colour. It records time spent — it's not a planner.
  // Click a block to fix it, drag it to move it, drag its lower edge to change
  // its end, click an empty slot to log time you forgot to track.
  import Icon from '../Icon.svelte';
  import EntryDialog from './EntryDialog.svelte';
  import { api } from '../../lib/api.js';
  import { addDays, isoDate, isoWeek, todayIso, fmtDuration } from '../../lib/util.js';
  import { quests, loadQuests, timer, watchTimer, entrySeconds, fmtHours } from '../../lib/quests.svelte.js';

  const HOUR = 44; // px per hour
  const SNAP = 5; // minutes
  const today = todayIso();
  const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7));

  let monday = $state(startOfWeek(new Date()));
  let entries = $state([]);
  let tasks = $state([]);
  let dialogOpen = $state(false);
  let dialogEntry = $state(null);
  let scroller = $state(null);
  let grid = $state(null);
  let drag = $state(null); // { id, kind: 'move' | 'end', x0, y0, dMin, dDay, moved }

  $effect(() => watchTimer());

  const days = $derived(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  const range = $derived({ from: monday.toISOString(), to: addDays(monday, 7).toISOString() });

  async function load() {
    try {
      const [e, t] = await Promise.all([
        api.get(`/api/quests/entries?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`),
        api.get('/api/tasks'),
        loadQuests(),
      ]);
      entries = e;
      tasks = t;
    } catch {
      /* offline */
    }
  }
  $effect(() => {
    range;
    load();
  });
  // A timer started or stopped elsewhere shows up here.
  let lastRunning;
  $effect(() => {
    const id = timer.running?.id ?? null;
    if (lastRunning !== undefined && id !== lastRunning) load();
    lastRunning = id;
  });

  // Start scrolled to the morning (or to the earliest block of the week).
  let scrolled = false;
  $effect(() => {
    if (!scroller || scrolled || !entries) return;
    const firsts = entries.map((e) => new Date(e.started_at)).filter((d) => d >= monday);
    const hour = firsts.length ? Math.min(...firsts.map((d) => d.getHours())) : 8;
    scroller.scrollTop = Math.max(0, Math.min(hour, 8) - 0.5) * HOUR;
    scrolled = true;
  });

  const colorOf = (e) => e.quest_color || '#71717a';

  /** Blocks of one day: each entry clipped to the day, side by side where they overlap. */
  function blocks(day) {
    void timer.now;
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    const end = addDays(day, 1).getTime();
    const segs = [];
    for (const e of entries) {
      let s = Date.parse(e.started_at);
      let f = e.ended_at ? Date.parse(e.ended_at) : timer.now;
      if (drag?.id === e.id && drag.moved) {
        if (drag.kind === 'move') {
          s += drag.dMin * 60000 + drag.dDay * 86400000;
          f += drag.dMin * 60000 + drag.dDay * 86400000;
        } else f = Math.max(s + SNAP * 60000, f + drag.dMin * 60000);
      }
      const a = Math.max(s, start);
      const b = Math.min(f, end);
      if (b <= a) continue;
      segs.push({ e, a, b, top: ((a - start) / 3600000) * HOUR, height: Math.max(14, ((b - a) / 3600000) * HOUR), lane: 0, lanes: 1, isEnd: b === f });
    }
    // Lanes for overlapping blocks.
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

  const totals = $derived.by(() => {
    void timer.now;
    const from = Date.parse(range.from);
    const to = Date.parse(range.to);
    const byQuest = new Map();
    let all = 0;
    for (const e of entries) {
      const s = entrySeconds(e, from, to, timer.now);
      all += s;
      const k = e.quest_id || 0;
      byQuest.set(k, (byQuest.get(k) || 0) + s);
    }
    return { all, byQuest };
  });
  const questTotals = $derived(
    [...totals.byQuest.entries()]
      .filter(([id, s]) => id && s > 0)
      .map(([id, s]) => ({ q: quests.list.find((q) => q.id === id), s }))
      .filter((x) => x.q)
      .sort((a, b) => b.s - a.s)
  );
  const targetSum = $derived(quests.list.filter((q) => q.status === 'active' && q.weekly_hours).reduce((n, q) => n + q.weekly_hours * 3600, 0));

  const weekLabel = $derived.by(() => {
    const end = addDays(monday, 6);
    return `Week ${isoWeek(monday)} · ${monday.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  });

  // ---------- creating / editing ----------
  function openNewAt(e, day) {
    if (drag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = Math.floor((((e.clientY - rect.top) / HOUR) * 60) / 15) * 15;
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);
    if (start.getTime() > Date.now()) return; // the log is for time already spent
    const end = new Date(Math.min(start.getTime() + 30 * 60000, Date.now()));
    dialogEntry = { started_at: start.toISOString(), ended_at: end.toISOString() };
    dialogOpen = true;
  }
  function openNewNow() {
    const end = new Date();
    dialogEntry = { started_at: new Date(end.getTime() - 30 * 60000).toISOString(), ended_at: end.toISOString() };
    dialogOpen = true;
  }
  function openEntry(e) {
    dialogEntry = e;
    dialogOpen = true;
  }

  // ---------- drag to move / resize ----------
  function pointerDown(ev, e, kind) {
    if (ev.button !== 0) return;
    if (!e.ended_at && kind === 'end') return; // a running timer has no end yet
    ev.stopPropagation();
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    drag = { id: e.id, kind: e.ended_at ? kind : 'start-only', x0: ev.clientX, y0: ev.clientY, dMin: 0, dDay: 0, moved: false };
  }
  function pointerMove(ev) {
    if (!drag) return;
    const dy = ev.clientY - drag.y0;
    const dx = ev.clientX - drag.x0;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (drag.kind === 'start-only') return; // running: open it instead to move its start
    const colWidth = grid ? grid.getBoundingClientRect().width / 7 : 100;
    drag = { ...drag, moved: true, dMin: Math.round(((dy / HOUR) * 60) / SNAP) * SNAP, dDay: drag.kind === 'move' ? Math.round(dx / colWidth) : 0 };
  }
  async function pointerUp(ev, e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) {
      openEntry(e);
      return;
    }
    const shift = d.dMin * 60000 + d.dDay * 86400000;
    const s = Date.parse(e.started_at);
    const f = Date.parse(e.ended_at);
    const body =
      d.kind === 'move'
        ? { started_at: new Date(s + shift).toISOString(), ended_at: new Date(f + shift).toISOString() }
        : { ended_at: new Date(Math.max(s + SNAP * 60000, f + d.dMin * 60000)).toISOString() };
    try {
      await api.patch(`/api/quests/entries/${e.id}`, body);
    } catch (err) {
      alertMsg = err.message;
      setTimeout(() => (alertMsg = ''), 4000);
    }
    load();
  }
  let alertMsg = $state('');

  const nowTop = $derived.by(() => {
    const d = new Date(timer.now);
    return (d.getHours() + d.getMinutes() / 60) * HOUR;
  });
  const fmtHm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
</script>

<div class="flex flex-wrap items-center justify-between gap-2">
  <div class="flex items-center gap-1">
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Previous week" onclick={() => (monday = addDays(monday, -7))}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
    <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs ring-1 ring-zinc-800" onclick={() => (monday = startOfWeek(new Date()))}>This week</button>
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Next week" onclick={() => (monday = addDays(monday, 7))}><Icon name="chevronRight" cls="w-4 h-4" /></button>
    <span class="ml-2 text-sm text-zinc-300">{weekLabel}</span>
  </div>
  <button type="button" class="btn btn-ghost ring-1 ring-zinc-700 text-xs" onclick={openNewNow}><Icon name="plus" cls="w-3.5 h-3.5" /> Log time</button>
</div>

<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-400">
  <span>Total <span class="font-medium tabular-nums text-zinc-100">{fmtHours(totals.all)}</span>{#if targetSum}<span class="text-zinc-500"> / {fmtHours(targetSum)} target</span>{/if}</span>
  {#each questTotals as { q, s } (q.id)}
    <span class="flex items-center gap-1.5">
      <span class="h-2 w-2 rounded-full" style="background: {q.color}"></span>
      {q.title} <span class="tabular-nums text-zinc-300">{fmtHours(s)}</span>{#if q.weekly_hours}<span class="text-zinc-600">/ {q.weekly_hours} h</span>{/if}
    </span>
  {/each}
  {#if totals.byQuest.get(0)}<span class="text-zinc-500">Other <span class="tabular-nums text-zinc-400">{fmtHours(totals.byQuest.get(0))}</span></span>{/if}
</div>
{#if alertMsg}<p class="mt-2 text-sm text-rose-400" role="alert">{alertMsg}</p>{/if}

<div class="card mt-3 overflow-hidden">
  <!-- day headers -->
  <div class="grid border-b border-zinc-800/70 pl-11" style="grid-template-columns: repeat(7, minmax(0, 1fr))">
    {#each days as d (d.getTime())}
      {@const iso = isoDate(d)}
      <div class="px-1 py-2 text-center text-[11px] {iso === today ? 'text-indigo-300 font-semibold' : 'text-zinc-500'}">
        {d.toLocaleDateString(undefined, { weekday: 'short' })} <span class="text-zinc-300">{d.getDate()}</span>
      </div>
    {/each}
  </div>
  <div bind:this={scroller} class="relative max-h-[65vh] overflow-y-auto">
    <div class="relative flex" style="height: {24 * HOUR}px">
      <!-- hour labels -->
      <div class="relative w-11 shrink-0">
        {#each Array.from({ length: 23 }, (_, i) => i + 1) as h (h)}
          <span class="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums text-zinc-600" style="top: {h * HOUR}px">{String(h).padStart(2, '0')}:00</span>
        {/each}
      </div>
      <div bind:this={grid} class="relative grid flex-1" style="grid-template-columns: repeat(7, minmax(0, 1fr))">
        {#each Array.from({ length: 24 }, (_, i) => i) as h (h)}
          <div class="pointer-events-none absolute inset-x-0 border-t border-zinc-800/50" style="top: {h * HOUR}px"></div>
        {/each}
        {#each days as d (d.getTime())}
          {@const iso = isoDate(d)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            class="relative border-l border-zinc-800/50 {iso === today ? 'bg-indigo-500/[0.04]' : ''} {iso > today ? 'bg-zinc-950/40' : 'cursor-cell'}"
            onclick={(e) => e.target === e.currentTarget && openNewAt(e, d)}
            title={iso > today ? undefined : 'Click to log time'}
          >
            {#if iso === today}
              <div class="pointer-events-none absolute inset-x-0 z-20 border-t border-today" style="top: {nowTop}px">
                <span class="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-today"></span>
              </div>
            {/if}
            {#each blocks(d) as b (b.e.id)}
              {@const running = !b.e.ended_at}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div
                class="absolute z-10 select-none overflow-hidden rounded-md px-1.5 py-0.5 text-[10.5px] leading-tight ring-1 touch-none {drag?.id === b.e.id && drag.moved ? 'opacity-80 shadow-lg' : ''} {running ? 'animate-pulse motion-reduce:animate-none' : 'cursor-grab'}"
                style="top: {b.top}px; height: {b.height}px; left: calc({(b.lane / b.lanes) * 100}% + 2px); width: calc({100 / b.lanes}% - 4px); background: {colorOf(b.e)}33; --tw-ring-color: {colorOf(b.e)}88; color: #e4e4e7"
                role="button"
                tabindex="0"
                aria-label="{b.e.title || 'Untitled'}, {fmtHm(b.a)} to {running ? 'now' : fmtHm(b.b)}"
                onpointerdown={(ev) => pointerDown(ev, b.e, 'move')}
                onpointermove={pointerMove}
                onpointerup={(ev) => pointerUp(ev, b.e)}
                onpointercancel={() => (drag = null)}
                onkeydown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), openEntry(b.e))}
              >
                <span class="block truncate font-medium">{b.e.title || 'Untitled'}</span>
                {#if b.height > 26}<span class="block truncate text-zinc-400">{fmtHm(b.a)}–{running ? 'now' : fmtHm(b.b)}</span>{/if}
                {#if b.isEnd && !running}
                  <!-- drag the lower edge to change the end -->
                  <span
                    class="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
                    onpointerdown={(ev) => pointerDown(ev, b.e, 'end')}
                    aria-hidden="true"
                  ></span>
                {/if}
              </div>
            {/each}
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>
<p class="mt-2 text-[11px] text-zinc-600">Click an empty slot to log time · drag a block to move it · drag its lower edge to change the end · {fmtDuration(totals.all * 1000)} this week</p>

<EntryDialog bind:open={dialogOpen} entry={dialogEntry} {tasks} onsaved={load} />
