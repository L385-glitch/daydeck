<script>
  // Focusing on a quest: its name, the clock with Pomodoro and Stop, and what
  // there is to tick off. Nothing else — the other quests are gone until Stop.
  // With Pomodoro on, the clock counts down; in a break the view stays and
  // offers the next round.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import QuestList from './QuestList.svelte';
  import TaskDialog from '../TaskDialog.svelte';
  import RoutineDialog from '../RoutineDialog.svelte';
  import { refresh } from '../../lib/refresh.js';
  import { toast } from '../../lib/toast.svelte.js';
  import { timer, stopTimer, runningSeconds, fmtClock, questById } from '../../lib/quests.svelte.js';
  import { pomodoro, pomodoroLeft, onBreak, setPomodoro, startRound, nextRound, canNotify, LENGTHS } from '../../lib/pomodoro.svelte.js';

  let busy = $state(false);
  async function run(fn) {
    busy = true;
    try {
      await fn();
    } catch (e) {
      toast({ text: e.message, error: true });
    } finally {
      busy = false;
    }
  }
  const r = $derived(timer.running);
  const pomo = $derived(pomodoro.current);
  const resting = $derived(!r && onBreak());
  const questId = $derived(r ? r.quest_id : pomo?.questId);
  const quest = $derived(questById(questId));
  const title = $derived(quest ? `${quest.icon ? `${quest.icon} ` : ''}${quest.title}` : r?.quest_title || r?.title || pomo?.title || tr('Untitled'));
  const color = $derived(resting ? '#10b981' : quest?.color || r?.quest_color || '#6366f1');
  const label = $derived(resting ? (pomo.phase === 'ready' ? tr('Break over') : tr('Break')) : pomo?.phase === 'focus' ? tr('Focus round') : tr('Focusing on this quest'));
  const clock = $derived(pomo && (pomo.phase === 'focus' || resting) ? fmtClock(pomodoroLeft()) : fmtClock(runningSeconds()));

  const stop = () =>
    run(async () => {
      await stopTimer();
      setPomodoro(null);
      refresh();
    });
  // A round is a few sessions in a row: what was ticked off in the one before stays visible.
  let first = $state(null);
  $effect(() => {
    if (r && (!first || first.quest !== r.quest_id)) first = { quest: r.quest_id, at: r.started_at };
  });
  let task = $state(null);
  let taskOpen = $state(false);
  let routine = $state(null);
  let routineOpen = $state(false);
</script>

<section aria-label={tr('Focus')}>
  <h2 class="flex items-start gap-3 text-2xl font-semibold leading-tight tracking-tight text-zinc-50">
    <span class="mt-[0.5rem] h-3 w-3 shrink-0 rounded-full" style="background: {quest?.color || r?.quest_color || '#6366f1'}"></span>
    <span class="min-w-0 [overflow-wrap:anywhere]">{title}</span>
  </h2>
  {#if r?.task_id}<p class="ml-6 mt-1 text-sm text-zinc-400">{r.title}</p>{/if}

  <div class="card my-5 flex flex-wrap items-center gap-x-6 gap-y-3 p-4 sm:p-5 {resting ? '' : 'dd-running-ring'}" style="--dd-ring: {color}">
    <div class="min-w-0 flex-[1_1_9rem]">
      <p class="text-xs {resting ? 'text-emerald-300' : 'text-zinc-400'}" role="status">{label}</p>
      <p class="mt-1 font-mono text-[2.6rem] font-light leading-none tabular-nums text-zinc-100 sm:text-5xl" aria-live="off">{clock}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      {#if resting}
        <button type="button" class="btn btn-primary" onclick={() => run(nextRound)} disabled={busy}><Icon name="play" cls="w-4 h-4" /> {pomo.phase === 'ready' ? tr('Next round') : tr('Skip the break')}</button>
        <button type="button" class="btn btn-ghost text-zinc-400" onclick={() => setPomodoro(null)}>{tr('Finish for now')}</button>
      {:else}
        <button type="button" class="btn {pomo ? 'bg-indigo-500/25 text-indigo-100 ring-1 ring-indigo-500/60' : 'btn-line'}" aria-pressed={!!pomo} title={tr('Focus rounds with short breaks')} onclick={() => (pomo ? setPomodoro(null) : startRound())}><Icon name="timer" cls="w-4 h-4" /> Pomodoro</button>
        <button type="button" class="btn bg-rose-600 text-white hover:bg-rose-500" onclick={stop} disabled={busy}><Icon name="stop" cls="w-4 h-4" /> {tr('Stop')}</button>
      {/if}
    </div>
    {#if pomo && !resting}
      <div class="flex flex-[1_1_100%] flex-wrap items-center gap-1.5 text-xs text-zinc-400">
        <span class="mr-1">{tr('Focus / break in minutes')}</span>
        {#each LENGTHS as l (l.focus)}
          {@const on = pomo.focusMin === l.focus && pomo.breakMin === l.break}
          <button type="button" class="tap rounded-lg px-2.5 py-1.5 ring-1 {on ? 'bg-zinc-700 text-zinc-100 ring-zinc-600' : 'text-zinc-300 ring-zinc-700 hover:bg-zinc-800'}" aria-pressed={on} title={on ? '' : tr('Starts a new round')} onclick={() => !on && startRound(l)}>{l.focus} / {l.break}</button>
        {/each}
        {#if !canNotify() && pomodoro.push === false}<span class="basis-full">{tr('This browser can’t notify you when the round ends.')} <a href="#/settings" class="text-indigo-300 hover:text-indigo-200">{tr('Send it to your phone')}</a></span>{/if}
      </div>
    {/if}
  </div>

  {#if questId}
    {#key questId}<QuestList {questId} since={first?.quest === questId ? first.at : r?.started_at} onopen={(t) => ((task = t), (taskOpen = true))} onopenroutine={(r) => ((routine = r), (routineOpen = true))} />{/key}
  {/if}
</section>
<TaskDialog bind:open={taskOpen} {task} onchange={refresh} />
<RoutineDialog bind:open={routineOpen} {routine} onchange={refresh} />
