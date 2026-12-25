<script>
  // Routines: everything you do again and again. Today's to tick off, the other
  // days' with their next date, and paused ones folded. A click opens one
  // (RoutineDialog); "New routine" makes one, also by typing a repeat into any
  // add field. Nothing here is ever overdue: a missed day just passes, and
  // yesterday can still be ticked off.
  // #/routines?new=1 opens the window for a new one.
  import { tr } from '../i18n/index.js';
  import { onRefresh } from '../lib/refresh.js';
  import { registerShortcut } from '../lib/shortcuts.js';
  import EmptyState from '../components/EmptyState.svelte';
  import Icon from '../components/Icon.svelte';
  import RoutineDialog from '../components/RoutineDialog.svelte';
  import WeekDots from '../components/WeekDots.svelte';
  import { api } from '../lib/api.js';
  import { toast } from '../lib/toast.svelte.js';
  import { isForToday, logRoutine, repeatText, streakText } from '../lib/routines.js';
  import { todayIso, isoDate, addDays, relDay } from '../lib/util.js';
  import { isEnabled } from '../modules/state.svelte.js';
  import { quests, loadQuests, questById } from '../lib/quests.svelte.js';

  const questsOn = isEnabled('quests');
  if (questsOn && !quests.loaded) loadQuests();

  const today = todayIso();
  const yesterday = isoDate(addDays(new Date(), -1));
  let all = $state([]);
  // Yesterday's open check-ins, for ticking off what was done but forgotten.
  // One ticked here stays in the list until the page is left.
  let missed = $state([]);
  const ticked = new Set();
  let loading = $state(true); // only the first time: later the list stays while it reloads
  let showPaused = $state(false);

  async function load() {
    try {
      const [now, before] = await Promise.all([api.get(`/api/routines?date=${today}`), api.get(`/api/routines/due?date=${yesterday}`).catch(() => [])]);
      all = now;
      missed = before.filter((r) => ticked.has(r.id) || (!r.done && r.frequency !== 'custom' && (!r.created_at || isoDate(new Date(r.created_at)) <= yesterday)));
    } catch {
      /* offline: keep what we have */
    } finally {
      loading = false;
    }
  }
  load();
  $effect(() => onRefresh(load));

  const active = $derived(all.filter((r) => r.active !== 0));
  const forToday = $derived(active.filter(isForToday));
  const others = $derived(active.filter((r) => !isForToday(r)).sort((a, b) => (a.next || '9999').localeCompare(b.next || '9999')));
  const paused = $derived(all.filter((r) => r.active === 0));

  async function toggle(r, date = today) {
    const done = !r.done;
    r.done = done;
    if (date !== today) ticked.add(r.id);
    try {
      await logRoutine(r, done, date);
    } catch (e) {
      r.done = !done;
      toast({ text: tr('Couldn’t update “{title}”: {message}', { title: r.name, message: e.message }), error: true });
    }
    load(); // dots, streak and next date follow
  }

  const line = (r, other) =>
    [
      repeatText(r),
      r.frequency === 'custom' ? (r.period_target < 2 ? '' : r.repeat_period === 'month' ? tr('{n} of {of} this month', { n: r.period_count, of: r.period_target }) : tr('{n} of {of} this week', { n: r.period_count, of: r.period_target })) : other ? '' : streakText(r),
      other && r.next ? tr('next {date}', { date: relDay(r.next) }) : '',
    ]
      .filter(Boolean)
      .join(' · ');

  let opened = $state(null);
  let dialogOpen = $state(/[?&]new=1/.test(window.location.hash));
  function show(r) {
    opened = r;
    dialogOpen = true;
  }
  $effect(() => registerShortcut('new', () => show(null)));
</script>

{#snippet row(r, other)}
  {@const quest = questsOn ? questById(r.quest_id) : null}
  <li class="flex min-h-14 items-center gap-1 rounded-lg pr-3 hover:bg-zinc-800/50">
    {#if r.active !== 0}
      <button type="button" class="tap grid h-10 w-10 shrink-0 place-items-center rounded-full" aria-label={r.done ? tr('Mark “{title}” not done', { title: r.name }) : tr('Mark “{title}” done', { title: r.name })} onclick={() => toggle(r)}>
        <span class="grid h-[21px] w-[21px] place-items-center rounded-full ring-[1.5px] transition-colors {r.done ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/70' : `text-transparent hover:ring-indigo-400 ${other ? 'ring-zinc-700' : 'ring-zinc-600'}`}"><Icon name="check" cls="w-3 h-3" /></span>
      </button>
    {:else}<span class="w-3 shrink-0"></span>{/if}
    <button type="button" class="min-w-0 flex-1 self-stretch py-2 text-left" onclick={() => show(r)}>
      <span class="block text-[15px] leading-snug [overflow-wrap:anywhere] {r.done ? 'text-zinc-500 line-through' : r.active === 0 ? 'text-zinc-400' : 'text-zinc-100'}">{r.name}</span>
      <span class="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[13px] text-zinc-400">
        <span>{line(r, other)}</span>
        {#if quest}<span class="flex min-w-0 items-center gap-1.5"><span class="h-[7px] w-[7px] shrink-0 rounded-full" style="background: {quest.color}"></span><span class="truncate">{quest.title}</span></span>{/if}
      </span>
    </button>
    {#if r.week && r.active !== 0}<WeekDots week={r.week} today={r.week_today} color={quest?.color || '#a1a1aa'} />{/if}
  </li>
{/snippet}

<div class="max-w-3xl">
  <header class="mb-5 flex items-center justify-between gap-3">
    <h1 class="text-xl font-semibold text-zinc-100">{tr('Routines')}</h1>
    {#if all.length}<button type="button" class="btn btn-primary text-sm" onclick={() => show(null)}><Icon name="plus" cls="w-4 h-4" /> {tr('New routine')}</button>{/if}
  </header>

  {#if loading}
    <p class="py-8 text-center text-sm text-zinc-600">{tr('Loading…')}</p>
  {:else if !all.length}
    <EmptyState
      icon="routines"
      title={tr('No routines yet')}
      text={tr('Things you do again and again: every day, on certain days or a few times a week. Tick them off here and on Today.')}
      action={{ label: tr('New routine'), onclick: () => show(null) }}
    />
  {:else}
    <h2 class="mb-1.5 text-[15px] font-semibold text-zinc-100">{tr('Today')}</h2>
    <ul class="card p-1.5">
      {#each forToday as r (r.id)}{@render row(r, false)}{:else}<li class="px-3 py-3 text-sm text-zinc-400">{tr('Nothing due today.')}</li>{/each}
    </ul>
    {#if missed.length}
      <div class="mt-3 flex flex-wrap items-center gap-2 px-1">
        <span class="text-[13px] text-zinc-400">{tr('Done yesterday, but not ticked off?')}</span>
        {#each missed as r (r.id)}
          <button type="button" class="tap flex min-w-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] ring-1 {r.done ? 'text-emerald-300 ring-emerald-500/40' : 'text-zinc-300 ring-zinc-700 hover:bg-zinc-800'}" aria-pressed={r.done} onclick={() => toggle(r, yesterday)}>
            {#if r.done}<Icon name="check" cls="w-3 h-3" />{/if}<span class="truncate">{r.name}</span>
          </button>
        {/each}
      </div>
    {/if}
    {#if others.length}
      <h2 class="mb-1.5 mt-7 text-[15px] font-semibold text-zinc-100">{tr('Other days')}</h2>
      <ul class="card p-1.5">{#each others as r (r.id)}{@render row(r, true)}{/each}</ul>
    {/if}
    {#if paused.length}
      <button type="button" class="tap mt-6 flex items-center gap-1.5 rounded-lg py-1 text-[13px] font-medium text-zinc-400 hover:text-zinc-100" aria-expanded={showPaused} onclick={() => (showPaused = !showPaused)}>
        <Icon name="chevronRight" cls="w-3.5 h-3.5 text-zinc-500 transition-transform {showPaused ? 'rotate-90' : ''}" />{tr('Paused')} <span class="font-normal text-zinc-500">{paused.length}</span>
      </button>
      {#if showPaused}<ul class="card mt-1.5 p-1.5">{#each paused as r (r.id)}{@render row(r, false)}{/each}</ul>{/if}
    {/if}
  {/if}
</div>

<RoutineDialog bind:open={dialogOpen} routine={opened} onchange={load} />
