<script>
  // Review tab: one week, as a Summary or as its Time log (LogTab; `?view=log`).
  // The Summary has the time on quests and the routines done, each with its days,
  // both per quest, and the finished tasks; "More details" (remembered on this
  // device) adds the recent weeks, the areas and tasks that kept moving.
  // Read-only. How routines are counted: server/src/modules/routines/stats.js.
  import { loc, tr } from '../../i18n/index.js';
  import { onRefresh } from '../../lib/refresh.js';
  import { reviewOpened } from '../../lib/reviewNudge.svelte.js';
  import Icon from '../Icon.svelte';
  import LogTab from './LogTab.svelte';
  import RoutineDialog from '../RoutineDialog.svelte';
  import { api } from '../../lib/api.js';
  import { addDays, isoDate, isoWeek, todayIso, WEEKDAYS, taskTitle } from '../../lib/util.js';
  import { loadQuests, questById, fmtHours } from '../../lib/quests.svelte.js';

  const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7));
  const RECENT_WEEKS = 8;

  // (#/quests/calendar: the old address, while the page is still replacing it)
  const readView = () => (/[?&]view=log\b|quests\/calendar/.test(window.location.hash) ? 'log' : 'summary');
  let view = $state(readView());
  $effect(() => {
    const onHash = () => (view = readView());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });
  // Seeing the Summary settles this week's Sunday nudge (lib/reviewNudge).
  $effect(() => {
    if (view === 'summary') reviewOpened();
  });

  const MORE_KEY = 'daydeck.quests.reviewMore';
  let more = $state(
    (() => {
      try {
        return localStorage.getItem(MORE_KEY) === '1';
      } catch {
        return false;
      }
    })()
  );
  function toggleMore() {
    more = !more;
    try {
      localStorage.setItem(MORE_KEY, more ? '1' : '0');
    } catch {
      /* private mode */
    }
  }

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
    if (view === 'summary') load();
  });
  $effect(() => onRefresh(() => view === 'summary' && load()));

  const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);
  // "21 – 27 December", "28 December – 3 January", as the language writes it.
  const longRange = (d) => new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long' }).formatRange(d, addDays(d, 6));
  const fmtShort = (d) => d.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
  const weekRange = (d) => `${fmtShort(d)} – ${fmtShort(addDays(d, 6))}`;

  // ---- the figures ----
  const questSecs = $derived(data ? data.total_seconds - data.other_seconds : 0);
  // Days of this week so far (today included); a past week has 7.
  const daysSoFar = $derived(isThisWeek ? ((new Date().getDay() + 6) % 7) + 1 : 7);
  const dailyAvg = $derived(questSecs / daysSoFar);

  // ---- per day ----
  const todayIdx = $derived(isThisWeek ? (new Date().getDay() + 6) % 7 : -1);
  const perDay = $derived(data ? data.daily_quest || data.daily : []);
  const maxDay = $derived(Math.max(3600, ...perDay));

  // ---- routines ----
  // One block per routine and day; the figure above it only up to today.
  const cells = $derived(
    WEEKDAYS.map((_, i) => (data?.routines?.rows || []).map((r) => ({ name: r.name, state: r.week[i] })).filter((c) => c.state !== 'na').sort((a, b) => (b.state === 'done') - (a.state === 'done')))
  );
  const ahead = (i) => isThisWeek && i > todayIdx;
  const stateText = (state, i) => (state === 'done' ? tr('done##day') : !isThisWeek || i < todayIdx ? tr('missed') : tr('open##day'));
  // Many routines: lower blocks, so the card keeps its height.
  const most = $derived(Math.max(1, ...cells.map((c) => c.length)));
  const blockGap = $derived(most > 14 ? 2 : 4);
  const blockH = $derived(Math.max(3, Math.min(18, (140 - blockGap * (most - 1)) / most)));

  // ---- by quest: focus time and routines per day; routines without a quest at the end ----
  const merge = (rows, i) => {
    const s = rows.map((r) => r.week[i]).filter((x) => x !== 'na');
    return !s.length ? 'na' : s.every((x) => x === 'done') ? 'done' : 'open';
  };
  const byQuest = $derived.by(() => {
    if (!data) return [];
    const all = data.routines?.rows || [];
    const line = (key, name, color, daily, rows, seconds, sum, open) => ({ key, name, color, seconds, sum, open, days: WEEKDAYS.map((_, i) => ({ secs: daily?.[i] || 0, state: merge(rows, i) })) });
    return [
      ...data.quests
        .map((q) => line(`q${q.id}`, `${q.icon ? `${q.icon} ` : ''}${q.title}`, q.color, q.daily, all.filter((r) => r.quest_id === q.id), q.seconds, q.routines, () => (window.location.hash = `#/quests/quests?id=${q.id}`)))
        .filter((x) => x.seconds > 0 || x.days.some((d) => d.state !== 'na')),
      ...all.filter((r) => !data.quests.some((q) => q.id === r.quest_id)).map((r) => line(`r${r.id}`, r.name, '#a1a1aa', null, [r], 0, r, () => openRoutine(r.id))),
    ];
  });
  const topDay = $derived(Math.max(7200, ...byQuest.flatMap((x) => x.days.map((d) => d.secs))));
  const dayTip = (d, i) => [WEEKDAYS[i], d.secs >= 180 && fmtHours(d.secs), d.state !== 'na' && tr('routine {state}', { state: stateText(d.state, i) })].filter(Boolean).join(', ');

  let routine = $state(null);
  let routineOpen = $state(false);
  async function openRoutine(id) {
    const r = await api.get('/api/routines').then((l) => l.find((x) => x.id === id)).catch(() => null);
    if (r) ((routine = r), (routineOpen = true));
  }

  // ---- recent weeks + rolling 3-week average ----
  const recent = $derived.by(() => {
    if (!data) return [];
    const trend = data.trend;
    return trend.slice(-RECENT_WEEKS).map((w, j) => {
      const i = trend.length - Math.min(RECENT_WEEKS, trend.length) + j;
      const win = trend.slice(Math.max(0, i - 2), i + 1);
      return { from: new Date(w.from), secs: w.quest_seconds, routines: w.routines?.due ? pct(w.routines.done, w.routines.due) : null, avg: win.reduce((n, x) => n + x.quest_seconds, 0) / win.length, current: i === trend.length - 1 };
    });
  });
  const maxWeek = $derived(Math.max(3600, ...recent.map((w) => Math.max(w.secs, w.avg))));
  const avgNow = $derived(recent.length ? recent[recent.length - 1].avg : 0);
  const PLOT = 150; // px, height of the bars area
  // The average line, in the same units as the bars: x = column centre (%), y = px from the top.
  const avgPoints = $derived(recent.map((w, i) => ({ x: ((i + 0.5) / recent.length) * 100, y: PLOT - (w.avg / maxWeek) * PLOT })));

</script>

<div class="flex flex-wrap items-center justify-between gap-3">
  <div class="flex items-center gap-1">
    <h2 class="mr-1.5 text-xl font-semibold tracking-tight text-zinc-50 sm:text-2xl" title={tr('Week {isoWeek}', { isoWeek: isoWeek(monday) })}>{longRange(monday)}</h2>
    <button type="button" class="tap btn btn-ghost !p-1.5" aria-label={tr('Previous week')} onclick={() => (monday = addDays(monday, -7))}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
    <button type="button" class="tap btn btn-ghost !p-1.5" aria-label={tr('Next week')} disabled={isThisWeek} onclick={() => (monday = addDays(monday, 7))}><Icon name="chevronRight" cls="w-4 h-4" /></button>
    {#if !isThisWeek}<button type="button" class="btn btn-ghost !px-2 !py-1 text-[13px] text-zinc-400" onclick={() => (monday = startOfWeek(new Date()))}>{tr('This week')}</button>{/if}
  </div>
  <div class="flex rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-800" role="group" aria-label={tr('Review as')}>
    {#each [['summary', tr('Summary'), '#/quests/review'], ['log', tr('Time log'), '#/quests/review?view=log']] as [id, label, href] (id)}
      <a {href} aria-current={view === id ? 'true' : undefined} class="rounded-md px-3 py-1.5 text-[13px] {view === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}">{label}</a>
    {/each}
  </div>
</div>

{#if view === 'log'}
  <LogTab {monday} />
{:else if data}
  <div class="mt-4 grid gap-3 lg:grid-cols-2">
    <!-- time on quests, and its days -->
    <section class="card p-4 sm:p-5">
      <h3 class="text-sm text-zinc-400">{tr('Time on quests')}</h3>
      <p class="mt-0.5 text-3xl font-semibold tabular-nums tracking-tight text-zinc-50">{fmtHours(questSecs)}</p>
      <div class="mt-4 grid grid-cols-7 gap-2" aria-label={tr('Quest hours per day')}>
        {#each perDay as secs, i (i)}
          <div class="flex flex-col items-center" title="{WEEKDAYS[i]}: {fmtHours(secs)}">
            <div class="flex w-full flex-col items-center justify-end" style="height: 164px">
              <span class="mb-1.5 whitespace-nowrap text-xs tabular-nums {i === todayIdx ? 'text-indigo-300' : 'text-zinc-400'}">{ahead(i) || !secs ? '' : fmtHours(secs)}</span>
              {#if secs > 0}
                <div class="w-full max-w-12 rounded-t-md {i === todayIdx ? 'bg-indigo-400' : 'bg-indigo-500/45'}" style="height: {Math.max(4, (secs / maxDay) * 140)}px"></div>
              {:else}
                <div class="h-[3px] w-full max-w-12 rounded-full bg-zinc-800"></div>
              {/if}
            </div>
            <span class="mt-2 text-xs {i === todayIdx ? 'font-semibold text-indigo-300' : 'text-zinc-400'}">{WEEKDAYS[i]}</span>
          </div>
        {/each}
      </div>
    </section>

    <!-- routines done, and their days -->
    <section class="card p-4 sm:p-5">
      <h3 class="text-sm text-zinc-400">{tr('Routines done')}</h3>
      {#if data.routines?.rows.length}
        {@const r = data.routines}
        <p class="mt-0.5 text-3xl font-semibold tabular-nums tracking-tight text-zinc-50">{r.due ? tr('{done} of {n}', { done: r.done, n: r.due }) : r.done}{#if r.due}<span class="ml-2 text-sm font-normal tracking-normal text-zinc-400">{isThisWeek ? tr('so far, {percent}%', { percent: pct(r.done, r.due) }) : `${pct(r.done, r.due)}%`}</span>{/if}</p>
        <div class="mt-4 grid grid-cols-7 gap-2" aria-label={tr('Routines per day')}>
          {#each cells as day, i (i)}
            <div class="flex flex-col items-center" title={day.map((c) => `${c.name}: ${stateText(c.state, i)}`).join('\n')}>
              <div class="flex w-full flex-col items-center justify-end" style="height: 164px">
                <span class="mb-1.5 text-xs tabular-nums {i === todayIdx ? 'text-indigo-300' : 'text-zinc-400'}">{ahead(i) || !day.length ? '' : `${day.filter((c) => c.state === 'done').length}/${day.length}`}</span>
                <div class="flex w-full max-w-12 flex-col-reverse" style="gap: {blockGap}px">
                  {#each day as c, j (j)}
                    <span class="block w-full" style="height: {blockH}px; border-radius: {Math.min(5, blockH / 3)}px; {c.state === 'done' ? 'background: #10b981' : `box-shadow: inset 0 0 0 1.5px ${ahead(i) ? '#27272a' : '#52525b'}`}"></span>
                  {:else}<span class="block h-[3px] w-full rounded-full bg-zinc-800"></span>{/each}
                </div>
              </div>
              <span class="mt-2 text-xs {i === todayIdx ? 'font-semibold text-indigo-300' : 'text-zinc-400'}">{WEEKDAYS[i]}</span>
            </div>
          {/each}
        </div>
      {:else}
        <p class="mt-2 text-sm text-zinc-400">{tr('No routines this week.')} <a href="#/routines?new=1" class="tap text-indigo-300 hover:text-indigo-200">{tr('Add a routine →')}</a></p>
      {/if}
    </section>

    <!-- by quest -->
    <section class="card pb-3 pt-4 lg:col-span-2">
      <div class="by-quest pb-2 text-[13px] text-zinc-400">
        <h3 class="text-[15px] font-semibold text-zinc-100">{tr('By quest')}</h3>
        {#if byQuest.length}
          <span class="week grid grid-cols-7 text-center">{#each WEEKDAYS as d, i (i)}<span class={i === todayIdx ? 'font-semibold text-indigo-300' : ''}>{d}</span>{/each}</span>
          <span class="text-right max-sm:hidden">{tr('Time##hours')}</span>
          <span class="text-right max-sm:hidden">{tr('Routines')}</span>
        {/if}
      </div>
      {#each byQuest as x (x.key)}
        <div class="by-quest border-t border-zinc-800 py-2">
          <button type="button" class="flex min-h-10 min-w-0 items-center gap-2.5 text-left" onclick={x.open}>
            <span class="h-[9px] w-[9px] shrink-0 rounded-full" style="background: {x.color}"></span>
            <span class="truncate text-[15px] text-zinc-100 hover:underline decoration-zinc-600 underline-offset-2">{x.name}</span>
          </button>
          <span class="week grid grid-cols-7" role="img" aria-label={x.days.map(dayTip).join('; ')}>
            {#each x.days as d, i (i)}
              <span class="flex h-11 flex-col items-center justify-end gap-[5px]" title={dayTip(d, i)}>
                {#if d.secs > 0}<span class="w-[18px] rounded" style="height: {Math.max(4, (d.secs / topDay) * 28)}px; background: {x.color}"></span>{/if}
                <span class="h-[9px] w-[9px] rounded-full" style={d.state === 'done' ? `background: ${x.color}` : d.state === 'open' ? `box-shadow: inset 0 0 0 1.5px ${ahead(i) ? '#3f3f46' : '#71717a'}` : ''}></span>
              </span>
            {/each}
          </span>
          <span class="text-right text-sm tabular-nums text-zinc-100">{x.seconds >= 180 ? fmtHours(x.seconds) : ''}</span>
          <span class="text-right text-sm tabular-nums text-zinc-100">{x.sum?.due ? tr('{done} of {n}', { done: x.sum.done, n: x.sum.due }) : ''}</span>
        </div>
      {:else}
        <p class="px-4 pb-2 text-sm text-zinc-400 sm:px-5">{isThisWeek ? tr('Your quests show up here once you’ve focused on one or ticked off a routine.') : tr('No time on quests that week.')}</p>
      {/each}
      {#if byQuest.length}
        <p class="flex flex-wrap gap-x-5 gap-y-1 border-t border-zinc-800 px-4 pt-3 text-[13px] text-zinc-400 sm:px-5">
          <span class="flex items-center gap-2"><span class="h-3.5 w-2.5 rounded-[3px] bg-indigo-400"></span>{tr('Focus time')}</span>
          <span class="flex items-center gap-2"><span class="h-[9px] w-[9px] rounded-full bg-indigo-400"></span>{tr('Routine done')}</span>
          <span class="flex items-center gap-2"><span class="h-[9px] w-[9px] rounded-full" style="box-shadow: inset 0 0 0 1.5px #71717a"></span>{tr('Missed or still open')}</span>
        </p>
      {/if}
    </section>

    <!-- done -->
    <section class="card p-4 sm:p-5 lg:col-span-2">
      <h3 class="text-[15px] font-semibold text-zinc-100">{!data.tasks_done.length ? tr('Tasks done') : data.tasks_done.length === 1 ? tr('1 task done') : tr('{n} tasks done', { n: data.tasks_done.length })}</h3>
      {#if data.tasks_done.length}
        <ul class="mt-3 grid max-h-72 gap-x-6 gap-y-2 overflow-y-auto [grid-template-columns:repeat(auto-fill,minmax(min(100%,16rem),1fr))]">
          {#each data.tasks_done as t (t.id)}
            {@const q = questById(t.quest_id)}
            <li class="flex min-w-0 items-baseline gap-2 text-[13.5px] text-zinc-300">
              <span class="h-2 w-2 shrink-0 rounded-full" style="background: {q?.color || '#52525b'}"></span>
              <span class="min-w-0">{taskTitle(t)}{#if q}<span class="text-xs text-zinc-500">{` ${q.title}`}</span>{/if}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="mt-2 text-sm text-zinc-400">{tr('Nothing finished yet.')}</p>
      {/if}
    </section>
  </div>

  <button type="button" class="btn btn-ghost mt-3 !px-2 text-[13px] text-zinc-400" aria-expanded={more} onclick={toggleMore}>
    <Icon name="chevronRight" cls="w-3.5 h-3.5 transition-transform {more ? 'rotate-90' : ''}" />{more ? tr('Fewer details') : tr('More details')}
  </button>
  {#if more}
    <div class="mt-1.5 grid items-start gap-3 lg:grid-cols-2">
    <!-- recent weeks: hours, then routines -->
    <section class="card p-4 sm:p-5">
      <div class="flex items-start justify-between gap-3">
        <h3 class="text-[15px] font-semibold text-zinc-100">{tr('Time, recent weeks')}</h3>
        <div class="text-right">
          <p class="flex items-center justify-end gap-1.5 text-[11px] text-zinc-500"><span class="inline-block w-4 border-t-2 border-dashed border-zinc-300"></span>{tr('3-week average')}</p>
          <p class="tabular-nums"><span class="text-xl font-semibold text-indigo-300">{fmtHours(avgNow)}</span><span class="text-xs text-zinc-500"> {tr('/week')}</span></p>
        </div>
      </div>
      <div class="relative mt-3" aria-label={tr('Quest hours per week')}>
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
          <span class="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-zinc-200 bg-zinc-900" style="left: {p.x}%; top: {p.y}px" title={tr('3-week average: {time}', { time: fmtHours(recent[i].avg) })}></span>
        {/each}
        <div class="mt-2 grid" style="grid-template-columns: repeat({recent.length}, minmax(0, 1fr))">
          {#each recent as w (w.from.getTime())}
            <div class="flex flex-col items-center text-center">
              <span class="text-[11px] tabular-nums text-zinc-300">{fmtHours(w.secs)}</span>
              <span class="text-[10.5px] text-zinc-500" title={weekRange(w.from)}>{fmtShort(w.from)}</span>
              {#if w.current && isThisWeek}<span class="text-[10.5px] text-indigo-300">{tr('so far')}</span>{/if}
            </div>
          {/each}
        </div>
      </div>
    </section>

    <section class="card p-4 sm:p-5">
      <h3 class="flex min-h-[2.9rem] text-[15px] font-semibold text-zinc-100">{tr('Routines done, recent weeks')}</h3>
      <div class="mt-3" aria-label={tr('Routines done per week, in percent')}>
        <div class="grid" style="grid-template-columns: repeat({recent.length}, minmax(0, 1fr)); height: {PLOT}px">
          {#each recent as w (w.from.getTime())}
            <div class="flex items-end justify-center border-b border-zinc-800 px-1.5">
              {#if w.routines}<div class="w-full max-w-12 rounded-t-md {w.current ? 'bg-emerald-400' : 'bg-emerald-500/45'}" style="height: {Math.max(4, (w.routines / 100) * PLOT)}px"></div>{/if}
            </div>
          {/each}
        </div>
        <div class="mt-2 grid" style="grid-template-columns: repeat({recent.length}, minmax(0, 1fr))">
          {#each recent as w (w.from.getTime())}
            <div class="flex flex-col items-center text-center">
              <span class="text-[11px] tabular-nums text-zinc-300">{w.routines === null ? '–' : `${w.routines}%`}</span>
              <span class="text-[10.5px] text-zinc-500" title={weekRange(w.from)}>{fmtShort(w.from)}</span>
              {#if w.current && isThisWeek}<span class="text-[10.5px] text-emerald-300">{tr('so far')}</span>{/if}
            </div>
          {/each}
        </div>
      </div>
    </section>

      <p class="px-1 text-[13px] text-zinc-400 lg:col-span-2">
        {daysSoFar === 1 ? tr('{time} today.', { time: fmtHours(dailyAvg) }) : tr('{time} a day on average, over {daysSoFar} days.', { time: fmtHours(dailyAvg), daysSoFar })}{#if data.other_seconds}{` ${tr('Another {time} went to tasks without a quest.', { time: fmtHours(data.other_seconds) })}`}{/if}
      </p>
      {#if data.areas?.length}
        {@const maxArea = Math.max(1, ...data.areas.map((a) => a.seconds), data.unlinked_seconds || 0)}
        <section class="card p-4 sm:p-5">
          <h3 class="text-[15px] font-semibold text-zinc-100">{tr('Time by area')}</h3>
          <ul class="mt-3 flex flex-col gap-2.5">
            {#each data.areas as a (a.id)}
              <li>
                <div class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-[13px]">
                  <span class="flex min-w-0 items-center gap-1.5 text-zinc-200"><span class="h-2 w-2 shrink-0 rounded-full" style="background: {a.color}"></span><span class="truncate">{a.icon ? `${a.icon} ` : ''}{a.title}</span></span>
                  <div class="h-1.5 overflow-hidden rounded-full bg-zinc-800"><div class="h-full rounded-full" style="width: {(a.seconds / maxArea) * 100}%; background: {a.color}"></div></div>
                  <span class="tabular-nums {a.seconds ? 'text-zinc-300' : 'text-zinc-600'}">{fmtHours(a.seconds)}</span>
                </div>
              </li>
            {/each}
            {#if data.unlinked_seconds}
              <li class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-[13px]">
                <span class="truncate text-zinc-500">{tr('Not in an area')}</span>
                <div class="h-1.5 overflow-hidden rounded-full bg-zinc-800"><div class="h-full rounded-full bg-zinc-600" style="width: {(data.unlinked_seconds / maxArea) * 100}%"></div></div>
                <span class="tabular-nums text-zinc-500">{fmtHours(data.unlinked_seconds)}</span>
              </li>
            {/if}
          </ul>
        </section>
      {/if}
      <section class="card p-4 sm:p-5">
        <h3 class="text-[15px] font-semibold text-zinc-100">{tr('Kept moving')}</h3>
        {#if data.pushed_back.length}
          <p class="mt-1 text-xs text-zinc-500">{tr('Open tasks you pushed to a later day more than once. Split them up, give them a quest — or drop them?')}</p>
          <ul class="mt-2 flex flex-col gap-1">
            {#each data.pushed_back as t (t.id)}
              <li class="flex items-center justify-between gap-2 text-[13px] text-zinc-300">
                <span class="truncate">{taskTitle(t)}</span><span class="shrink-0 tabular-nums text-amber-300">{tr('moved {moved_count}×', { moved_count: t.moved_count })}</span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="mt-2 text-xs text-zinc-500">{tr('Nothing kept getting pushed back.')}</p>
        {/if}
      </section>
    </div>
  {/if}
{:else}
  <p class="py-8 text-center text-sm text-zinc-600">{tr('Loading…')}</p>
{/if}

<RoutineDialog bind:open={routineOpen} {routine} onchange={load} />

<style>
  /* Name, week, time, routines; on a phone the week goes below. */
  .by-quest {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 16.5rem 4rem 5.5rem;
    align-items: center;
    gap: 0.25rem 1.1rem;
    padding-inline: 1.25rem;
  }
  @media (max-width: 640px) {
    .by-quest {
      grid-template-columns: minmax(0, 1fr) auto auto;
      padding-inline: 1rem;
    }
    .by-quest .week {
      grid-column: 1 / 4;
      grid-row: 2;
    }
  }
</style>
