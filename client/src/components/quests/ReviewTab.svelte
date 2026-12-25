<script>
  // Review tab: one week, as a Summary or as its Time log (LogTab; `?view=log`).
  // The Summary has the time on quests with its days, the hours per quest and
  // what got done; "More details" (remembered on this device) adds the recent
  // weeks, the areas, tasks that kept moving and routines. Read-only.
  import { loc, tr } from '../../i18n/index.js';
  import { onRefresh } from '../../lib/refresh.js';
  import { reviewOpened } from '../../lib/reviewNudge.svelte.js';
  import Icon from '../Icon.svelte';
  import LogTab from './LogTab.svelte';
  import { api } from '../../lib/api.js';
  import { addDays, isoDate, isoWeek, todayIso, WEEKDAYS, taskTitle } from '../../lib/util.js';
  import { loadQuests, questById, tracksTime, fmtHours } from '../../lib/quests.svelte.js';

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
  // Quests where time isn't tracked only show up if there's time logged on them anyway.
  const questRows = $derived(data ? data.quests.filter((q) => q.seconds > 0 || tracksTime(q)) : []);
  const questSecs = $derived(data ? data.total_seconds - data.other_seconds : 0);
  // Days of this week so far (today included); a past week has 7.
  const daysSoFar = $derived(isThisWeek ? ((new Date().getDay() + 6) % 7) + 1 : 7);
  const dailyAvg = $derived(questSecs / daysSoFar);

  // ---- per day ----
  const todayIdx = $derived(isThisWeek ? (new Date().getDay() + 6) % 7 : -1);
  const perDay = $derived(data ? data.daily_quest || data.daily : []);
  const maxDay = $derived(Math.max(3600, ...perDay));

  // ---- recent weeks + rolling 3-week average ----
  const recent = $derived.by(() => {
    if (!data) return [];
    const trend = data.trend;
    return trend.slice(-RECENT_WEEKS).map((w, j) => {
      const i = trend.length - Math.min(RECENT_WEEKS, trend.length) + j;
      const win = trend.slice(Math.max(0, i - 2), i + 1);
      return { from: new Date(w.from), secs: w.quest_seconds, avg: win.reduce((n, x) => n + x.quest_seconds, 0) / win.length, current: i === trend.length - 1 };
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
  <div class="mt-4 grid gap-3 lg:grid-cols-5">
    <!-- time on quests, and its days -->
    <section class="card p-4 sm:p-5 lg:col-span-3">
      <h3 class="text-[15px] font-semibold text-zinc-100">{tr('Time on quests')}</h3>
      <p class="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-zinc-50">{fmtHours(questSecs)} <span class="text-sm font-normal tracking-normal text-zinc-400">{isThisWeek ? tr('this week') : tr('that week')}</span></p>
      <div class="mt-5 grid grid-cols-7 gap-2" aria-label={tr('Quest hours per day')}>
        {#each perDay as secs, i (i)}
          {@const future = isThisWeek && i > todayIdx}
          <div class="flex flex-col items-center" title="{WEEKDAYS[i]}: {fmtHours(secs)}">
            <div class="flex w-full flex-col items-center justify-end" style="height: 164px">
              <span class="mb-1.5 whitespace-nowrap text-xs tabular-nums {i === todayIdx ? 'text-indigo-300' : 'text-zinc-400'}">{future || !secs ? '' : fmtHours(secs)}</span>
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

    <!-- hours by quest -->
    <section class="card p-4 sm:p-5 lg:col-span-2">
      <h3 class="text-[15px] font-semibold text-zinc-100">{tr('Hours by quest')}</h3>
      {#if questRows.some((q) => q.seconds > 0)}
        {@const most = Math.max(...questRows.map((x) => x.seconds), 1)}
        <ul class="mt-3.5 flex flex-col gap-3">
          {#each questRows as q (q.id)}
            <li class="text-[13.5px]">
              <span class="flex justify-between gap-3"><span class="min-w-0 truncate text-zinc-200">{q.icon ? `${q.icon} ` : ''}{q.title}</span><span class="shrink-0 tabular-nums text-zinc-400">{fmtHours(q.seconds)}</span></span>
              <span class="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-zinc-800"><span class="block h-full rounded-full" style="width: {pct(q.seconds, most)}%; background: {q.color}"></span></span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="mt-3 text-sm text-zinc-400">{isThisWeek ? tr('Your quests show up here once you’ve tracked some time.') : tr('No time on quests that week.')}</p>
      {/if}
    </section>

    <!-- done -->
    <section class="card p-4 sm:p-5 lg:col-span-5">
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
    <!-- recent weeks -->
    <section class="card p-4 sm:p-5 lg:col-span-2">
      <div class="flex items-start justify-between gap-3">
        <h3 class="text-[15px] font-semibold text-zinc-100">{tr('Recent weeks')}</h3>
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
              <span class="hidden text-[10.5px] text-zinc-500 sm:block">{weekRange(w.from)}</span>
              <span class="text-[10.5px] text-zinc-500 sm:hidden">{fmtShort(w.from)}</span>
              {#if w.current}<span class="text-[10.5px] text-indigo-300">{tr('so far')}</span>{/if}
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

      <section class="card p-4 sm:p-5">
        <h3 class="text-[15px] font-semibold text-zinc-100">{tr('Routines')}</h3>
        {#if data.routines && data.routines.due}
          <p class="mt-1 text-2xl font-semibold tabular-nums text-zinc-100">{pct(data.routines.done, data.routines.due)}%</p>
          <p class="text-xs text-zinc-500">{tr('{done} of {due} check-ins', { done: data.routines.done, due: data.routines.due })}</p>
          <ul class="mt-2 flex flex-col gap-1">
            {#each data.routines.rows as r (r.id)}
              {@const rq = questById(r.quest_id)}
              <li class="flex justify-between gap-2 text-[13px] text-zinc-400">
                <span class="flex min-w-0 items-center gap-1.5">
                  <span class="truncate">{r.name}</span>
                  {#if rq}<span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {rq.color}" title={tr('Quest: {title}', { title: rq.title })}></span>{/if}
                </span>
                <span class="tabular-nums">{r.done}/{r.due}</span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="mt-2 text-xs text-zinc-500">{tr('No routines this week.')}</p>
        {/if}
      </section>
    </div>
  {/if}
{:else}
  <p class="py-8 text-center text-sm text-zinc-600">{tr('Loading…')}</p>
{/if}
