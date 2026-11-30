<script>
  // Review tab: the week in numbers (hours per quest against the target, per
  // day, the 12-week trend, tasks done and pushed back, routines, what's due
  // next week) and a short reflection whose top 3 become next week's tasks.
  import Icon from '../Icon.svelte';
  import QuestSelect from './QuestSelect.svelte';
  import { api } from '../../lib/api.js';
  import { addDays, isoDate, isoWeek, todayIso, relDay, WEEKDAYS, taskTitle } from '../../lib/util.js';
  import { quests, loadQuests, questById, fmtHours } from '../../lib/quests.svelte.js';

  const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7));
  let monday = $state(startOfWeek(new Date()));
  let data = $state(null);
  let form = $state({ went_well: '', change: '', top3: [] });
  let saving = $state(false);
  let saved = $state('');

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
      const rv = r.review;
      const top = rv?.top3 || [];
      form = {
        went_well: rv?.went_well || '',
        change: rv?.change || '',
        top3: [0, 1, 2].map((i) => ({ title: top[i]?.title || '', quest_id: top[i]?.quest_id ?? null })),
      };
    } catch {
      /* offline */
    }
  }
  $effect(() => {
    week;
    saved = '';
    load();
  });

  async function save(e) {
    e?.preventDefault();
    saving = true;
    try {
      const r = await api.put('/api/quests/review', { week, ...form });
      saved = r?.created ? `Saved. ${r.created} task${r.created === 1 ? '' : 's'} added to next Monday.` : 'Saved.';
      load();
    } catch (err) {
      saved = err.message;
    } finally {
      saving = false;
    }
  }

  const maxDaily = $derived(Math.max(3600, ...(data?.daily || [0])));
  const maxTrend = $derived(Math.max(3600, ...(data?.trend || []).map((w) => w.total_seconds)));
  const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const weekLabel = $derived(
    `Week ${isoWeek(monday)} · ${monday.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${addDays(monday, 6).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
  );
</script>

<div class="flex flex-wrap items-center gap-1">
  <button type="button" class="btn btn-ghost !p-1.5" aria-label="Previous week" onclick={() => (monday = addDays(monday, -7))}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
  <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs ring-1 ring-zinc-800" onclick={() => (monday = startOfWeek(new Date()))}>This week</button>
  <button type="button" class="btn btn-ghost !p-1.5" aria-label="Next week" disabled={isThisWeek} onclick={() => (monday = addDays(monday, 7))}><Icon name="chevronRight" cls="w-4 h-4" /></button>
  <span class="ml-2 text-sm text-zinc-300">{weekLabel}</span>
</div>

{#if data}
  <div class="mt-4 grid gap-3 lg:grid-cols-3">
    <!-- hours -->
    <section class="card p-4 lg:col-span-2">
      <div class="flex items-baseline justify-between gap-3">
        <h2 class="text-sm font-semibold text-zinc-200">Time on quests</h2>
        <p class="text-xs text-zinc-500 tabular-nums">
          <span class="text-2xl font-semibold text-zinc-100">{fmtHours(data.total_seconds - data.other_seconds)}</span>
          {#if data.target_seconds} of {fmtHours(data.target_seconds)}{/if}
          {#if data.other_seconds} · other {fmtHours(data.other_seconds)}{/if}
        </p>
      </div>
      {#if data.quests.length}
        <ul class="mt-4 flex flex-col gap-3">
          {#each data.quests as q (q.id)}
            <li>
              <div class="flex justify-between text-xs">
                <span class="flex min-w-0 items-center gap-1.5 text-zinc-300"><span class="h-2 w-2 shrink-0 rounded-full" style="background: {q.color}"></span><span class="truncate">{q.icon ? `${q.icon} ` : ''}{q.title}</span></span>
                <span class="shrink-0 tabular-nums text-zinc-400">
                  {#if q.routines}<span class="mr-2 text-zinc-500" title="Routine check-ins this week">{q.routines.done}/{q.routines.due} routines ·</span>{/if}{fmtHours(q.seconds)}{q.target_seconds ? ` / ${fmtHours(q.target_seconds)}` : ''}
                </span>
              </div>
              <div class="mt-1 h-2 overflow-hidden rounded-full bg-zinc-800">
                <div class="h-full rounded-full" style="width: {q.target_seconds ? pct(q.seconds, q.target_seconds) : pct(q.seconds, Math.max(...data.quests.map((x) => x.seconds), 1))}%; background: {q.color}"></div>
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="mt-3 text-sm text-zinc-500">No quests yet.</p>
      {/if}
      <div class="mt-5 grid grid-cols-7 items-end gap-1.5" style="height: 88px" aria-label="Hours per day">
        {#each data.daily as s, i (i)}
          <div class="flex h-full flex-col items-center justify-end gap-1" title="{WEEKDAYS[i]}: {fmtHours(s)}">
            <div class="w-full rounded-t-md bg-indigo-500/70" style="height: {Math.max(s ? 3 : 0, (s / maxDaily) * 64)}px"></div>
            <span class="text-[10px] text-zinc-500">{WEEKDAYS[i]}</span>
          </div>
        {/each}
      </div>
    </section>

    <!-- trend -->
    <section class="card p-4">
      <h2 class="text-sm font-semibold text-zinc-200">Last 12 weeks</h2>
      <div class="mt-4 flex items-end gap-1" style="height: 110px" aria-label="Hours per week">
        {#each data.trend as w, i (w.from)}
          <div class="flex h-full flex-1 flex-col justify-end" title="Week {isoWeek(new Date(w.from))}: {fmtHours(w.quest_seconds)} on quests, {fmtHours(w.total_seconds)} in total">
            <div class="w-full rounded-t-sm bg-zinc-700" style="height: {((w.total_seconds - w.quest_seconds) / maxTrend) * 100}px"></div>
            <div class="w-full {i === data.trend.length - 1 ? 'bg-indigo-400' : 'bg-indigo-500/60'}" style="height: {(w.quest_seconds / maxTrend) * 100}px"></div>
          </div>
        {/each}
      </div>
      <p class="mt-2 text-[11px] text-zinc-500"><span class="text-indigo-300">■</span> quests <span class="ml-2 text-zinc-500">■</span> other · this week on the right</p>
    </section>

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

    {#if data.next_week.length}
      <section class="card p-4 lg:col-span-3">
        <h2 class="text-sm font-semibold text-zinc-200">Coming up next week</h2>
        <ul class="mt-2 flex flex-wrap gap-2">
          {#each data.next_week as t (t.id)}
            <li class="chip {t.kind === 'exam' ? 'ring-rose-500/30 bg-rose-500/10 text-rose-300' : 'ring-amber-500/30 bg-amber-500/10 text-amber-300'}">
              {t.kind === 'exam' ? 'Exam' : 'Deadline'} · {taskTitle(t)} · {relDay(t.due.slice(0, 10))}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>

  <!-- reflection -->
  <form class="card mt-3 p-4" onsubmit={save}>
    <h2 class="text-sm font-semibold text-zinc-200">Looking back</h2>
    <div class="mt-3 grid gap-3 sm:grid-cols-2">
      <label class="text-xs text-zinc-500">What went well?
        <textarea class="input mt-1 min-h-20 w-full resize-y" bind:value={form.went_well}></textarea>
      </label>
      <label class="text-xs text-zinc-500">What do you want to change?
        <textarea class="input mt-1 min-h-20 w-full resize-y" bind:value={form.change}></textarea>
      </label>
    </div>
    <h3 class="mt-4 text-xs text-zinc-500">Top 3 for next week <span class="text-zinc-600">— each becomes a task on Monday</span></h3>
    <div class="mt-1 flex flex-col gap-2">
      {#each form.top3 as item, i (i)}
        <div class="flex flex-col gap-2 sm:flex-row">
          <input class="input flex-1" placeholder="{i + 1}." bind:value={item.title} aria-label="Top {i + 1}" />
          {#if quests.list.some((q) => q.status === 'active')}<QuestSelect bind:value={item.quest_id} cls="sm:w-44" />{/if}
        </div>
      {/each}
    </div>
    <div class="mt-4 flex items-center justify-end gap-3">
      {#if saved}<span class="text-xs text-emerald-300" role="status">{saved}</span>{/if}
      {#if data.review?.updated_at}<span class="text-[11px] text-zinc-600">Last saved {new Date(data.review.updated_at).toLocaleString()}</span>{/if}
      <button type="submit" class="btn btn-primary text-sm" disabled={saving}>{saving ? 'Saving…' : 'Save review'}</button>
    </div>
  </form>
{:else}
  <p class="py-8 text-center text-sm text-zinc-600">Loading…</p>
{/if}
