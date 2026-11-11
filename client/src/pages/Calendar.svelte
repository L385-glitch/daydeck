<script>
  // Calendar page, modelled on Apple Calendar: Day / Week / Month views,
  // red for today and now, events tinted with their calendar's colour.
  // Keys: ← → previous/next, T today, D / W / M switch view, N new event.
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { onCalendarChange } from '../lib/live.js';
  import EventDialog from '../components/EventDialog.svelte';
  import CalDavDialog from '../components/CalDavDialog.svelte';
  import TimeGrid from '../components/cal/TimeGrid.svelte';
  import WeekRow from '../components/cal/WeekRow.svelte';
  import AgendaList from '../components/cal/AgendaList.svelte';
  import MiniMonth from '../components/cal/MiniMonth.svelte';
  import { eventDays } from '../lib/calLayout.js';
  import { isoDate, todayIso, monthGrid, addDays, weekDays, isoWeek, WEEKDAYS } from '../lib/util.js';

  const VIEWS = [
    { id: 'day', label: 'Day', key: 'd' },
    { id: 'week', label: 'Week', key: 'w' },
    { id: 'month', label: 'Month', key: 'm' },
  ];
  const VIEW_KEY = 'daydeck.calendar.view';

  const params = new URLSearchParams((window.location.hash.split('?')[1] || ''));
  const storedView = (() => {
    try {
      return localStorage.getItem(VIEW_KEY);
    } catch {
      return null;
    }
  })();
  let view = $state(VIEWS.some((v) => v.id === params.get('view')) ? params.get('view') : storedView || 'month');
  let anchor = $state(/^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : todayIso());

  let events = $state([]);
  let calendars = $state([]);
  let hidden = $state(new Set());
  let loaded = $state(false);

  let dialogOpen = $state(false);
  let dialogEvent = $state(null);
  let dialogDate = $state(null);
  let dialogTime = $state(null);
  let davOpen = $state(false);

  const mobileQuery = window.matchMedia('(max-width: 767px)');
  let isMobile = $state(mobileQuery.matches);
  mobileQuery.addEventListener('change', (e) => (isMobile = e.matches));

  let today = $state(todayIso());
  $effect(() => {
    const t = setInterval(() => (today = todayIso()), 30_000);
    return () => clearInterval(t);
  });

  const anchorDate = $derived(new Date(`${anchor}T12:00`));
  const month = $derived(monthGrid(anchorDate.getFullYear(), anchorDate.getMonth()));
  const monthWeeks = $derived(Array.from({ length: 6 }, (_, i) => month.slice(i * 7, i * 7 + 7)));
  const week = $derived(weekDays(anchorDate).map((d) => d.iso));

  // Load what the view shows (month: the whole 6-week grid, also used by the
  // day view's mini month), with a day of margin for timezone edges.
  const range = $derived.by(() => {
    const first = view === 'week' ? new Date(`${week[0]}T12:00`) : month[0].date;
    const last = view === 'week' ? new Date(`${week[6]}T12:00`) : month[41].date;
    return { from: isoDate(addDays(first, -1)), to: isoDate(addDays(last, 1)) };
  });

  const visible = $derived(events.filter((ev) => !hidden.has(ev.calendar_id)));
  const dayEvents = $derived(
    visible
      .filter((ev) => {
        const d = eventDays(ev);
        return d.first <= anchor && d.last >= anchor;
      })
      .sort((a, b) => (a.all_day === b.all_day ? String(a.start).localeCompare(String(b.start)) : a.all_day ? -1 : 1))
  );

  let loadSeq = 0;
  async function load() {
    const seq = ++loadSeq;
    const { from, to } = range;
    const [ev, cals] = await Promise.all([api.get(`/api/events?from=${from}&to=${to}`), api.get('/api/calendars')]);
    if (seq !== loadSeq) return; // a newer range won
    events = ev;
    calendars = cals;
    loaded = true;
  }

  $effect(() => {
    range.from;
    range.to;
    load().catch(() => {});
  });
  $effect(() => onCalendarChange(() => load().catch(() => {})));

  // Keep the address in sync so a reload or a shared link returns here.
  $effect(() => {
    const h = `#/calendar?date=${anchor}&view=${view}`;
    if (window.location.hash !== h) history.replaceState(null, '', h);
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      /* private mode */
    }
  });

  function step(delta) {
    const d = anchorDate;
    if (view === 'day') anchor = isoDate(addDays(d, delta));
    else if (view === 'week') anchor = isoDate(addDays(d, 7 * delta));
    else {
      const t = new Date(d.getFullYear(), d.getMonth() + delta, 1);
      const dim = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
      anchor = isoDate(new Date(t.getFullYear(), t.getMonth(), Math.min(d.getDate(), dim)));
    }
  }

  function openCreate(date = anchor, time = null) {
    dialogEvent = { __new: true };
    dialogDate = date;
    dialogTime = time;
    dialogOpen = true;
  }
  function openEvent(ev) {
    dialogEvent = ev;
    dialogDate = null;
    dialogTime = null;
    dialogOpen = true;
  }
  function openDay(iso) {
    anchor = iso;
    view = 'day';
  }

  function toggleCalendar(id) {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    hidden = next;
  }

  function onKey(e) {
    if (dialogOpen || davOpen || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (k === 't') anchor = todayIso();
    else if (k === 'n') openCreate();
    else {
      const v = VIEWS.find((x) => x.key === k);
      if (!v) return;
      view = v.id;
    }
    e.preventDefault();
  }

  // Title: "November 2026" (month/week), "Monday, 16 November 2026" (day).
  const titleMain = $derived(
    view === 'day'
      ? anchorDate.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
      : anchorDate.toLocaleDateString(undefined, { month: 'long' })
  );
  const titleSub = $derived(
    view === 'day'
      ? `${anchorDate.toLocaleDateString(undefined, { weekday: 'long' })}, ${anchorDate.getFullYear()}`
      : String(anchorDate.getFullYear())
  );
  const isCurrent = $derived(
    view === 'day' ? anchor === today : view === 'week' ? week.includes(today) : anchor.slice(0, 7) === today.slice(0, 7)
  );
</script>

<svelte:window onkeydown={onKey} />

<div class="flex flex-col">
  <header class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
    <h1 class="flex items-baseline gap-2">
      <span class="text-2xl font-bold capitalize tracking-tight text-zinc-100">{titleMain}</span>
      <span class="text-2xl font-normal capitalize tracking-tight text-zinc-500">{titleSub}</span>
      {#if view === 'week'}<span class="ml-1 text-sm tabular-nums text-zinc-500">KW {isoWeek(anchorDate)}</span>{/if}
    </h1>

    <div class="flex flex-wrap items-center gap-2">
      <div class="flex rounded-lg bg-zinc-800/70 p-0.5" role="tablist" aria-label="Calendar view">
        {#each VIEWS as v (v.id)}
          <button
            type="button"
            role="tab"
            aria-selected={view === v.id}
            title="{v.label} ({v.key.toUpperCase()})"
            class="rounded-md px-3 py-1 text-[13px] font-medium transition-colors {view === v.id
              ? 'bg-zinc-600/80 text-zinc-50 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'}"
            onclick={() => (view = v.id)}
          >{v.label}</button>
        {/each}
      </div>
      <div class="flex items-center">
        <button class="btn btn-ghost !px-2 !py-1.5" onclick={() => step(-1)} aria-label="Previous" title="Previous (←)"><Icon name="chevronLeft" cls="w-4 h-4" /></button>
        <button class="btn btn-ghost !py-1.5 text-[13px] {isCurrent ? 'text-zinc-500' : ''}" onclick={() => (anchor = todayIso())} title="Today (T)">Today</button>
        <button class="btn btn-ghost !px-2 !py-1.5" onclick={() => step(1)} aria-label="Next" title="Next (→)"><Icon name="chevronRight" cls="w-4 h-4" /></button>
      </div>
      <button class="btn btn-primary !py-1.5 text-[13px]" onclick={() => openCreate()} title="New event (N)">
        <Icon name="plus" cls="w-3.5 h-3.5" /> New event
      </button>
    </div>
  </header>

  {#if view === 'month'}
    <div class="grid gap-4 lg:grid-cols-[1fr_300px]">
      <section class="card flex flex-col overflow-hidden {isMobile ? '' : 'h-[calc(100dvh-11rem)] min-h-[560px]'}">
        <div class="grid grid-cols-7 border-b border-zinc-800">
          {#each WEEKDAYS as wd, i (wd)}
            <div class="py-2 text-[11.5px] font-medium {isMobile ? 'text-center' : 'pr-2.5 text-right'} {i >= 5 ? 'text-zinc-500' : 'text-zinc-400'}">{wd}</div>
          {/each}
        </div>
        <div class="flex flex-1 flex-col">
          {#each monthWeeks as wk, i (wk[0].iso)}
            <div class="flex-1 {i > 0 ? 'border-t border-zinc-800/70' : ''} {isMobile ? 'min-h-[52px]' : 'min-h-[84px]'}">
              <WeekRow
                days={wk}
                events={visible}
                {today}
                selected={anchor}
                dots={isMobile}
                onSelect={(iso) => (anchor = iso)}
                onOpen={openEvent}
                onCreate={(iso) => openCreate(iso)}
              />
            </div>
          {/each}
        </div>
      </section>

      <aside class="card h-fit p-4">
        <AgendaList
          groups={[{ iso: anchor, events: dayEvents }]}
          onOpen={openEvent}
          onDay={openDay}
          emptyText={loaded ? 'No events' : 'Loading…'}
        />
        <button class="btn btn-ghost mt-2 w-full !justify-start !px-1 text-[13px] text-zinc-400" onclick={() => openCreate(anchor)}>
          <Icon name="plus" cls="w-3.5 h-3.5" /> Add event
        </button>
      </aside>
    </div>
  {:else if view === 'week'}
    <section class="card overflow-hidden pt-2 h-[calc(100dvh-11rem)] min-h-[520px]">
      <TimeGrid days={week} events={visible} minCol={isMobile ? 76 : 0} compact={isMobile} onOpen={openEvent} onCreate={({ date, time }) => openCreate(date, time)} onDay={openDay} />
    </section>
  {:else}
    <div class="grid gap-4 lg:grid-cols-[1fr_300px]">
      <section class="card overflow-hidden pt-2 h-[calc(100dvh-11rem)] min-h-[520px]">
        <TimeGrid days={[anchor]} events={visible} hourHeight={56} onOpen={openEvent} onCreate={({ date, time }) => openCreate(date, time)} />
      </section>
      <aside class="hidden space-y-4 lg:block">
        <div class="card p-4">
          <MiniMonth selected={anchor} events={visible} {today} onSelect={(iso) => (anchor = iso)} />
        </div>
        <div class="card p-4">
          <AgendaList groups={[{ iso: anchor, events: dayEvents }]} onOpen={openEvent} showHeadings={false} emptyText={loaded ? 'No events' : 'Loading…'} />
        </div>
      </aside>
    </div>
  {/if}

  <div class="mt-3 flex flex-wrap items-center gap-1.5 px-1">
    {#each calendars as cal (cal.id)}
      <button
        type="button"
        class="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors {hidden.has(cal.id)
          ? 'text-zinc-500 hover:bg-zinc-800/50'
          : 'text-zinc-300 hover:bg-zinc-800/50'}"
        onclick={() => toggleCalendar(cal.id)}
        aria-pressed={!hidden.has(cal.id)}
        title={hidden.has(cal.id) ? `Show ${cal.name}` : `Hide ${cal.name}`}
      >
        <span
          class="grid h-3.5 w-3.5 place-items-center rounded-[4px] ring-1"
          style="background: {hidden.has(cal.id) ? 'transparent' : cal.color}; --tw-ring-color: {cal.color};"
        >
          {#if !hidden.has(cal.id)}<svg viewBox="0 0 12 12" class="h-2.5 w-2.5 text-white"><path d="m2.5 6.2 2.2 2.2 4.8-4.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>{/if}
        </span>
        {cal.name}
      </button>
    {/each}
    <button
      type="button"
      class="ml-auto flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-300"
      onclick={() => (davOpen = true)}
    >
      <Icon name="gear" cls="w-3.5 h-3.5" /> Calendar accounts
    </button>
  </div>

  <EventDialog bind:open={dialogOpen} event={dialogEvent} {calendars} defaultDate={dialogDate} defaultTime={dialogTime} onsaved={load} />
  <CalDavDialog bind:open={davOpen} onsaved={load} />
</div>
