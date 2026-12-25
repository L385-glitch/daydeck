<script>
  // The desktop app's menu-bar panel (#/panel): click the Daydeck icon in the
  // menu bar / tray and this drops down — the Tasks widget from Today (the next
  // 7 days and undated tasks), so you can start the timer on a task (with
  // Quests on) and tick it off without opening the app. Shown in a small
  // frameless window (desktop/main.mjs → createPanel); without the desktop
  // bridge it's just a compact page.
  import { loc, tr } from '../i18n/index.js';
  import { onRefresh, watchChanges } from '../lib/refresh.js';
  import Icon from '../components/Icon.svelte';
  import TasksWidget from '../components/widgets/TasksWidget.svelte';
  import { api } from '../lib/api.js';
  import { desktop } from '../lib/desktop.js';
  import { toast } from '../lib/toast.svelte.js';
  import { addDays, isoDate, todayIso } from '../lib/util.js';
  import { isEnabled } from '../modules/state.svelte.js';
  import { timer, watchTimer, stopTimer, runningSeconds, fmtClock } from '../lib/quests.svelte.js';
  import { pomodoro, pomodoroLeft, setPomodoro, startRound, runPomodoro } from '../lib/pomodoro.svelte.js';

  const questsOn = isEnabled('quests');
  $effect(() => (questsOn ? watchTimer() : undefined));
  if (questsOn) runPomodoro(4000); // only steps in when the main window is closed

  let today = $state(todayIso());
  let allTasks = $state([]);
  let courses = $state([]);
  let loaded = $state(false);

  async function load() {
    today = todayIso();
    try {
      const [t, c] = await Promise.all([api.get('/api/tasks'), api.get('/api/study/courses').catch(() => [])]);
      allTasks = t;
      courses = c;
    } catch {
      /* offline: keep what we have */
    } finally {
      loaded = true;
    }
  }
  load();
  $effect(() => onRefresh(load));
  $effect(() => watchChanges());
  // The panel window stays around hidden: reload whenever it drops down again.
  $effect(() => desktop?.onPanelShown?.(() => load()));

  const horizon = $derived(isoDate(addDays(new Date(`${today}T00:00`), 6)));
  const tasks = $derived(allTasks.filter((t) => !t.done && (!t.due || t.due.slice(0, 10) <= horizon)));
  const courseName = $derived(Object.fromEntries(courses.map((c) => [c.id, c.name])));
  const dateLabel = $derived(new Date(`${today}T00:00`).toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' }));

  // The menu-bar clock should follow a start/stop made here right away.
  let lastRunning;
  $effect(() => {
    const id = timer.running?.id ?? null;
    if (lastRunning !== undefined && id !== lastRunning) desktop?.timerChanged?.();
    lastRunning = id;
  });

  async function completeTask(t) {
    try {
      const r = await api.patch(`/api/tasks/${t.id}`, { done: true });
      const rolled = (t.repeat || t.source === 'reminder') && r && !r.done && r.due; // goes on to its next date
      allTasks = rolled ? allTasks.map((x) => (x.id === t.id ? { ...x, due: r.due } : x)) : allTasks.filter((x) => x.id !== t.id);
      if (timer.running?.task_id === t.id) await stopTimer().catch(() => {});
      toast({
        text: tr('“{title}” done', { title: t.title }),
        action: {
          label: tr('Undo'),
          run: async () => {
            await api.patch(`/api/tasks/${t.id}`, t.repeat ? { due: t.due, done: false } : { done: false });
            load();
          },
        },
      });
    } catch (e) {
      toast({ text: tr('Couldn’t complete “{title}”: {message}', { title: t.title, message: e.message }), error: true });
    }
  }

  async function addTask(title, due, repeat = null) {
    try {
      await api.post('/api/tasks', { title, due: due || today, repeat });
      await load();
    } catch (e) {
      toast({ text: tr('Couldn’t add it: {message}', { message: e.message }), error: true });
      return false;
    }
  }

  // Links inside the widget (a task → Tasks) open in the main window.
  function routeLinks(e) {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || !desktop?.openMain) return;
    e.preventDefault();
    desktop.openMain(a.getAttribute('href'));
  }

  const openMain = (hash = '') => (desktop?.openMain ? desktop.openMain(hash) : (window.location.hash = hash || '#/today'));
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="flex h-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100" onclickcapture={routeLinks}>
  <header class="flex items-center gap-2 border-b border-zinc-800/70 px-4 py-3">
    <div class="min-w-0 flex-1">
      <p class="text-[15px] font-semibold tracking-tight">{tr('Today')}</p>
      <p class="truncate text-[11px] text-zinc-500">{dateLabel}</p>
    </div>
    <button type="button" class="btn btn-ghost !p-1.5 text-zinc-400" title={tr('Open Daydeck')} aria-label={tr('Open Daydeck')} onclick={() => openMain('#/today')}>
      <Icon name="external" cls="w-4 h-4" />
    </button>
  </header>

  {#if questsOn && timer.running}
    {@const r = timer.running}
    <div class="mx-3 mt-3 flex items-center gap-2 rounded-xl bg-zinc-900 px-3 py-2 ring-1 ring-zinc-800">
      <span class="relative flex h-2 w-2 shrink-0">
        <span class="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none" style="background: {r.quest_color || '#6366f1'}"></span>
        <span class="relative inline-flex h-2 w-2 rounded-full" style="background: {r.quest_color || '#6366f1'}"></span>
      </span>
      <button type="button" class="min-w-0 flex-1 truncate text-left text-[13px] text-zinc-200 hover:text-white" title={tr('Open the timer')} onclick={() => openMain('#/quests/home')}>{r.title || tr('Untitled')}</button>
      <span class="font-mono text-[13px] tabular-nums">{fmtClock(pomodoro.current?.phase === 'focus' ? pomodoroLeft() : runningSeconds())}</span>
      <button type="button" class="tap grid h-7 w-7 place-items-center rounded-full {pomodoro.current ? 'bg-indigo-500/25 text-indigo-200' : 'text-zinc-400 hover:bg-zinc-800'}" aria-label="Pomodoro" aria-pressed={!!pomodoro.current} title={pomodoro.current ? tr('Pomodoro is on') : tr('Pomodoro: {focus} minutes, then a break', { focus: pomodoro.lengths.focus })} onclick={() => (pomodoro.current ? setPomodoro(null) : startRound())}>
        <Icon name="timer" cls="w-3.5 h-3.5" />
      </button>
      <button type="button" class="tap grid h-7 w-7 place-items-center rounded-full text-rose-300 hover:bg-rose-500/15" aria-label={tr('Stop the timer')} title={tr('Stop')} onclick={() => stopTimer()}>
        <Icon name="stop" cls="w-3.5 h-3.5" />
      </button>
    </div>
  {/if}

  <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-3">
    {#if loaded}
      <TasksWidget {tasks} {today} {courseName} onAdd={addTask} onComplete={completeTask} />
    {:else}
      <p class="py-8 text-center text-xs text-zinc-600">{tr('Loading…')}</p>
    {/if}
  </div>
</div>
