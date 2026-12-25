<script>
  import { loc, tr } from '../i18n/index.js';
  import { onRefresh } from '../lib/refresh.js';
  import { confirmDialog, promptDialog } from '../lib/dialog.svelte.js';
  import EmptyState from '../components/EmptyState.svelte';
  import Modal from '../components/Modal.svelte';
  // Work time: start/stop, today and this week at a glance, the overtime
  // balance, a day log of the days actually worked, and the weekly history.
  // Target, month adjustments and reset live in the settings dialog.
  import { api } from '../lib/api.js';
  import { fmtTime, fmtDuration } from '../lib/util.js';
  import Icon from '../components/Icon.svelte';

  const H = 3600000;
  const STALE_HOURS = 16; // a block running longer was probably never stopped

  let data = $state(null); // GET /api/work
  let loading = $state(true);
  let busy = $state(false);
  let error = $state(null);

  let nowMs = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (nowMs = Date.now()), 15_000);
    return () => clearInterval(t);
  });

  async function load() {
    try {
      data = await api.get('/api/work');
      error = null;
    } catch (e) {
      error = e.message;
    } finally {
      loading = false;
    }
  }
  load();
  $effect(() => onRefresh(load));

  // ---- derived figures ---------------------------------------------------------------
  const finishedMs = (blocks) => blocks.reduce((s, b) => (b.stop ? s + (new Date(b.stop) - new Date(b.start)) : s), 0);
  const open = $derived(data?.open_block || null);
  const runningMs = $derived(open ? Math.max(0, nowMs - new Date(open.start).getTime()) : 0);
  const stale = $derived(!!open && runningMs > STALE_HOURS * H);
  const todayDay = $derived(data?.days.find((d) => d.is_today) || null);
  const todayMs = $derived((todayDay ? finishedMs(todayDay.blocks) : 0) + (open && !stale && open.day === data?.today ? runningMs : 0));

  const weekly = $derived(data?.weekly || null);
  const thisWeek = $derived(weekly?.weeks.find((w) => w.current) || null);
  const thisWeekLoggedH = $derived(
    thisWeek ? thisWeek.logged_hours + (open && !stale && open.day >= thisWeek.monday ? runningMs / H : 0) : 0
  );

  // Day log: today plus every day with logged time, grouped by week.
  const dayGroups = $derived.by(() => {
    if (!data) return [];
    const groups = [];
    for (const d of data.days) {
      if (!d.is_today && !d.blocks.length) continue;
      const wk = weekly?.weeks.find((w) => d.day >= w.monday && d.day <= w.sunday);
      const key = wk?.week || mondayOf(d.day);
      let g = groups.find((x) => x.key === key);
      if (!g) groups.push((g = { key, label: wk ? tr('Week {Number}', { Number: Number(wk.week.slice(6)) }) : '', range: wk ? rangeLabel(wk.monday, wk.sunday) : '', days: [] }));
      g.days.push(d);
    }
    return groups;
  });

  // ---- formatting ------------------------------------------------------------------------
  const fmtH = (hours) => fmtDuration(Math.abs(hours) * H);
  function fmtSigned(hours) {
    if (Math.abs(hours) < 1 / 120) return `±${fmtDuration(0)}`;
    return `${hours > 0 ? '+' : '−'}${fmtH(hours)}`;
  }
  const tone = (hours) => (hours > 1 / 120 ? 'text-emerald-300' : hours < -1 / 120 ? 'text-rose-300' : 'text-zinc-300');
  const noon = (day) => new Date(`${day}T12:00:00`);
  function rangeLabel(a, b) {
    const end = noon(b).toLocaleDateString(loc, { day: 'numeric', month: 'short' });
    if (a.slice(5, 7) !== b.slice(5, 7)) return `${noon(a).toLocaleDateString(loc, { day: 'numeric', month: 'short' })} – ${end}`;
    return `${noon(a).getDate()}–${end}`;
  }
  function mondayOf(day) {
    const d = noon(day);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.toLocaleDateString('sv-SE');
  }
  function dayLabel(d) {
    if (d.is_today) return tr('Today');
    const date = noon(d.day);
    const yesterday = new Date(noon(data.today).getTime() - 864e5).toLocaleDateString('sv-SE');
    if (d.day === yesterday) return tr('Yesterday');
    return date.toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  const sinceLabel = (iso, day) =>
    day === data.today ? fmtTime(iso) : `${noon(day).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short' })}, ${fmtTime(iso)}`;

  // ---- start / stop ------------------------------------------------------------------------
  async function toggle() {
    if (busy) return;
    if (stale) return openEditor(open.day);
    busy = true;
    try {
      await api.post(open ? '/api/work/stop' : '/api/work/start');
      await load();
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }

  // ---- day editor ----------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  const isoToTime = (iso) => (iso ? `${pad(new Date(iso).getHours())}:${pad(new Date(iso).getMinutes())}` : '');
  function timeToIso(day, hhmm, plusDays = 0) {
    const [y, m, d] = day.split('-').map(Number);
    const [hh, mm] = hhmm.split(':').map(Number);
    return new Date(y, m - 1, d + plusDays, hh, mm).toISOString();
  }
  const mins = (hhmm) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null);
  /** End before (or at) start = the block runs past midnight. */
  const overnight = (b) => b.stop && mins(b.stop) <= mins(b.start);
  function draftMinutes(b) {
    if (!b.start || !b.stop) return null;
    return mins(b.stop) - mins(b.start) + endDay(b) * 24 * 60;
  }
  /** Days between a block's start and its end: 0 = the same day. `extra`: full days on top (a timer left running). */
  const endDay = (b) => (overnight(b) ? 1 : 0) + (b.extra || 0);
  const endDayLabel = (n) => (n === 0 ? tr('same day') : n === 1 ? tr('next day') : tr('{n} days later', { n }));
  function extraDays(b) {
    if (!b.stop) return 0;
    const at = (iso) => new Date(new Date(iso).setHours(12, 0, 0, 0)).getTime();
    const over = isoToTime(b.stop) <= isoToTime(b.start) ? 1 : 0;
    return Math.max(0, Math.round((at(b.stop) - at(b.start)) / 864e5) - over);
  }

  let editingDay = $state(null);
  let draft = $state([]);
  let editError = $state(null);
  let seq = 0;

  function openEditor(day) {
    const d = data.days.find((x) => x.day === day);
    editingDay = day;
    editError = null;
    draft = (d?.blocks || []).map((b) => ({ key: ++seq, start: isoToTime(b.start), stop: isoToTime(b.stop), running: !b.stop && !stale, extra: extraDays(b), long: !b.stop && stale }));
    if (!draft.length) draft = [{ key: ++seq, start: '08:00', stop: '12:00', running: false, extra: 0 }];
  }
  function closeEditor() {
    editingDay = null;
    draft = [];
    editError = null;
  }
  function addBlock() {
    const last = draft[draft.length - 1];
    const start = last?.stop ? `${pad(Math.min(23, Number(last.stop.slice(0, 2)) + 1))}:00` : '13:00';
    draft = [...draft, { key: ++seq, start, stop: `${pad(Math.min(23, Number(start.slice(0, 2)) + 4))}:00`, running: false, extra: 0 }];
  }
  const draftTotal = $derived(draft.reduce((s, b) => s + (draftMinutes(b) || 0), 0));

  async function saveDay() {
    if (busy) return;
    if (draft.some((b) => !b.start || (!b.stop && !b.running))) {
      editError = tr('Every block needs a start and an end time.');
      return;
    }
    const blocks = draft.map((b) => ({
      start: timeToIso(editingDay, b.start),
      stop: b.stop ? timeToIso(editingDay, b.stop, endDay(b)) : null,
    }));
    busy = true;
    try {
      await api.put('/api/work/day', { day: editingDay, blocks });
      closeEditor();
      await load();
    } catch (e) {
      editError = e.message;
    } finally {
      busy = false;
    }
  }

  // "Add time for another day"
  let addDay = $state('');
  const oldestDay = $derived(data?.days[data.days.length - 1]?.day || '');
  function startAddDay() {
    if (!addDay) return;
    openEditor(addDay);
    addDay = '';
  }

  // ---- settings dialog -------------------------------------------------------------------------
  let settingsOpen = $state(false);
  let target = $state('');
  let targetPast = $state(false);
  let adjustments = $state([]);
  let adjMonth = $state('');
  let adjHours = $state('');
  let ledgerMonth = $state('');
  let ledgerWeek = $state('');
  let ledgerMonday = $state('');
  let ledgerDate = $state(''); // date input; its week becomes the start
  let settingsMsg = $state(null); // { text, error }

  async function openSettings() {
    settingsOpen = true;
    settingsMsg = null;
    const [wt, adj, st] = await Promise.all([
      api.get('/api/work/weekly-targets'),
      api.get('/api/work/adjustments'),
      api.get('/api/work/settings'),
    ]);
    target = String(wt.default);
    targetPast = false;
    adjustments = adj.adjustments;
    ledgerMonth = adj.ledger_start_month;
    ledgerWeek = st.ledger_start_week;
    ledgerMonday = st.ledger_start_monday;
    ledgerDate = st.ledger_start_monday;
    const d = new Date();
    adjMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }
  const say = (text, isError = false) => (settingsMsg = { text, error: isError });

  async function saveTarget() {
    const v = parseFloat(String(target).replace(',', '.'));
    if (!Number.isFinite(v) || v <= 0 || v > 80) return say(tr('The weekly target must be between 0 and 80 hours.'), true);
    try {
      await api.patch('/api/work/weekly-targets', { default: v, apply_to_past: targetPast });
      say(targetPast ? tr('Target set to {date} for all weeks', { date: fmtH(v) }) : tr('Target set to {date} from this week on', { date: fmtH(v) }));
      await load();
    } catch (e) {
      say(e.message, true);
    }
  }

  async function saveLedgerStart() {
    if (!ledgerDate) return say(tr('Pick the day counting should start.'), true);
    try {
      const r = await api.patch('/api/work/settings', { ledger_start: ledgerDate });
      if (r?.queued) return say(tr('Saved offline — applied when the connection is back.'));
      const st = await api.get('/api/work/settings');
      ledgerWeek = st.ledger_start_week;
      ledgerMonday = st.ledger_start_monday;
      ledgerDate = st.ledger_start_monday;
      ledgerMonth = st.ledger_start_month;
      adjustments = (await api.get('/api/work/adjustments')).adjustments;
      say(tr('Counting from the week of {startLabel}', { startLabel: startLabel(ledgerMonday) }));
      await load();
    } catch (e) {
      say(e.message, true);
    }
  }
  const startLabel = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '');

  async function saveAdjustment(month, hours) {
    try {
      await api.put('/api/work/adjustments', { month, hours });
      adjustments = (await api.get('/api/work/adjustments')).adjustments;
      adjHours = '';
      await load();
    } catch (e) {
      say(e.message, true);
    }
  }
  function addAdjustment() {
    const v = parseFloat(String(adjHours).replace(',', '.'));
    if (!Number.isFinite(v) || v === 0 || Math.abs(v) > 200) return say(tr('Enter the hours to add (e.g. 2.5) or remove (e.g. -1).'), true);
    saveAdjustment(adjMonth, v);
  }

  async function resetAll() {
    if (!(await confirmDialog({ title: tr('Delete all work logs?'), message: tr('All logged work times and the weekly overtime history are deleted. The weekly target and month adjustments are kept. This cannot be undone.'), confirmLabel: tr('Delete all'), danger: true }))) return;
    try {
      await api.del('/api/work');
      settingsOpen = false;
      closeEditor();
      await load();
    } catch (e) {
      say(e.message, true);
    }
  }
  // "October" in the current year, "October 2025" otherwise.
  const ledgerMonthLabel = (m) =>
    m
      ? new Date(`${m}-15T12:00:00`).toLocaleDateString(loc || 'en', m.slice(0, 4) === String(new Date().getFullYear()) ? { month: 'long' } : { month: 'long', year: 'numeric' })
      : tr('the start');
  const monthLabel = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString(loc, { month: 'long', year: 'numeric' });
</script>

<div>
  <header class="mb-5 flex items-center justify-between gap-3">
    <h1 class="text-xl font-semibold text-zinc-100">{tr('Work')}</h1>
    <button type="button" class="btn btn-ghost !py-1.5 text-[13px]" onclick={openSettings}>
      <Icon name="gear" cls="w-4 h-4" /> {tr('Settings')}
    </button>
  </header>

  {#if loading}
    <p class="py-8 text-center text-sm text-zinc-600">{tr('Loading…')}</p>
  {:else if !data}
    <div class="card p-4 text-sm text-rose-300">{error}</div>
  {:else}
    {#if error}
      <div class="card mb-4 p-3 text-sm text-rose-300">{error}</div>
    {/if}

    {#if data.days.every((d) => !d.blocks.length) && !data.open_block && (data.weekly?.weeks || []).every((w) => !w.logged_hours) && !data.weekly?.adjustments_hours}
      <div class="card mb-4">
        <EmptyState
          compact
          icon="work"
          title={tr('Nothing logged yet')}
          text={tr('Press Start when you begin working and Stop when you\'re done. The hours count toward your weekly target and an overtime balance — set the target first.')}
          action={{ label: tr('Set weekly target'), onclick: openSettings }}
        />
      </div>
    {/if}

    <!-- At a glance: today (with start/stop), this week, balance -->
    <section class="card grid grid-cols-2 md:grid-cols-3">
      <div class="col-span-2 flex flex-col gap-4 border-b border-zinc-800 p-4 md:col-span-1 md:border-b-0 md:border-r md:p-5">
        <div class="flex items-center gap-2 text-[13px] {stale ? 'text-amber-300' : open ? 'text-emerald-300' : 'text-zinc-400'}">
          <span class="relative flex h-2 w-2">
            {#if open && !stale}<span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:animate-none"></span>{/if}
            <span class="relative inline-flex h-2 w-2 rounded-full {stale ? 'bg-amber-400' : open ? 'bg-emerald-400' : 'bg-zinc-600'}"></span>
          </span>
          {#if stale}
            {tr('Still running since {sinceLabel}', { sinceLabel: sinceLabel(open.start, open.day) })}
          {:else if open}
            {tr('Working since {sinceLabel}', { sinceLabel: sinceLabel(open.start, open.day) })}
          {:else}
            {tr('Not working')}
          {/if}
        </div>
        <div>
          <p class="text-4xl font-semibold tabular-nums tracking-tight text-zinc-50">{fmtDuration(todayMs)}</p>
          <p class="mt-1 text-[13px] text-zinc-500">{tr('today')}</p>
        </div>
        {#if stale}
          <p class="text-xs text-amber-200/80">{tr('Looks like work wasn\'t stopped. Set when you actually finished.')}</p>
        {/if}
        <button
          type="button"
          disabled={busy}
          onclick={toggle}
          class="mt-auto inline-flex w-full items-center justify-center rounded-xl px-5 py-3 text-[15px] font-semibold text-white transition-colors disabled:opacity-40 {stale
            ? 'bg-amber-500 hover:bg-amber-400'
            : open
              ? 'bg-rose-500 hover:bg-rose-400'
              : 'bg-emerald-500 hover:bg-emerald-400'}"
        >
          {stale ? tr('Set end time') : open ? tr('Stop work') : tr('Start work')}
        </button>
      </div>

      {#if thisWeek}
        {@const pct = Math.min(100, (thisWeekLoggedH / thisWeek.target_hours) * 100)}
        {@const left = thisWeek.target_hours - thisWeekLoggedH}
        <div class="flex min-w-0 flex-col gap-3 border-r border-zinc-800 p-4 md:gap-4 md:p-5">
          <p class="text-[13px] text-zinc-400">{tr('This week')} <span class="text-zinc-500">{tr('· Week {Number}', { Number: Number(thisWeek.week.slice(6)) })}</span></p>
          <div>
            <p class="text-2xl font-semibold tabular-nums tracking-tight text-zinc-50 md:text-4xl">{fmtH(thisWeekLoggedH)}</p>
            <p class="mt-1 text-[13px] text-zinc-500">{tr('of {date}', { date: fmtH(thisWeek.target_hours) })}</p>
          </div>
          <div class="mt-auto space-y-2">
            <div class="h-2 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin="0" aria-valuemax="100" aria-label={tr('This week\'s progress')}>
              <div class="h-full rounded-full {left <= 0 ? 'bg-emerald-400' : 'bg-indigo-400'}" style="width: {pct}%"></div>
            </div>
            <p class="text-[13px] tabular-nums {left <= 0 ? 'text-emerald-300' : 'text-zinc-300'}">
              {left <= 0 ? tr('{date} over target', { date: fmtSigned(-left) }) : tr('{date} to go', { date: fmtH(left) })}
            </p>
          </div>
        </div>
      {/if}

      {#if weekly}
        <div class="flex min-w-0 flex-col gap-3 p-4 md:gap-4 md:p-5">
          <p class="text-[13px] text-zinc-400"><span class="md:hidden">{tr('Balance')}</span><span class="hidden md:inline">{tr('Overtime balance')}</span></p>
          <div>
            <p class="text-2xl font-semibold tabular-nums tracking-tight md:text-4xl {tone(weekly.overtime_total_hours)}">{fmtSigned(weekly.overtime_total_hours)}</p>
            <p class="mt-1 text-[13px] text-zinc-500">{tr('finished weeks')}<span class="hidden md:inline">{` ${tr('since {ledgerMonthLabel}', { ledgerMonthLabel: ledgerMonthLabel(weekly.ledger_start_month) })}`}</span></p>
          </div>
          {#if weekly.adjustments_hours}
            <p class="mt-auto text-xs tabular-nums text-zinc-500">
              {tr('{date} from weeks, {date2} adjusted', { date: fmtSigned(weekly.weeks_balance_hours), date2: fmtSigned(weekly.adjustments_hours) })}
            </p>
          {/if}
        </div>
      {/if}
    </section>

    <div class="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <!-- Day log -->
      <section class="card p-2">
        <h2 class="px-3 pb-1 pt-2 text-[13px] font-semibold text-zinc-200">{tr('Days')}</h2>
        {#each dayGroups as g (g.key)}
          <div class="mt-2">
            <p class="px-3 pb-1 text-[11px] tabular-nums text-zinc-500">{g.label} <span class="text-zinc-600">{g.range}</span></p>
            {#each g.days as d (d.day)}
              {@const ms = finishedMs(d.blocks) + (open && !stale && open.day === d.day ? runningMs : 0)}
              <div class="rounded-lg {editingDay === d.day ? 'bg-zinc-800/40 ring-1 ring-zinc-800' : ''}">
                <button
                  type="button"
                  class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-zinc-800/40"
                  onclick={() => (editingDay === d.day ? closeEditor() : openEditor(d.day))}
                  aria-expanded={editingDay === d.day}
                >
                  <span class="w-[5.5rem] shrink-0 text-[13px] sm:w-28 {d.is_today ? 'font-semibold text-zinc-100' : 'text-zinc-300'}">{dayLabel(d)}</span>
                  <span class="flex min-w-0 flex-1 flex-wrap gap-1.5">
                    {#each d.blocks as b (b.id)}
                      <span class="rounded-md px-2 py-0.5 text-xs tabular-nums {b.stop ? 'bg-zinc-800 text-zinc-300' : 'bg-emerald-500/15 text-emerald-300'}">
                        {fmtTime(b.start)}–{b.stop ? fmtTime(b.stop) : tr('now')}
                      </span>
                    {:else}
                      <span class="text-xs text-zinc-600">{tr('Nothing logged yet')}</span>
                    {/each}
                  </span>
                  <span class="w-16 shrink-0 text-right text-[13px] font-medium tabular-nums text-zinc-200">{ms ? fmtDuration(ms) : ''}</span>
                </button>
                {#if editingDay === d.day}
                  {@render editor()}
                {/if}
              </div>
            {/each}
          </div>
        {/each}

        {#if editingDay && !dayGroups.some((g) => g.days.some((d) => d.day === editingDay))}
          <div class="mt-2 rounded-lg bg-zinc-800/40 ring-1 ring-zinc-800">
            <p class="px-3 pt-2.5 text-[13px] font-semibold text-zinc-100">{noon(editingDay).toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            {@render editor()}
          </div>
        {/if}

        <div class="mt-2 flex flex-wrap items-center gap-2 border-t border-zinc-800 px-3 pb-1 pt-3">
          <span class="text-xs text-zinc-500">{tr('Forgot to log a day?')}</span>
          <input type="date" class="input !w-auto !py-1 text-xs" min={oldestDay} max={data.today} bind:value={addDay} aria-label={tr('Day to add time for')} />
          <button type="button" class="btn btn-ghost !py-1 text-xs" disabled={!addDay} onclick={startAddDay}><Icon name="plus" cls="w-3.5 h-3.5" /> {tr('Add time')}</button>
        </div>
      </section>

      <!-- Weeks -->
      {#if weekly}
        <section class="card p-2">
          <h2 class="px-3 pb-1 pt-2 text-[13px] font-semibold text-zinc-200">{tr('Weeks')}</h2>
          <ul>
            {#each weekly.weeks as w (w.week)}
              {@const logged = w.current ? thisWeekLoggedH : w.logged_hours}
              {@const pct = Math.min(100, (logged / w.target_hours) * 100)}
              <li class="rounded-lg px-3 py-2.5 {w.current ? 'bg-zinc-800/30' : ''}">
                <div class="flex items-baseline gap-2">
                  <span class="text-[13px] font-medium tabular-nums text-zinc-200">{tr('Week {Number}', { Number: Number(w.week.slice(6)) })}</span>
                  <span class="text-xs text-zinc-500">{rangeLabel(w.monday, w.sunday)}</span>
                  <span class="ml-auto text-[13px] font-medium tabular-nums {w.current ? 'text-zinc-400' : logged > 0 ? tone(w.overtime_hours) : 'text-zinc-600'}">
                    {#if w.current}
                      {logged >= w.target_hours ? fmtSigned(logged - w.target_hours) : tr('{date} to go', { date: fmtH(w.target_hours - logged) })}
                    {:else if logged > 0}
                      {fmtSigned(w.overtime_hours)}
                    {:else}
                      {tr('not worked')}
                    {/if}
                  </span>
                </div>
                <div class="mt-1.5 flex items-center gap-3">
                  <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                    <div class="h-full rounded-full {logged >= w.target_hours ? 'bg-emerald-400/80' : w.current ? 'bg-indigo-400' : 'bg-rose-400/70'}" style="width: {pct}%"></div>
                  </div>
                  <span class="w-28 shrink-0 text-right text-[11px] tabular-nums text-zinc-500">{fmtH(logged)} / {fmtH(w.target_hours)}</span>
                </div>
              </li>
            {/each}
          </ul>
          <p class="px-3 pb-2 pt-1 text-[11px] leading-4 text-zinc-600">
            {tr('Overtime per week = logged − target. Weeks without any work count as zero. A block counts for the day it started on.')}
          </p>
        </section>
      {/if}
    </div>
  {/if}
</div>

{#snippet editor()}
  <div class="space-y-2 px-3 pb-3 pt-1">
    {#each draft as b, i (b.key)}
      {@const m = draftMinutes(b)}
      <div class="flex flex-wrap items-center gap-2">
        <input type="time" class="input !w-auto !py-1.5" bind:value={b.start} aria-label={tr('Start')} />
        <span class="text-sm text-zinc-500">–</span>
        {#if b.running}
          <span class="rounded-md bg-emerald-500/15 px-2 py-1.5 text-xs text-emerald-300">{tr('running')}</span>
          <button type="button" class="btn btn-ghost !py-1 text-xs" onclick={() => ((b.running = false), (b.stop = isoToTime(new Date().toISOString())))}>{tr('Set end')}</button>
        {:else}
          <input type="time" class="input !w-auto !py-1.5" bind:value={b.stop} aria-label={tr('End')} />
        {/if}
        {#if b.stop && (overnight(b) || b.extra || b.long)}
          <select class="input !w-auto !py-1.5 !text-xs text-amber-300" bind:value={b.extra} aria-label={tr('Day it ended')}>
            {#each { length: 7 - (overnight(b) ? 1 : 0) } as _, n (n)}<option value={n}>{endDayLabel(n + (overnight(b) ? 1 : 0))}</option>{/each}
          </select>
        {/if}
        <span class="ml-auto text-xs tabular-nums text-zinc-500">{m ? fmtDuration(m * 60000) : ''}</span>
        <button type="button" class="btn btn-ghost !p-1.5 hover:!text-rose-300" aria-label={tr('Remove block {n}', { n: i + 1 })} onclick={() => (draft = draft.filter((x) => x.key !== b.key))}>
          <Icon name="trash" cls="w-3.5 h-3.5" />
        </button>
      </div>
    {:else}
      <p class="text-[13px] text-zinc-500">{tr('No time logged. Saving removes the day\'s entries.')}</p>
    {/each}
    {#if editError}<p class="text-xs text-rose-400">{editError}</p>{/if}
    <div class="flex items-center gap-2 pt-1">
      <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs" onclick={addBlock}><Icon name="plus" cls="w-3.5 h-3.5" /> {tr('Add block')}</button>
      <span class="ml-auto text-xs tabular-nums text-zinc-400">{draftTotal ? fmtDuration(draftTotal * 60000) : ''}</span>
      <button type="button" class="btn btn-ghost !py-1 text-xs" onclick={closeEditor}>{tr('Cancel')}</button>
      <button type="button" class="btn btn-primary !py-1 text-xs" disabled={busy} onclick={saveDay}>{tr('Save')}</button>
    </div>
  </div>
{/snippet}

<Modal bind:open={settingsOpen} title={tr('Work settings')}>
    <div class="space-y-5">

      <section class="space-y-2">
        <h3 class="text-[13px] font-semibold text-zinc-200">{tr('Weekly target')}</h3>
        <div class="flex items-center gap-2">
          <input type="number" class="input !w-28" min="0.5" max="80" step="0.01" bind:value={target} aria-label={tr('Weekly target in hours')} />
          <span class="text-[13px] text-zinc-400">{tr('hours per week')}</span>
          <span class="ml-auto text-xs tabular-nums text-zinc-500">{parseFloat(target) > 0 ? `= ${fmtH(parseFloat(target))}` : ''}</span>
        </div>
        <label class="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" bind:checked={targetPast} class="accent-indigo-500" />
          {tr('Also apply to past weeks (recalculates their overtime)')}
        </label>
        <button class="btn btn-primary !py-1.5 text-xs" onclick={saveTarget}>{tr('Save target')}</button>
      </section>

      <section class="space-y-2 border-t border-zinc-800 pt-4">
        <h3 class="text-[13px] font-semibold text-zinc-200">{tr('Counting starts')}</h3>
        <p class="text-xs text-zinc-500">
          {tr('Weeks before this one aren\'t listed and don\'t count toward the overtime balance (nothing is deleted — move it back and they count again). Currently the week of {startLabel} ({ledgerWeek}).', { startLabel: startLabel(ledgerMonday), ledgerWeek })}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <input type="date" class="input !w-auto !py-1.5" bind:value={ledgerDate} aria-label={tr('Counting starts in the week of')} />
          <button class="btn btn-ghost !py-1.5 text-xs ring-1 ring-zinc-700" onclick={saveLedgerStart}>{tr('Save start')}</button>
        </div>
      </section>

      <section class="space-y-2 border-t border-zinc-800 pt-4">
        <h3 class="text-[13px] font-semibold text-zinc-200">{tr('Month adjustments')}</h3>
        <p class="text-xs text-zinc-500">{tr('Hours worked but not logged (or logged by mistake). They count toward the overtime balance.')}</p>
        {#each adjustments as a (a.month)}
          <div class="flex items-center gap-2 text-[13px] tabular-nums {a.counted ? 'text-zinc-300' : 'text-zinc-600'}">
            <span class="flex-1">{monthLabel(a.month)}</span>
            <span class={a.counted ? tone(a.hours) : ''}>{fmtSigned(a.hours)}</span>
            {#if !a.counted}<span class="text-[11px]">{tr('before {part}, not counted', { part: ledgerMonth ? monthLabel(ledgerMonth) : tr('the start') })}</span>{/if}
            <button type="button" class="btn btn-ghost !p-1.5 hover:!text-rose-300" aria-label={tr('Remove {monthLabel}', { monthLabel: monthLabel(a.month) })} onclick={() => saveAdjustment(a.month, 0)}>
              <Icon name="trash" cls="w-3.5 h-3.5" />
            </button>
          </div>
        {/each}
        <div class="flex flex-wrap items-center gap-2">
          <input type="month" class="input !w-auto !py-1.5" min={ledgerMonth} bind:value={adjMonth} aria-label={tr('Month')} />
          <input type="number" class="input !w-24 !py-1.5" step="0.25" placeholder="+2.5" bind:value={adjHours} aria-label={tr('Hours')} />
          <span class="text-xs text-zinc-500">h</span>
          <button class="btn btn-ghost !py-1.5 text-xs ring-1 ring-zinc-700" onclick={addAdjustment}>{tr('Add')}</button>
        </div>
      </section>

      {#if settingsMsg}<p class="text-xs {settingsMsg.error ? 'text-rose-400' : 'text-emerald-400'}" role="status">{settingsMsg.text}</p>{/if}

      <section class="space-y-2 border-t border-zinc-800 pt-4">
        <h3 class="text-[13px] font-semibold text-zinc-200">{tr('Reset')}</h3>
        <p class="text-xs text-zinc-500">{tr('Deletes all logged times and the weekly overtime history. The target and month adjustments stay.')}</p>
        <button class="btn btn-ghost !py-1.5 text-xs !text-rose-400 ring-1 ring-rose-500/30 hover:!text-rose-300" onclick={resetAll}>{tr('Delete all work logs')}</button>
      </section>
    </div>
</Modal>
