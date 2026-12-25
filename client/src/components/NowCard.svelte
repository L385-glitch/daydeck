<script>
  // The timer card, on Today and on every Quests tab while a task is being
  // timed: the task and its quest, the clock, Stop, Done, Pomodoro and "Dim the
  // rest" (on by default, remembered on this device; the pages fade everything
  // else, see .calm in index.css). With Pomodoro on, the clock counts down; the
  // card stays through the break and offers the next round.
  // Other pages show a small pill instead (quests/TimerPill.svelte).
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import { api } from '../lib/api.js';
  import { refresh } from '../lib/refresh.js';
  import { toast } from '../lib/toast.svelte.js';
  import { timer, stopTimer, runningSeconds, fmtClock, questById, quests, loadQuests, calm, setCalm } from '../lib/quests.svelte.js';
  import { areas, loadAreas, areaOfQuest } from '../lib/areas.svelte.js';
  import { pomodoro, pomodoroLeft, onBreak, setPomodoro, startRound, nextRound, LENGTHS } from '../lib/pomodoro.svelte.js';

  if (!quests.loaded) loadQuests();
  if (!areas.loaded) loadAreas();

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
  const title = $derived(r?.title || pomo?.title || tr('Untitled'));
  const quest = $derived(questById(r ? r.quest_id : pomo?.questId));
  const area = $derived(areaOfQuest(quest));
  const color = $derived(resting ? '#10b981' : quest?.color || r?.quest_color || '#6366f1');
  const label = $derived(resting ? (pomo.phase === 'ready' ? tr('Break over') : tr('Break')) : pomo?.phase === 'focus' ? tr('Focus round') : tr('Now'));
  const clock = $derived(pomo && (pomo.phase === 'focus' || resting) ? fmtClock(pomodoroLeft()) : fmtClock(runningSeconds()));

  const stop = () =>
    run(async () => {
      await stopTimer();
      setPomodoro(null);
      refresh();
    });
  const finish = () =>
    run(async () => {
      const id = r?.task_id ?? pomo?.taskId;
      const text = title;
      await api.patch(`/api/tasks/${id}`, { done: true }); // stops its timer too
      setPomodoro(null);
      timer.running = null;
      refresh();
      toast({
        text: tr('“{text}” done', { text }),
        action: { label: tr('Undo'), run: async () => (await api.patch(`/api/tasks/${id}`, { done: false }), refresh()) },
      });
    });
  const togglePomodoro = () => (pomo ? setPomodoro(null) : startRound());
</script>

{#if r || resting}
  <section class="card mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 p-4 sm:p-5 {resting ? '' : 'dd-running-ring'}" style="--dd-ring: {color}" aria-label={tr('Timer')}>
    <div class="min-w-0 flex-[1_1_13rem]">
      <p class="text-xs {resting ? 'text-emerald-300' : 'text-zinc-400'}" role="status">{label}</p>
      <p class="mt-0.5 text-lg font-semibold leading-snug text-zinc-100 [overflow-wrap:anywhere]">{title}</p>
      {#if quest}
        <p class="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-zinc-400">
          <span class="h-2 w-2 shrink-0 rounded-full" style="background: {quest.color}"></span>
          <span class="truncate">{quest.title}{#if area}<span class="text-zinc-500">{` · ${area.title}`}</span>{/if}</span>
        </p>
      {/if}
    </div>
    <p class="font-mono text-[2.6rem] font-light leading-none tabular-nums text-zinc-100 sm:text-5xl" aria-live="off">{clock}</p>
    <div class="flex flex-wrap items-center gap-2">
      {#if resting}
        {#if pomo.taskId}<button type="button" class="btn btn-primary" onclick={() => run(nextRound)} disabled={busy}><Icon name="play" cls="w-4 h-4" /> {pomo.phase === 'ready' ? tr('Next round') : tr('Skip the break')}</button>{/if}
        {#if pomo.taskId}<button type="button" class="btn btn-line" onclick={finish} disabled={busy}><Icon name="check" cls="w-4 h-4" /> {tr('Done')}</button>{/if}
        <button type="button" class="btn btn-ghost text-zinc-400" onclick={() => setPomodoro(null)}>{tr('Finish for now')}</button>
      {:else}
        <button type="button" class="btn bg-rose-600 text-white hover:bg-rose-500" onclick={stop} disabled={busy}><Icon name="stop" cls="w-4 h-4" /> {tr('Stop')}</button>
        {#if r.task_id}<button type="button" class="btn btn-line" onclick={finish} disabled={busy}><Icon name="check" cls="w-4 h-4" /> {tr('Done')}</button>{/if}
        <button type="button" class="btn {pomo ? 'bg-indigo-500/25 text-indigo-100 ring-1 ring-indigo-500/60' : 'btn-line'}" aria-pressed={!!pomo} title={tr('Focus rounds with short breaks')} onclick={togglePomodoro}><Icon name="timer" cls="w-4 h-4" /> Pomodoro</button>
        <button type="button" class="btn btn-ghost !px-2.5 text-zinc-400" aria-pressed={calm.on} title={calm.on ? tr('Show everything else at full strength') : tr('Fade everything else while you work')} onclick={() => setCalm(!calm.on)}><Icon name={calm.on ? 'eye' : 'eyeOff'} cls="w-4 h-4" />{calm.on ? tr('Show everything') : tr('Dim the rest')}</button>
      {/if}
    </div>
    {#if pomo && !resting}
      <div class="flex flex-[1_1_100%] flex-wrap items-center gap-1.5 text-xs text-zinc-400">
        <span class="mr-1">{tr('Focus / break in minutes')}</span>
        {#each LENGTHS as l (l.focus)}
          {@const on = pomo.focusMin === l.focus && pomo.breakMin === l.break}
          <button type="button" class="tap rounded-lg px-2.5 py-1.5 ring-1 {on ? 'bg-zinc-700 text-zinc-100 ring-zinc-600' : 'text-zinc-300 ring-zinc-700 hover:bg-zinc-800'}" aria-pressed={on} title={on ? '' : tr('Starts a new round')} onclick={() => !on && startRound(l)}>{l.focus} / {l.break}</button>
        {/each}
      </div>
    {/if}
  </section>
{/if}
