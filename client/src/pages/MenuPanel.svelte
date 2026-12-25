<script>
  // The desktop app's menu-bar panel (#/panel): click the Daydeck icon in the
  // menu bar / tray and this drops down — your quests with ▶, so you can start
  // focusing without opening the app. While you focus: the clock, Pomodoro,
  // Stop, and the quest's routines and tasks to tick off. Shown in a small
  // frameless window (desktop/main.mjs → createPanel); without the desktop
  // bridge it's just a compact page.
  import { loc, tr } from '../i18n/index.js';
  import { onRefresh, watchChanges } from '../lib/refresh.js';
  import Icon from '../components/Icon.svelte';
  import FocusButton from '../components/quests/FocusButton.svelte';
  import QuestList from '../components/quests/QuestList.svelte';
  import { desktop } from '../lib/desktop.js';
  import { todayIso } from '../lib/util.js';
  import { quests, loadQuests, questById, timer, watchTimer, stopTimer, runningSeconds, fmtClock } from '../lib/quests.svelte.js';
  import { pomodoro, pomodoroLeft, onBreak, setPomodoro, startRound, nextRound, runPomodoro } from '../lib/pomodoro.svelte.js';

  $effect(() => watchTimer());
  runPomodoro(4000); // only steps in when the main window is closed

  let today = $state(todayIso());
  function load() {
    today = todayIso();
    loadQuests();
  }
  load();
  $effect(() => onRefresh(load));
  $effect(() => watchChanges());
  // The panel window stays around hidden: reload whenever it drops down again.
  $effect(() => desktop?.onPanelShown?.(() => load()));

  const dateLabel = $derived(new Date(`${today}T00:00`).toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' }));
  const list = $derived(quests.list.filter((q) => q.status === 'active').sort((a, b) => (a.ends_on || '9999').localeCompare(b.ends_on || '9999') || a.sort_order - b.sort_order || a.id - b.id));
  const r = $derived(timer.running);
  const resting = $derived(!r && onBreak());
  const questId = $derived(r ? r.quest_id : resting ? pomodoro.current.questId : null);
  const quest = $derived(questById(questId));
  const quiet = $derived(r?.source === 'quiet');

  // The menu-bar clock should follow a start/stop made here right away.
  let lastRunning;
  $effect(() => {
    const id = timer.running?.id ?? null;
    if (lastRunning !== undefined && id !== lastRunning) desktop?.timerChanged?.();
    lastRunning = id;
  });

  const openMain = (hash = '') => (desktop?.openMain ? desktop.openMain(hash) : (window.location.hash = hash || '#/today'));
  async function stop() {
    if (r) await stopTimer().catch(() => {});
    setPomodoro(null);
  }
</script>

<div class="flex h-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
  <header class="flex items-center gap-2 border-b border-zinc-800/70 px-4 py-3">
    <div class="min-w-0 flex-1">
      <p class="truncate text-[15px] font-semibold tracking-tight">{r || resting ? tr('Focus') : tr('What are you working on?')}</p>
      <p class="truncate text-[11px] text-zinc-500">{dateLabel}</p>
    </div>
    <button type="button" class="btn btn-ghost !p-1.5 text-zinc-400" title={tr('Open Daydeck')} aria-label={tr('Open Daydeck')} onclick={() => openMain('#/today')}>
      <Icon name="external" cls="w-4 h-4" />
    </button>
  </header>

  {#if r || resting}
    <div class="mx-3 mt-3 flex items-center gap-2 rounded-xl bg-zinc-900 px-3 py-2 ring-1 ring-zinc-800">
      <span class="h-2 w-2 shrink-0 rounded-full" style="background: {resting ? '#10b981' : quest?.color || r?.quest_color || '#6366f1'}"></span>
      <button type="button" class="min-w-0 flex-1 truncate text-left text-[13px] text-zinc-200 hover:text-white" title={tr('Open the focus view')} onclick={() => openMain('#/quests/home')}>{resting ? (pomodoro.current.phase === 'ready' ? tr('Break over') : tr('Break')) : quest?.title || r.title || tr('Untitled')}</button>
      {#if !quiet}<span class="font-mono text-[13px] tabular-nums">{fmtClock(resting || pomodoro.current?.phase === 'focus' ? pomodoroLeft() : runningSeconds())}</span>{/if}
      {#if resting}
        <button type="button" class="tap grid h-7 w-7 place-items-center rounded-full text-indigo-200 hover:bg-indigo-500/25" aria-label={tr('Next round')} title={tr('Next round')} onclick={() => nextRound().catch(() => {})}><Icon name="play" cls="w-3.5 h-3.5" /></button>
      {:else if !quiet}
        <button type="button" class="tap grid h-7 w-7 place-items-center rounded-full {pomodoro.current ? 'bg-indigo-500/25 text-indigo-200' : 'text-zinc-400 hover:bg-zinc-800'}" aria-label="Pomodoro" aria-pressed={!!pomodoro.current} title={pomodoro.current ? tr('Pomodoro is on') : tr('Pomodoro: {focus} minutes, then a break', { focus: pomodoro.lengths.focus })} onclick={() => (pomodoro.current ? setPomodoro(null) : startRound())}>
          <Icon name="timer" cls="w-3.5 h-3.5" />
        </button>
      {/if}
      <button type="button" class="tap grid h-7 w-7 place-items-center rounded-full text-rose-300 hover:bg-rose-500/15" aria-label={tr('Stop focusing')} title={tr('Stop')} onclick={stop}>
        <Icon name="stop" cls="w-3.5 h-3.5" />
      </button>
    </div>
  {/if}

  <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2">
    {#if questId}
      {#key questId}<QuestList {questId} since={r?.started_at} onopen={(t) => openMain(`#/tasks?id=${t.id}`)} onopenroutine={() => openMain('#/routines')} />{/key}
    {:else if !r && list.length}
      <ul class="divide-y divide-zinc-800/70">
        {#each list as q (q.id)}
          <li class="flex min-h-12 items-center gap-3 py-1 pl-1.5">
            <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {q.color}"></span>
            <span class="min-w-0 flex-1 text-sm leading-snug [overflow-wrap:anywhere]">{q.icon ? `${q.icon} ` : ''}{q.title}</span>
            <FocusButton quest={q} />
          </li>
        {/each}
      </ul>
    {:else if !r}
      <p class="py-8 text-center text-xs text-zinc-500">{quests.loaded ? tr('No active quests') : tr('Loading…')}</p>
    {/if}
  </div>
</div>
