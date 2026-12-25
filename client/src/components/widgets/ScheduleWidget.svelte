<script>
  // Schedule tile: a calendar week, Monday to Sunday, as a time grid —
  // the current one, or another one picked with the arrows. The hours shown run
  // from the earliest to the latest event of the week and stretch to the tile's
  // height, so there's nothing to scroll. Narrow tiles scroll sideways and
  // start at today. Above the grid: today's and overdue reminders (to-dos of
  // synced calendars) with a checkbox — ticking one writes back to CalDAV.
  import { loc, tr } from '../../i18n/index.js';
  import Icon from '../../components/Icon.svelte';
  import TimeGrid from '../cal/TimeGrid.svelte';
  import EmptyState from '../EmptyState.svelte';
  import { eventDays, fitRange, taskLink } from '../../lib/calLayout.js';
  import { weekDays, isoWeek, addDays, isoDate } from '../../lib/util.js';
  import { api } from '../../lib/api.js';
  import { weatherFor } from '../../lib/weather.js';

  // noCalendars: nothing to show yet because no calendar is set up (not just a free week).
  let { events, weather = null, noCalendars = false } = $props();

  // 0 = this week (its events come from the Today page); other weeks load here.
  let offset = $state(0);
  let otherEvents = $state(null);
  const week = $derived(weekDays(addDays(new Date(), offset * 7))); // the page remounts when the date changes
  const days = $derived(week.map((d) => d.iso));
  const kw = $derived(tr('W{week}', { week: isoWeek(week[0].date) }));
  const shownEvents = $derived(offset === 0 ? events : otherEvents || []);

  $effect(() => {
    if (offset === 0) return;
    const monday = week[0].date;
    const want = offset;
    otherEvents = null;
    api
      .get(`/api/events?from=${isoDate(addDays(monday, -1))}&to=${isoDate(addDays(monday, 7))}`)
      .then((r) => offset === want && (otherEvents = r))
      .catch(() => offset === want && (otherEvents = []));
  });
  const rangeLabel = $derived(
    `${week[0].date.toLocaleDateString(loc, { day: 'numeric', month: 'short' })} – ${week[6].date.toLocaleDateString(loc, { day: 'numeric', month: 'short' })}`
  );

  let width = $state(0);
  const GUT = 38;
  const MIN_COL = 104; // while scrolling sideways
  const FIT_COL = 78; // narrower than this the week doesn't fit any more
  const narrow = $derived(width > 0 && width < GUT + 7 * FIT_COL);
  const roomy = $derived(width >= GUT + 7 * MIN_COL); // room for the temperature next to the weather icon

  const range = $derived(fitRange(shownEvents, days));

  const openDay = (iso) => (window.location.hash = `#/calendar?date=${iso}&view=day`);
  const openEvent = (ev) => (taskLink(ev) ? (window.location.hash = taskLink(ev)) : openDay(eventDays(ev).first));

  // Reminders due today, and open ones from before (overdue).
  let reminders = $state([]);
  let ticking = $state(null);
  let remError = $state('');
  const todayIso = isoDate(new Date());
  async function loadReminders() {
    try {
      const r = await api.get(`/api/reminders?from=${todayIso}&to=${todayIso}&overdue=1`);
      // Ones with a Daydeck task show in the Tasks widget instead.
      reminders = (r.reminders || []).filter((x) => !x.done && !x.task_id);
    } catch {
      reminders = [];
    }
  }
  $effect(() => {
    void events; // the Today page reloads events after a sync: reminders too
    loadReminders();
  });
  async function tick(r) {
    if (!r.writable) return openDay(r.due.slice(0, 10));
    ticking = r.id;
    remError = '';
    try {
      await api.patch(`/api/reminders/${r.id}`, { done: true });
      await loadReminders();
    } catch (e) {
      remError = e.message;
    } finally {
      ticking = null;
    }
  }
  const remWhen = (r) => {
    const day = r.due.slice(0, 10);
    if (day < todayIso) return new Date(`${day}T12:00:00`).toLocaleDateString(loc, { day: 'numeric', month: 'short' });
    return r.all_day ? 'today' : new Date(r.due).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  };
</script>

{#snippet weatherChip(iso)}
  {@const w = weather && weather[iso] ? weatherFor(weather[iso].code) : null}
  {#if w}
    <span class="flex items-center gap-1" title="{w.label}, {weather[iso].tmin}–{weather[iso].tmax} °C">
      <Icon name={w.icon} cls="w-4 h-4 {w.color}" />
      {#if roomy}<span class="text-[11px] tabular-nums text-zinc-400">{weather[iso].tmax}°</span>{/if}
    </span>
  {/if}
{/snippet}

{#if noCalendars && !events.length && offset === 0}
  <EmptyState
    compact
    icon="calendar"
    title={tr('Your week shows up here')}
    text={tr('Add your Google, Outlook, iCloud or university calendar.')}
    action={{ label: tr('Add a calendar'), href: '#/calendar?accounts=1' }}
  />
{:else}
<div class="flex h-full flex-col" bind:clientWidth={width}>
  <div class="mb-1 flex shrink-0 items-center justify-between gap-2 text-[11px] text-zinc-500">
    <span class="truncate">{rangeLabel}</span>
    <div class="flex shrink-0 items-center">
      {#if offset !== 0}
        <button type="button" class="tap rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200" onclick={() => (offset = 0)}>{tr('This week')}</button>
      {/if}
      <button type="button" class="tap grid h-6 w-6 place-items-center rounded hover:bg-zinc-800 hover:text-zinc-200" aria-label={tr('Previous week')} onclick={() => offset--}><Icon name="chevronLeft" cls="w-3.5 h-3.5" /></button>
      <button type="button" class="tap grid h-6 w-6 place-items-center rounded hover:bg-zinc-800 hover:text-zinc-200" aria-label={tr('Next week')} onclick={() => offset++}><Icon name="chevronRight" cls="w-3.5 h-3.5" /></button>
    </div>
  </div>
  {#if offset === 0 && reminders.length}
    <div class="mb-1.5 flex shrink-0 flex-wrap items-center gap-1.5" aria-label={tr('Reminders')}>
      <span class="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">{tr('Reminders')}</span>
      {#each reminders.slice(0, 6) as r (r.id)}
        {@const overdue = r.due.slice(0, 10) < todayIso}
        <span class="flex max-w-[14rem] items-center gap-1.5 rounded-full bg-zinc-800/70 py-0.5 pl-1 pr-2 text-[12px] text-zinc-200 ring-1 ring-zinc-700/60">
          <button
            type="button"
            class="tap grid h-4 w-4 shrink-0 place-items-center rounded ring-1 ring-zinc-500 hover:ring-emerald-400 disabled:opacity-50"
            style="--tw-ring-color: {r.calendar_color}"
            aria-label={r.writable ? tr('Mark “{title}” as done', { title: r.title }) : tr('Open “{title}” in the calendar', { title: r.title })}
            title={r.writable ? tr('Done') : tr('From a read-only feed — open it in the calendar')}
            disabled={ticking === r.id}
            onclick={() => tick(r)}
          >{#if ticking === r.id}<Icon name="check" cls="w-3 h-3 text-emerald-300" />{/if}</button>
          <span class="min-w-0 truncate" title={r.title}>{r.title}</span>
          <span class="shrink-0 text-[10.5px] {overdue ? 'text-rose-300' : 'text-zinc-500'}">{remWhen(r)}</span>
        </span>
      {/each}
      {#if reminders.length > 6}<a href="#/calendar" class="text-[11px] text-zinc-500 hover:text-zinc-300">{tr('+{n} more', { n: reminders.length - 6 })}</a>{/if}
    </div>
    {#if remError}<p class="mb-1 text-[11px] text-rose-400" role="alert">{remError}</p>{/if}
  {/if}
  <div class="min-h-0 flex-1">
  {#key offset}
  <TimeGrid
    {days}
    events={shownEvents}
    {range}
    fit
    compact
    minCol={narrow ? MIN_COL : 0}
    cornerLabel={kw}
    onOpen={openEvent}
    onDay={openDay}
    dayExtra={weatherChip}
  />
  {/key}
  </div>
</div>
{/if}
