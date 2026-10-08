<script>
  import { api } from '../lib/api.js';
  import { fmtTime, fmtDuration, relDay } from '../lib/util.js';
  import Icon from '../components/Icon.svelte';

  let days = $state([]);
  let month = $state(null);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state(null);
  let expanded = $state(false);

  // Monthly target settings
  let targetHpd = $state('');
  let targetDpw = $state('');
  let targetSaved = $state(false);
  let targetErr = $state(null);

  // Manual month adjustments (e.g. partially logged overtime)
  let adjustments = $state([]);
  let adjMonth = $state('');
  let adjHours = $state('');
  let adjSaved = $state(false);
  let adjErr = $state(null);

  const DEFAULT_VISIBLE = 7;
  const visibleDays = $derived(expanded ? days : days.slice(0, DEFAULT_VISIBLE));
  const hiddenCount = $derived(days.length - DEFAULT_VISIBLE);

  // Manual editing of a single day
  let editingDay = $state(null);
  let draft = $state([]);
  let draftSeq = 0;

  async function load() {
    try {
      const [data, cfg, adj] = await Promise.all([
        api.get('/api/work'),
        api.get('/api/work/settings'),
        api.get('/api/work/adjustments'),
      ]);
      days = data.days;
      month = data.month;
      targetHpd = String(cfg.hours_per_day);
      targetDpw = String(cfg.days_per_week);
      adjustments = adj.adjustments;
      if (!adjMonth) adjMonth = month.month;
      targetErr = null;
      adjErr = null;
      error = null;
    } catch (e) {
      error = e.message;
    } finally {
      loading = false;
    }
  }
  load();

  const monthLabel = $derived(
    month ? new Date(`${month.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : ''
  );

  const today = $derived(days.find((d) => d.is_today) || { day: '', is_today: true, blocks: [], working: false });
  const openBlock = $derived(today.blocks.find((b) => b.stop === null) || null);
  const working = $derived(!!openBlock);
  const activeStart = $derived(openBlock ? openBlock.start : null);

  /** Sum of the finished blocks of a day (an open block has no known end, so it is not counted). */
  function dayTotal(day) {
    return day.blocks.reduce((sum, b) => (b.stop ? sum + (new Date(b.stop) - new Date(b.start)) : sum), 0);
  }

  // --- time <-> iso helpers (client local timezone) ---
  const pad = (n) => String(n).padStart(2, '0');
  function isoToTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function timeToIso(dayIso, hhmm) {
    if (!hhmm) return null;
    const [y, m, d] = dayIso.split('-').map(Number);
    const [hh, mm] = hhmm.split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
  }

  // --- start / stop ---
  async function toggle() {
    if (busy) return;
    busy = true;
    try {
      if (working) await api.post('/api/work/stop');
      else await api.post('/api/work/start');
      await load();
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }

  // --- reset all logged days ---
  async function resetWeek() {
    if (busy) return;
    if (!confirm('Clear all work logs for the past 4 weeks? This cannot be undone.')) return;
    busy = true;
    try {
      await api.del('/api/work');
      editingDay = null;
      draft = [];
      await load();
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }

  // --- monthly target settings ---
  async function saveTarget() {
    if (busy) return;
    const hpd = parseFloat(targetHpd);
    const dpw = parseFloat(targetDpw);
    if (!Number.isFinite(hpd) || hpd <= 0 || !Number.isFinite(dpw) || dpw <= 0) {
      targetErr = 'Both values must be positive numbers.';
      return;
    }
    busy = true;
    targetErr = null;
    try {
      await api.patch('/api/work/settings', { hours_per_day: hpd, days_per_week: dpw });
      targetSaved = true;
      setTimeout(() => (targetSaved = false), 2000);
      await load();
    } catch (e) {
      targetErr = e.message;
    } finally {
      busy = false;
    }
  }

  // --- manual month adjustments ---
  async function saveAdjustment() {
    if (busy) return;
    const hours = adjHours === '' || adjHours === null ? null : parseFloat(adjHours);
    if (hours !== null && (!Number.isFinite(hours) || Math.abs(hours) > 200)) {
      adjErr = 'Hours must be a number between -200 and 200 (or empty to remove).';
      return;
    }
    busy = true;
    adjErr = null;
    try {
      await api.put('/api/work/adjustments', { month: adjMonth, hours: hours === null ? 0 : hours });
      adjSaved = true;
      setTimeout(() => (adjSaved = false), 2000);
      await load();
    } catch (e) {
      adjErr = e.message;
    } finally {
      busy = false;
    }
  }

  async function removeAdjustment(m) {
    if (busy) return;
    busy = true;
    adjErr = null;
    try {
      await api.put('/api/work/adjustments', { month: m, hours: 0 });
      await load();
    } catch (e) {
      adjErr = e.message;
    } finally {
      busy = false;
    }
  }

  /** +2.5h / -1h 30m style signed difference */
  function fmtDiff(hours) {
    const sign = hours > 0 ? '+' : hours < 0 ? '−' : '';
    return `${sign}${fmtDuration(Math.abs(hours) * 3600000)}`;
  }

  // --- day editor ---
  function toggleEditor(d) {
    if (editingDay === d.day) {
      editingDay = null;
      draft = [];
    } else {
      editingDay = d.day;
      draft = d.blocks.map((b) => ({ key: ++draftSeq, start: isoToTime(b.start), stop: isoToTime(b.stop) }));
    }
  }

  function addBlock() {
    draft = [...draft, { key: ++draftSeq, start: '09:00', stop: '17:00' }];
  }

  function removeBlock(key) {
    draft = draft.filter((b) => b.key !== key);
  }

  async function saveDay() {
    if (busy) return;
    const blocks = draft
      .filter((b) => b.start)
      .map((b) => ({ start: timeToIso(editingDay, b.start), stop: b.stop ? timeToIso(editingDay, b.stop) : null }));
    busy = true;
    try {
      await api.put('/api/work/day', { day: editingDay, blocks });
      editingDay = null;
      draft = [];
      await load();
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="max-w-2xl">
  <header class="flex items-start justify-between gap-3 mb-6">
    <div>
      <h1 class="text-xl font-semibold text-zinc-100">Work</h1>
      <p class="mt-1 text-sm text-zinc-500">Tap when you start and stop — timestamps are kept for 4 weeks.</p>
    </div>
    <button
      type="button"
      class="btn btn-ghost shrink-0"
      disabled={busy || !days.some((d) => d.blocks.length)}
      onclick={resetWeek}
    >
      <Icon name="trash" cls="w-4 h-4" /> Reset
    </button>
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
    <div class="space-y-5">
      {#if error}
        <div class="card p-4 text-sm text-rose-300">{error}</div>
      {/if}

      <!-- Hero: current state + start/stop -->
      <div class="card p-5">
        <div class="flex items-center justify-between gap-4">
          <div class="min-w-0">
            <p class="text-sm text-zinc-400">
              {#if activeStart}
                Working since {fmtTime(activeStart)}
              {:else}
                Not working
              {/if}
            </p>
            <p class="text-2xl font-semibold text-zinc-100 mt-1 tabular-nums">{fmtDuration(dayTotal(today))} today</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onclick={toggle}
            class="inline-flex items-center justify-center rounded-xl px-5 py-3 text-base font-semibold text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed {working
              ? 'bg-rose-500 hover:bg-rose-400'
              : 'bg-emerald-500 hover:bg-emerald-400'}"
          >
            {working ? 'Stop work' : 'Start work'}
          </button>
        </div>
      </div>

      <!-- Monthly summary: worked vs. target -->
      {#if month}
        <div class="card p-5">
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-sm font-semibold text-zinc-200">{monthLabel}</h2>
            <span
              class="text-xs font-medium tabular-nums px-2 py-1 rounded-full
                {month.pace_diff_hours > 0.005
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : month.pace_diff_hours < -0.005
                    ? 'bg-rose-500/15 text-rose-300'
                    : 'bg-zinc-500/15 text-zinc-300'}"
            >
              {month.pace_diff_hours > 0.005
                ? `${fmtDiff(month.pace_diff_hours)} ahead of pace`
                : month.pace_diff_hours < -0.005
                  ? `${fmtDiff(month.pace_diff_hours)} behind pace`
                  : 'on pace'}
            </span>
          </div>

          <div class="mt-3 grid grid-cols-3 gap-3 text-center">
            <div class="rounded-lg bg-zinc-950/60 p-3">
              <div class="text-[11px] text-zinc-500">Target</div>
              <div class="mt-1 text-lg font-semibold text-zinc-100 tabular-nums">{month.target_hours}h</div>
            </div>
            <div class="rounded-lg bg-zinc-950/60 p-3">
              <div class="text-[11px] text-zinc-500">Worked so far</div>
              <div class="mt-1 text-lg font-semibold text-zinc-100 tabular-nums">{month.worked_hours}h</div>
            </div>
            <div class="rounded-lg bg-zinc-950/60 p-3">
              <div class="text-[11px] text-zinc-500">
                {month.pace_diff_hours >= 0 ? 'Overtime' : 'Under'} vs. pace
              </div>
              <div
                class="mt-1 text-lg font-semibold tabular-nums
                  {month.pace_diff_hours > 0.005
                    ? 'text-emerald-300'
                    : month.pace_diff_hours < -0.005
                      ? 'text-rose-300'
                      : 'text-zinc-100'}"
              >
                {fmtDiff(month.pace_diff_hours)}
              </div>
            </div>
          </div>

          {#if Math.abs(month.carryover_hours) > 0.005}
            <p class="mt-2 text-[11px] text-zinc-500 tabular-nums">
              Includes {fmtDiff(month.carryover_hours)} carried over from last month.
            </p>
          {/if}

          <p class="mt-3 text-[11px] text-zinc-600 leading-4">
            Target = h/day × days/week × 4.4 weeks (your monthly quota). Pace is the quota scaled to the
            days elapsed this month ({month.prorated_hours}h so far). At month end this becomes the final
            overtime/under verdict, which carries into the next month.
          </p>

          <div class="mt-4 border-t border-zinc-800/60 pt-3 space-y-3">
            <div class="flex flex-wrap items-center gap-2">
              <label class="text-xs text-zinc-400 flex items-center gap-1.5">
                <input
                  type="number"
                  class="input w-20"
                  min="0.5"
                  max="24"
                  step="0.1"
                  bind:value={targetHpd}
                  aria-label="hours per day"
                />
                h/day
              </label>
              <label class="text-xs text-zinc-400 flex items-center gap-1.5">
                <input
                  type="number"
                  class="input w-20"
                  min="0.5"
                  max="7"
                  step="0.5"
                  bind:value={targetDpw}
                  aria-label="days per week"
                />
                days/week
              </label>
              <button type="button" class="btn btn-primary text-xs" disabled={busy} onclick={saveTarget}>
                Save target
              </button>
              {#if targetSaved}
                <span class="text-xs text-emerald-400">Saved.</span>
              {/if}
            </div>
            {#if targetErr}
              <p class="text-xs text-rose-400">{targetErr}</p>
            {/if}
          </div>

          <div class="mt-3 border-t border-zinc-800/60 pt-3">
            <p class="text-[11px] text-zinc-500 mb-2">
              Adjust hours for a month (e.g. overtime that wasn't logged). Carries into the pace.
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <input
                type="month"
                class="input w-36"
                bind:value={adjMonth}
                aria-label="month to adjust"
              />
              <input
                type="number"
                class="input w-24"
                step="0.1"
                placeholder="+2.5 / -1"
                bind:value={adjHours}
                aria-label="adjustment hours"
              />
              <span class="text-xs text-zinc-500">h</span>
              <button type="button" class="btn btn-primary text-xs" disabled={busy || !adjMonth} onclick={saveAdjustment}>
                Save
              </button>
              {#if adjSaved}
                <span class="text-xs text-emerald-400">Saved.</span>
              {/if}
            </div>
            {#if adjErr}
              <p class="mt-2 text-xs text-rose-400">{adjErr}</p>
            {/if}
            {#if adjustments.length}
              <ul class="mt-2 space-y-1">
                {#each adjustments as a (a.month)}
                  <li class="flex items-center gap-2 text-xs text-zinc-400 tabular-nums">
                    <span class="w-20">{a.month}</span>
                    <span class="flex-1">{fmtDiff(a.hours)}</span>
                    <button
                      type="button"
                      class="btn btn-ghost px-1.5 py-0.5 text-[11px]"
                      aria-label="Remove adjustment"
                      disabled={busy}
                      onclick={() => removeAdjustment(a.month)}
                    >
                      <Icon name="trash" cls="w-3 h-3" />
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        </div>
      {/if}

      <!-- Day log: every day is clickable to edit its timestamps -->
      <section class="card divide-y divide-zinc-800/60">
        {#each visibleDays as d (d.day)}
          <div>
            <button
              type="button"
              class="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-zinc-800/30 transition-colors cursor-pointer"
              onclick={() => toggleEditor(d)}
            >
              <span class="text-sm shrink-0 w-24 {d.is_today ? 'text-zinc-100 font-medium' : 'text-zinc-300'}">
                {d.is_today ? 'Today' : relDay(d.day)}
              </span>
              <span class="text-sm tabular-nums text-zinc-300 flex-1 min-w-0 truncate">
                {#if d.blocks.length}
                  {d.blocks.map((b) => `${fmtTime(b.start)}–${b.stop ? fmtTime(b.stop) : '…'}`).join('   ')}
                {:else}
                  <span class="text-zinc-600">no work logged</span>
                {/if}
              </span>
              <span class="text-xs text-zinc-500 tabular-nums w-16 shrink-0 text-right">
                {dayTotal(d) ? fmtDuration(dayTotal(d)) : ''}
              </span>
              <Icon
                name="chevronRight"
                cls="w-4 h-4 shrink-0 text-zinc-600 transition-transform {editingDay === d.day ? 'rotate-90' : ''}"
              />
            </button>

            {#if editingDay === d.day}
              <div class="px-4 pb-4 pt-1 space-y-2">
                {#if draft.length}
                  {#each draft as b (b.key)}
                    <div class="flex items-center gap-2">
                      <input type="time" class="input" bind:value={b.start} aria-label="start time" />
                      <span class="text-zinc-500 text-sm">–</span>
                      <input type="time" class="input" bind:value={b.stop} aria-label="stop time" />
                      <button
                        type="button"
                        class="btn btn-danger px-1.5"
                        aria-label="Remove block"
                        onclick={() => removeBlock(b.key)}
                      >
                        <Icon name="trash" cls="w-3.5 h-3.5" />
                      </button>
                    </div>
                  {/each}
                {:else}
                  <p class="text-sm text-zinc-600">No blocks — add one below.</p>
                {/if}

                <div class="flex items-center gap-2 pt-1">
                  <button type="button" class="btn btn-ghost text-xs" onclick={addBlock}>
                    <Icon name="plus" cls="w-3.5 h-3.5" /> Add block
                  </button>
                  <span class="flex-1"></span>
                  <button type="button" class="btn btn-ghost text-xs" onclick={() => toggleEditor(d)}>Cancel</button>
                  <button type="button" class="btn btn-primary text-xs" disabled={busy} onclick={saveDay}>Save</button>
                </div>
              </div>
            {/if}
          </div>
        {/each}

        {#if hiddenCount > 0}
          <button
            type="button"
            class="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm text-zinc-400 hover:bg-zinc-800/30 hover:text-zinc-200 transition-colors cursor-pointer"
            onclick={() => (expanded = !expanded)}
          >
            <Icon name="chevronRight" cls="w-4 h-4 transition-transform {expanded ? 'rotate-90' : ''}" />
            {expanded ? 'Hide earlier days' : `Show earlier days (${hiddenCount})`}
          </button>
        {/if}
      </section>
    </div>
  {/if}
</div>
