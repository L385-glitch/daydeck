<script>
  // Calendar page, modelled on Apple Calendar: Day / Week / Month views,
  // red for today and now, events tinted with their calendar's colour.
  // Keys: ← → previous/next, T today, D / W / M switch view, N new event.
  import { loc, tr } from '../i18n/index.js';
  import { onRefresh } from '../lib/refresh.js';
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { onCalendarChange } from '../lib/live.js';
  import { anyModalOpen } from '../lib/dialog.svelte.js';
  import EventDialog from '../components/EventDialog.svelte';
  import CalDavDialog from '../components/CalDavDialog.svelte';
  import CalendarGuide from '../components/cal/CalendarGuide.svelte';
  import ReminderDialog from '../components/cal/ReminderDialog.svelte';
  import EmptyState from '../components/EmptyState.svelte';
  import Modal from '../components/Modal.svelte';
  import TimeGrid from '../components/cal/TimeGrid.svelte';
  import WeekRow from '../components/cal/WeekRow.svelte';
  import AgendaList from '../components/cal/AgendaList.svelte';
  import MiniMonth from '../components/cal/MiniMonth.svelte';
  import FullDayToggle from '../components/cal/FullDayToggle.svelte';
  import { eventDays, fitRange, taskLink } from '../lib/calLayout.js';
  import { isoDate, todayIso, monthGrid, addDays, weekDays, isoWeek, WEEKDAYS, phoneQuery } from '../lib/util.js';

  const VIEWS = [
    { id: 'day', label: tr('Day'), key: 'd' },
    { id: 'week', label: tr('Week'), key: 'w' },
    { id: 'month', label: tr('Month'), key: 'm' },
  ];
  const VIEW_KEY = 'daydeck.calendar.view';
  const FULL_KEY = 'daydeck.calendar.fullDay';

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

  // Day/Week show only the hours with events (stretched to fit, no scrolling)
  // unless "Full day" is on.
  let fullDay = $state((() => {
    try {
      return localStorage.getItem(FULL_KEY) === '1';
    } catch {
      return false;
    }
  })());
  $effect(() => {
    try {
      localStorage.setItem(FULL_KEY, fullDay ? '1' : '0');
    } catch {
      /* private mode */
    }
  });

  let events = $state([]);
  let calendars = $state([]);
  // Calendars switched off below the grid stay off, on this device.
  const HIDDEN_KEY = 'daydeck.calendar.hidden';
  let hidden = $state((() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]'));
    } catch {
      return new Set();
    }
  })());
  let loaded = $state(false);

  let dialogOpen = $state(false);
  let dialogEvent = $state(null);
  let dialogDate = $state(null);
  let dialogTime = $state(null);
  // #/calendar?accounts=1 opens the account dialog (first-launch "Add your calendar").
  let davOpen = $state(params.get('accounts') === '1');

  // "How to add a calendar": opens by itself the first time Calendar is opened
  // while no calendar is set up yet (once per device), and from its button.
  // Its last button opens Calendar accounts at the form to add that calendar.
  const BRIEFING_KEY = 'daydeck.calendar.briefingSeen';
  let briefingOpen = $state(false);
  let briefingChecked = false;
  function briefingSeen() {
    try {
      return localStorage.getItem(BRIEFING_KEY) === '1';
    } catch {
      return true;
    }
  }
  let davStart = $state(null); // { start, name } from the guide
  function openAccounts(start = null) {
    davStart = start;
    davOpen = true;
  }
  function closeBriefing(addWith = null) {
    briefingOpen = false;
    try {
      localStorage.setItem(BRIEFING_KEY, '1');
    } catch {
      /* ignore */
    }
    if (addWith) openAccounts(addWith);
  }

  const mobileQuery = phoneQuery();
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
  const gridDays = $derived(view === 'week' ? week : [anchor]);
  const hourRange = $derived(fullDay ? null : fitRange(visible, gridDays));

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
    if (!briefingChecked) {
      briefingChecked = true;
      if (!cals.length && !briefingSeen()) {
        davOpen = false; // the briefing first; its last button opens the accounts
        briefingOpen = true;
      }
    }
  }

  $effect(() => {
    range.from;
    range.to;
    load().catch(() => {});
  });
  $effect(() => onCalendarChange(() => load().catch(() => {})));
  $effect(() => onRefresh(load));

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
  // Reminders (to-dos of synced calendars) open their own small window.
  let reminderOpen = $state(false);
  let reminderEvent = $state(null);
  function openEvent(ev) {
    const task = taskLink(ev);
    if (task) return void (window.location.hash = task); // Back returns to this day
    if (ev.reminder) {
      reminderEvent = ev;
      reminderOpen = true;
      return;
    }
    dialogEvent = ev;
    dialogDate = null;
    dialogTime = null;
    dialogOpen = true;
  }
  function openDay(iso) {
    anchor = iso;
    view = 'day';
  }

  // ---- drag and drop -----------------------------------------------------------
  let dropDay = $state(null);
  let pendingMove = $state(null); // repeating event waiting for "this / all"
  let toast = $state(null);
  let toastTimer;
  function showToast(text) {
    toast = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 6000);
  }

  function movedTimes(ev, { days = 0, minutes = 0 }) {
    if (ev.all_day) {
      const shift = (iso) => {
        const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
      };
      return { all_day: true, start: shift(ev.start), end: shift(ev.end || ev.start) };
    }
    const s = new Date(ev.start);
    const dur = new Date(ev.end || ev.start) - s;
    s.setDate(s.getDate() + days); // local days, so DST doesn't shift the time
    s.setMinutes(s.getMinutes() + minutes);
    return { all_day: false, start: s.toISOString(), end: new Date(s.getTime() + dur).toISOString() };
  }

  function onMove(ev, delta) {
    if (ev.recurring) pendingMove = { ev, delta };
    else commitMove(ev, delta);
  }

  async function commitMove(ev, delta, scope) {
    pendingMove = null;
    const t = movedTimes(ev, delta);
    if (ev.reminder) return moveReminder(ev, t);
    // Show it at the new place right away; the reload below brings the server's view.
    const storedEnd = t.all_day ? `${t.end}T23:59:59.000Z` : t.end;
    const storedStart = t.all_day ? `${t.start}T00:00:00.000Z` : t.start;
    events = events.map((e) => (e.id === ev.id ? { ...e, start: storedStart, end: storedEnd } : e));
    try {
      await api.patch(`/api/events/${ev.id}`, {
        title: ev.title,
        description: ev.description || '',
        location: ev.location || '',
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...t,
        ...(scope ? { scope } : {}),
      });
    } catch (e) {
      showToast(tr('Couldn\'t move "{title}": {message}', { title: ev.title, message: e.message }));
    }
    await load().catch(() => {});
  }

  // A reminder dragged to another day / time: its due date moves (all-day
  // stays all-day), written back to the server; its task's date follows.
  async function moveReminder(ev, t) {
    const storedStart = t.all_day ? `${t.start}T00:00:00.000Z` : t.start;
    const storedEnd = t.all_day ? `${t.start}T23:59:59.000Z` : t.end;
    events = events.map((e) => (e.id === ev.id ? { ...e, start: storedStart, end: storedEnd } : e));
    try {
      await api.patch(`/api/reminders/${ev.reminder.id}`, { due: t.start });
    } catch (e) {
      showToast(tr('Couldn\'t move "{title}": {message}', { title: ev.reminder.title, message: e.message }));
    }
    await load().catch(() => {});
  }

  function toggleCalendar(id) {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    hidden = next;
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
    } catch {
      /* private mode */
    }
  }

  function onKey(e) {
    if (anyModalOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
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

  // Title: "November 2026" (month/week), "16 November 2026" (day; the weekday is in the grid).
  const titleMain = $derived(
    view === 'day'
      ? anchorDate.toLocaleDateString(loc, { day: 'numeric', month: 'long' })
      : anchorDate.toLocaleDateString(loc, { month: 'long' })
  );
  const titleSub = $derived(
String(anchorDate.getFullYear())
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
      {#if view === 'week'}<span class="ml-1 text-sm tabular-nums text-zinc-500">{tr('Week {isoWeek}', { isoWeek: isoWeek(anchorDate) })}</span>{/if}
    </h1>

    <div class="flex flex-wrap items-center gap-2">
      <div class="flex rounded-lg bg-zinc-800/70 p-0.5" role="tablist" aria-label={tr('Calendar view')}>
        {#each VIEWS as v (v.id)}
          <button
            type="button"
            role="tab"
            aria-selected={view === v.id}
            title="{v.label} ({v.key.toUpperCase()})"
            class="tap rounded-md px-3 py-1 text-[13px] font-medium transition-colors {view === v.id ? 'seg-on' : 'text-zinc-400 hover:text-zinc-200'}"
            onclick={() => (view = v.id)}
          >{v.label}</button>
        {/each}
      </div>
      {#if view !== 'month'}
        <FullDayToggle on={fullDay} onclick={() => (fullDay = !fullDay)} />
      {/if}
      <div class="flex items-center">
        <button class="btn btn-ghost !px-2 !py-1.5" onclick={() => step(-1)} aria-label={tr('Previous')} title={tr('Previous (←)')}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
        <button class="btn btn-ghost !py-1.5 text-[13px] {isCurrent ? 'text-zinc-500' : ''}" onclick={() => (anchor = todayIso())} title={tr('Today (T)')}>{tr('Today')}</button>
        <button class="btn btn-ghost !px-2 !py-1.5" onclick={() => step(1)} aria-label={tr('Next')} title={tr('Next (→)')}><Icon name="chevronRight" cls="w-4 h-4" /></button>
      </div>
      <button class="btn btn-primary !py-1.5 text-[13px]" onclick={() => openCreate()} title={tr('New event (N)')} aria-label={tr('New event')}>
        <Icon name="plus" cls="w-3.5 h-3.5" /><span class="hidden sm:inline">{tr('New event')}</span>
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
                {onMove}
                {dropDay}
                onDragOver={(iso) => (dropDay = iso)}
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
          emptyText={loaded ? tr('No events') : tr('Loading…')}
        />
        <button class="btn btn-ghost mt-2 w-full !justify-start !px-1 text-[13px] text-zinc-400" onclick={() => openCreate(anchor)}>
          <Icon name="plus" cls="w-3.5 h-3.5" /> {tr('Add event')}
        </button>
      </aside>
    </div>
  {:else if view === 'week'}
    <section class="card overflow-hidden pt-2 h-[calc(100dvh-11rem)] min-h-[520px]">
      <TimeGrid days={week} events={visible} range={hourRange} fit={!fullDay} minCol={isMobile ? 104 : 0} compact={isMobile} onOpen={openEvent} onCreate={({ date, time }) => openCreate(date, time)} onDay={openDay} {onMove} />
    </section>
  {:else}
    <div class="grid gap-4 lg:grid-cols-[1fr_300px]">
      <section class="card overflow-hidden pt-2 h-[calc(100dvh-11rem)] min-h-[520px]">
        <TimeGrid days={[anchor]} events={visible} range={hourRange} fit={!fullDay} hourHeight={56} onOpen={openEvent} onCreate={({ date, time }) => openCreate(date, time)} {onMove} />
      </section>
      <aside class="hidden space-y-4 lg:block">
        <div class="card p-4">
          <MiniMonth selected={anchor} events={visible} {today} onSelect={(iso) => (anchor = iso)} />
        </div>
        <div class="card p-4">
          <AgendaList groups={[{ iso: anchor, events: dayEvents }]} onOpen={openEvent} showHeadings={false} emptyText={loaded ? tr('No events') : tr('Loading…')} />
        </div>
      </aside>
    </div>
  {/if}

  <div class="mt-3 flex flex-wrap items-center gap-1.5 px-1">
    {#each calendars as cal (cal.id)}
      <button
        type="button"
        class="tap flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors {hidden.has(cal.id)
          ? 'text-zinc-500 hover:bg-zinc-800/50'
          : 'text-zinc-300 hover:bg-zinc-800/50'}"
        onclick={() => toggleCalendar(cal.id)}
        aria-pressed={!hidden.has(cal.id)}
        title={hidden.has(cal.id) ? tr('Show {name}', { name: cal.name }) : tr('Hide {name}', { name: cal.name })}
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
      class="tap ml-auto flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-300"
      onclick={() => (briefingOpen = true)}
      title={tr('Which calendars work, and where to add them')}
    >
      <Icon name="help" cls="w-3.5 h-3.5" /> {tr('How to add a calendar')}
    </button>
    <button
      type="button"
      class="tap flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-300"
      onclick={() => openAccounts()}
    >
      <Icon name="gear" cls="w-3.5 h-3.5" /> {tr('Calendar accounts')}
    </button>
  </div>

  {#if loaded && calendars.length === 0}
    <div class="card mb-4">
      <EmptyState
        compact
        icon="calendar"
        title={tr('No calendars yet')}
        text={tr('Add your Google, Outlook, iCloud or university calendar. Tasks with a date already show up here.')}
        action={{ label: tr('Add a calendar'), onclick: () => (briefingOpen = true) }}
      />
    </div>
  {/if}

  <Modal open={!!pendingMove} title={pendingMove ? tr('Move "{title}"?', { title: pendingMove.ev.title }) : ''} size="sm" onclose={() => (pendingMove = null)}>
    <p class="text-sm leading-6 text-zinc-400">{tr('This is a repeating event. Move only this one, or every event in the series by the same amount?')}</p>
    {#snippet footer()}
      <button class="btn btn-ghost text-sm" onclick={() => (pendingMove = null)}>{tr('Cancel')}</button>
      <button class="btn btn-ghost text-sm ring-1 ring-zinc-700" onclick={() => commitMove(pendingMove.ev, pendingMove.delta, 'all')}>{tr('All events')}</button>
      <button class="btn btn-primary text-sm" onclick={() => commitMove(pendingMove.ev, pendingMove.delta, 'this')}>{tr('This event')}</button>
    {/snippet}
  </Modal>
  {#if toast}
    <div class="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-zinc-800 px-4 py-2.5 text-[13px] text-zinc-100 shadow-xl ring-1 ring-zinc-700" role="status">{toast}</div>
  {/if}

  <EventDialog bind:open={dialogOpen} event={dialogEvent} {calendars} defaultDate={dialogDate} defaultTime={dialogTime} onsaved={load} />
  <CalDavDialog
    bind:open={davOpen}
    onsaved={load}
    start={davStart}
    onhelp={() => {
      davOpen = false;
      briefingOpen = true;
    }}
  />
  <ReminderDialog bind:open={reminderOpen} event={reminderEvent} onsaved={load} />
  <Modal open={briefingOpen} onclose={() => closeBriefing()} title={tr('How to add a calendar')} size="lg">
    <CalendarGuide onAdd={(start) => closeBriefing(start)} />
  </Modal>
</div>
