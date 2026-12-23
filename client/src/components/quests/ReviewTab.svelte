<script>
  // Review tab: the week in numbers. Three figures on top (time on quests
  // against the target, daily average, quests vs other), the week's days as
  // columns, hours per quest, the split between quest work and other time,
  // the recent weeks as columns with a 3-week average, and below: tasks done,
  // tasks that kept moving, routines. Read-only — the reflection form and
  // the "coming up" list were taken out (saved reviews stay in the database).
  import { onRefresh } from '../../lib/refresh.js';
  import { reviewOpened } from '../../lib/reviewNudge.svelte.js';
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';
  import { addDays, isoDate, isoWeek, todayIso, WEEKDAYS, taskTitle } from '../../lib/util.js';
  import { loadQuests, questById, fmtHours } from '../../lib/quests.svelte.js';

  const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7));
  const RECENT_WEEKS = 8;
  // Opening Review settles this week's Sunday nudge (lib/reviewNudge).
  reviewOpened();

  let monday = $state(startOfWeek(new Date()));
  let data = $state(null);

  const week = $derived(isoDate(monday));
  const isThisWeek = $derived(week === isoDate(startOfWeek(new Date())));

  async function load() {
    const from = monday.toISOString();
    const to = addDays(monday, 7).toISOString();
    try {
      const [r] = await Promise.all([
        api.get(`/api/quests/review?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&week=${week}&today=${todayIso()}`),
        loadQuests(),
      ]);
      data = r;
    } catch {
      /* offline */
    }
  }
  $effect(() => {
    week;
    load();
  });
  $effect(() => onRefresh(load));

  const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const fmtShort = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const weekRange = (d) => `${fmtShort(d)} – ${fmtShort(addDays(d, 6))}`;

  // ---- the figures ----
  const questSecs = $derived(data ? data.total_seconds - data.other_seconds : 0);
  // Days of this week so far (today included); a past week has 7.
  const daysSoFar = $derived(isThisWeek ? ((new Date().getDay() + 6) % 7) + 1 : 7);
  const dailyAvg = $derived(questSecs / daysSoFar);
  const questShare = $derived(data && data.total_seconds ? Math.round((questSecs / data.total_seconds) * 100) : null);

  // ---- per day ----
  const todayIdx = $derived(isThisWeek ? (new Date().getDay() + 6) % 7 : -1);
  const perDay = $derived(data ? data.daily_quest || data.daily : []);
  const maxDay = $derived(Math.max(3600, ...perDay));

  // ---- recent weeks + rolling 3-week average ----
  const recent = $derived.by(() => {
    if (!data) return [];
    const tr = data.trend;
    return tr.slice(-RECENT_WEEKS).map((w, j) => {
      const i = tr.length - Math.min(RECENT_WEEKS, tr.length) + j;
      const win = tr.slice(Math.max(0, i - 2), i + 1);
      return { from: new Date(w.from), secs: w.quest_seconds, avg: win.reduce((n, x) => n + x.quest_seconds, 0) / win.length, current: i === tr.length - 1 };
    });
  });
  const maxWeek = $derived(Math.max(3600, ...recent.map((w) => Math.max(w.secs, w.avg))));
  const avgNow = $derived(recent.length ? recent[recent.length - 1].avg : 0);
  const PLOT = 150; // px, height of the bars area
  // The average line, in the same units as the bars: x = column centre (%), y = px from the top.
  const avgPoints = $derived(recent.map((w, i) => ({ x: ((i + 0.5) / recent.length) * 100, y: PLOT - (w.avg / maxWeek) * PLOT })));

  const weekLabel = $derived(`Week ${isoWeek(monday)} · ${weekRange(monday)}`);
</script>

<div class="flex flex-wrap items-end justify-between gap-3">
  <div>
    <h2 class="text-xl font-semibold tracking-tight text-zinc-100">Weekly review</h2>
    <p class="mt-0.5 text-sm text-zinc-500">Where your time went this week, and how it compares.</p>
  </div>
  <div class="flex items-center gap-1">
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Previous week" onclick={() => (monday = addDays(monday, -7))}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
    <span class="min-w-32 text-center text-sm text-zinc-300" title={weekLabel}>{weekRange(monday)}</span>
    <button type="button" class="btn btn-ghost !p-1.5" aria-label="Next week" disabled={isThisWeek} onclick={() => (monday = addDays(monday, 7))}><Icon name="chevronRight" cls="w-4 h-4" /></button>
    <button type="button" class="btn btn-ghost ml-1 !px-2.5 !py-1 text-xs ring-1 ring-zinc-800 disabled:opacity-40" disabled={isThisWeek} onclick={() => (monday = startOfWeek(new Date()))}>
      <Icon name="calendar" cls="w-3.5 h-3.5" /> This week
    </button>
  </div>
</div>

{#if data}
  <!-- the three figures -->
  <div class="mt-4 grid gap-3 sm:grid-cols-3">
    <section class="card p-4">
      <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Time on quests</h2>
      <p class="mt-2 tabular-nums">
        <span class="text-3xl font-semibold tracking-tight text-indigo-300">{fmtHours(questSecs)}</span>
        {#if data.target_seconds}<span class="text-sm text-zinc-500"> / {fmtHours(data.target_seconds)}</span>{/if}
      </p>
      <p class="mt-1 text-xs text-zinc-500">{data.target_seconds ? `${pct(questSecs, data.target_seconds)}% of the weekly targets` : 'No weekly targets set'}</p>
    </section>
    <section class="card p-4">
      <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Daily average</h2>
      <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-zinc-100">{fmtHours(dailyAvg)}</p>
      <p class="mt-1 text-xs text-zinc-500">on quests, over {daysSoFar} day{daysSoFar === 1 ? '' : 's'}</p>
    </section>
    <section class="card p-4">
      <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Quest work</h2>
      <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-zinc-100">{questShare ?? '–'}<span class="text-base text-zinc-500">{questShare != null ? ' %' : ''}</span></p>
      <p class="mt-1 text-xs text-zinc-500">of all tracked time{data.other_seconds ? ` · other ${fmtHours(data.other_seconds)}` : ''}</p>
    </section>
  </div>

  <!-- On course (Direction): did the week serve your goals? -->
  {#if data.coherence}
    {@const c = data.coherence}
    {@const all = c.goal_seconds + c.area_seconds + c.unlinked_seconds}
    {@const share = all ? Math.round((c.goal_seconds / all) * 100) : null}
    <section class="card mt-3 p-4">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">On course</h2>
        <a href="#/quests/direction" class="text-xs text-zinc-500 hover:text-zinc-300">Direction →</a>
      </div>
      {#if all}
        <p class="mt-2 text-sm text-zinc-300"><span class="text-2xl font-semibold tabular-nums text-indigo-300">{share}%</span> of your quest time served a goal</p>
        <div class="mt-2 flex h-2 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true">
          <div class="h-full bg-indigo-400" style="width: {(c.goal_seconds / all) * 100}%"></div>
          <div class="h-full bg-indigo-400/35" style="width: {(c.area_seconds / all) * 100}%"></div>
          <div class="h-full bg-zinc-600" style="width: {(c.unlinked_seconds / all) * 100}%"></div>
        </div>
        <p class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-500">
          <span class="flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-indigo-400"></span>A goal · {fmtHours(c.goal_seconds)}</span>
          <span class="flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-indigo-400/35"></span>An area only · {fmtHours(c.area_seconds)}</span>
          <span class="flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-zinc-600"></span>Not linked · {fmtHours(c.unlinked_seconds)}</span>
        </p>
      {:else}
        <p class="mt-2 text-sm text-zinc-500">No quest time this week yet.</p>
      {/if}
      {#if c.no_path.length || c.quiet.length || c.unlinked_quests}
        <ul class="mt-3 flex flex-col gap-1.5 border-t border-zinc-800/70 pt-3 text-[13px]">
          {#if c.no_path.length}
            <li class="text-zinc-300"><span class="text-amber-300">No path yet:</span> {c.no_path.map((g) => g.title).join(', ')} <span class="text-zinc-500">— break {c.no_path.length === 1 ? 'it' : 'them'} down into a quest.</span></li>
          {/if}
          {#if c.quiet.length}
            <li class="text-zinc-300"><span class="text-amber-300">Quiet for {c.quiet_weeks} weeks:</span> {c.quiet.map((g) => g.title).join(', ')}</li>
          {/if}
          {#if c.unlinked_quests}
            <li class="text-zinc-400">{c.unlinked_quests} quest{c.unlinked_quests === 1 ? '' : 's'} not linked to a goal or area.</li>
          {/if}
        </ul>
      {:else if all}
        <p class="mt-3 border-t border-zinc-800/70 pt-3 text-[13px] text-emerald-300/90">Every goal has a path and got time recently.</p>
      {/if}
    </section>
  {/if}

  <div class="mt-3 grid gap-3 lg:grid-cols-5">
    <!-- per day -->
    <section class="card p-4 lg:col-span-3">
      <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Quest hours per day</h2>
      <div class="mt-4 grid grid-cols-7 gap-2" aria-label="Quest hours per day">
        {#each perDay as secs, i (i)}
          {@const future = isThisWeek && i > todayIdx}
          <div class="flex flex-col items-center" title="{WEEKDAYS[i]}: {fmtHours(secs)}">
            <span class="text-[11px] tabular-nums {i === todayIdx ? 'text-indigo-300' : 'text-zinc-500'}">{future ? '' : fmtHours(secs)}</span>
            <div class="mt-1.5 flex w-full items-end justify-center" style="height: 140px">
              {#if secs > 0}
                <div class="w-full max-w-10 rounded-t-md {i === todayIdx ? 'bg-indigo-400' : 'bg-indigo-500/45'}" style="height: {Math.max(4, (secs / maxDay) * 140)}px"></div>
              {:else}
                <div class="h-[3px] w-full max-w-10 rounded-full bg-zinc-800"></div>
              {/if}
            </div>
            <span class="mt-2 text-[11px] {i === todayIdx ? 'font-semibold text-indigo-300' : 'text-zinc-500'}">{WEEKDAYS[i]}</span>
          </div>
        {/each}
      </div>
    </section>

    <div class="flex flex-col gap-3 lg:col-span-2">
      <!-- by area (Direction): only once there are areas -->
      {#if data.areas?.length}
        {@const maxArea = Math.max(1, ...data.areas.map((a) => a.seconds), data.unlinked_seconds || 0)}
        <section class="card p-4">
          <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Time by area</h2>
          <ul class="mt-3 flex flex-col gap-2.5">
            {#each data.areas as a (a.id)}
              {@const goals = data.goals.filter((g) => g.area_id === a.id && g.seconds > 0)}
              <li>
                <div class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-xs">
                  <span class="flex min-w-0 items-center gap-1.5 text-zinc-200"><span class="h-2 w-2 shrink-0 rounded-full" style="background: {a.color}"></span><span class="truncate">{a.icon ? `${a.icon} ` : ''}{a.title}</span></span>
                  <div class="h-1.5 overflow-hidden rounded-full bg-zinc-800"><div class="h-full rounded-full" style="width: {(a.seconds / maxArea) * 100}%; background: {a.color}"></div></div>
                  <span class="tabular-nums {a.seconds ? 'text-zinc-300' : 'text-zinc-600'}">{fmtHours(a.seconds)}</span>
                </div>
                {#each goals as g (g.id)}
                  <div class="mt-1 flex items-center justify-between gap-3 pl-3.5 text-[11px] text-zinc-500">
                    <span class="truncate">↳ {g.title}</span><span class="tabular-nums">{fmtHours(g.seconds)}</span>
                  </div>
                {/each}
              </li>
            {/each}
            {#if data.unlinked_seconds}
              <li class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-xs">
                <span class="truncate text-zinc-500">Not in an area</span>
                <div class="h-1.5 overflow-hidden rounded-full bg-zinc-800"><div class="h-full rounded-full bg-zinc-600" style="width: {(data.unlinked_seconds / maxArea) * 100}%"></div></div>
                <span class="tabular-nums text-zinc-500">{fmtHours(data.unlinked_seconds)}</span>
              </li>
            {/if}
          </ul>
        </section>
      {/if}

      <!-- hours by quest -->
      <section class="card p-4">
        <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Hours by quest</h2>
        {#if data.quests.length}
          <ul class="mt-3 flex flex-col gap-2.5">
            {#each data.quests as q (q.id)}
              <li class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-xs">
                <span class="flex min-w-0 items-center gap-1.5 text-zinc-300"><span class="h-2 w-2 shrink-0 rounded-full" style="background: {q.color}"></span><span class="truncate">{q.icon ? `${q.icon} ` : ''}{q.title}</span></span>
                <div class="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                  <div class="h-full rounded-full" style="width: {q.target_seconds ? pct(q.seconds, q.target_seconds) : pct(q.seconds, Math.max(...data.quests.map((x) => x.seconds), 1))}%; background: {q.color}"></div>
                </div>
                <span class="tabular-nums text-zinc-400" title={q.routines ? `Routines: ${q.routines.done}/${q.routines.due}` : ''}>{fmtHours(q.seconds)}{q.target_seconds ? ` / ${fmtHours(q.target_seconds)}` : ''}</span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="mt-3 text-sm text-zinc-500">No quests yet.</p>
        {/if}
      </section>

      <!-- quest work vs other -->
      <section class="card p-4">
        <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Quest work vs other</h2>
        <div class="mt-3 flex h-3 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true">
          {#if data.total_seconds}
            <div class="h-full bg-indigo-400" style="width: {(questSecs / data.total_seconds) * 100}%"></div>
            <div class="h-full bg-zinc-600" style="width: {(data.other_seconds / data.total_seconds) * 100}%"></div>
          {/if}
        </div>
        <p class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
          <span class="flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-indigo-400"></span>Quest work · {fmtHours(questSecs)}</span>
          <span class="flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-zinc-600"></span>Other · {fmtHours(data.other_seconds)}</span>
        </p>
      </section>
    </div>
  </div>

  <!-- recent weeks -->
  <section class="card mt-3 p-4">
    <div class="flex items-start justify-between gap-3">
      <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Quest hours · recent weeks</h2>
      <div class="text-right">
        <p class="flex items-center justify-end gap-1.5 text-[11px] text-zinc-500"><span class="inline-block w-4 border-t-2 border-dashed border-zinc-300"></span>3-week average</p>
        <p class="tabular-nums"><span class="text-2xl font-semibold text-indigo-300">{fmtHours(avgNow)}</span><span class="text-xs text-zinc-500"> /week</span></p>
      </div>
    </div>
    <div class="relative mt-3" aria-label="Quest hours per week">
      <div class="grid" style="grid-template-columns: repeat({recent.length}, minmax(0, 1fr)); height: {PLOT}px">
        {#each recent as w (w.from.getTime())}
          <div class="flex items-end justify-center border-b border-zinc-800 px-1.5">
            {#if w.secs > 0}<div class="w-full max-w-12 rounded-t-md {w.current ? 'bg-indigo-400' : 'bg-indigo-500/45'}" style="height: {Math.max(4, (w.secs / maxWeek) * PLOT)}px"></div>{/if}
          </div>
        {/each}
      </div>
      <!-- the average: a dashed line through each week's 3-week mean -->
      <svg class="pointer-events-none absolute inset-x-0 top-0 w-full overflow-visible" style="height: {PLOT}px" viewBox="0 0 100 {PLOT}" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={avgPoints.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#d4d4d8" stroke-width="2" stroke-dasharray="5 5" vector-effect="non-scaling-stroke" />
      </svg>
      {#each avgPoints as p, i (i)}
        <span class="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-zinc-200 bg-zinc-900" style="left: {p.x}%; top: {p.y}px" title="3-week average: {fmtHours(recent[i].avg)}"></span>
      {/each}
      <div class="mt-2 grid" style="grid-template-columns: repeat({recent.length}, minmax(0, 1fr))">
        {#each recent as w (w.from.getTime())}
          <div class="flex flex-col items-center text-center">
            <span class="text-[11px] tabular-nums text-zinc-300">{fmtHours(w.secs)}</span>
            <span class="hidden text-[10.5px] text-zinc-500 sm:block">{weekRange(w.from)}</span>
            <span class="text-[10.5px] text-zinc-500 sm:hidden">{fmtShort(w.from)}</span>
            {#if w.current}<span class="text-[10.5px] text-indigo-300">so far</span>{/if}
          </div>
        {/each}
      </div>
    </div>
  </section>

  <div class="mt-3 grid gap-3 lg:grid-cols-3">
    <!-- tasks -->
    <section class="card p-4">
      <h2 class="text-sm font-semibold text-zinc-200">Done this week <span class="ml-1 text-zinc-500 tabular-nums">{data.tasks_done.length}</span></h2>
      {#if data.tasks_done.length}
        <ul class="mt-2 flex max-h-48 flex-col gap-1 overflow-y-auto">
          {#each data.tasks_done as t (t.id)}
            {@const q = questById(t.quest_id)}
            <li class="flex items-center gap-2 text-xs text-zinc-400">
              <Icon name="check" cls="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span class="truncate">{taskTitle(t)}</span>
              {#if q}<span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {q.color}" title={q.title}></span>{/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="mt-2 text-xs text-zinc-500">Nothing finished yet.</p>
      {/if}
    </section>
    <section class="card p-4">
      <h2 class="text-sm font-semibold text-zinc-200">Kept moving</h2>
      {#if data.pushed_back.length}
        <p class="mt-1 text-[11px] text-zinc-500">Open tasks you pushed to a later day more than once. Split them up, give them a quest — or drop them?</p>
        <ul class="mt-2 flex flex-col gap-1">
          {#each data.pushed_back as t (t.id)}
            <li class="flex items-center justify-between gap-2 text-xs text-zinc-300">
              <span class="truncate">{taskTitle(t)}</span><span class="shrink-0 tabular-nums text-amber-300">moved {t.moved_count}×</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="mt-2 text-xs text-zinc-500">Nothing kept getting pushed back. 👍</p>
      {/if}
    </section>

    <section class="card p-4">
      <h2 class="text-sm font-semibold text-zinc-200">Routines</h2>
      {#if data.routines && data.routines.due}
        <p class="mt-1 text-2xl font-semibold tabular-nums text-zinc-100">{pct(data.routines.done, data.routines.due)}%</p>
        <p class="text-[11px] text-zinc-500">{data.routines.done} of {data.routines.due} check-ins</p>
        <ul class="mt-2 flex flex-col gap-1">
          {#each data.routines.rows as r (r.id)}
            {@const rq = questById(r.quest_id)}
            <li class="flex justify-between gap-2 text-xs text-zinc-400">
              <span class="flex min-w-0 items-center gap-1.5">
                <span class="truncate">{r.name}</span>
                {#if rq}<span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {rq.color}" title="Quest: {rq.title}"></span>{/if}
              </span>
              <span class="tabular-nums">{r.done}/{r.due}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="mt-2 text-xs text-zinc-500">No routines this week.</p>
      {/if}
    </section>

  </div>
{:else}
  <p class="py-8 text-center text-sm text-zinc-600">Loading…</p>
{/if}
