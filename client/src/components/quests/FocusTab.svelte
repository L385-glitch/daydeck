<script>
  // Focus tab: one task, a big clock. Stopwatch by default; optional Pomodoro
  // (focus rounds with short breaks). The time itself is the server-side timer,
  // so it survives reloads and shows on other devices; the Pomodoro phase is
  // kept on this device.
  import Icon from '../Icon.svelte';
  import QuestChip from './QuestChip.svelte';
  import { api } from '../../lib/api.js';
  import { fmtDuration, todayIso, taskTitle } from '../../lib/util.js';
  import {
    loadQuests,
    questById,
    timer,
    watchTimer,
    loadTimer,
    startTimer,
    stopTimer,
    runningSeconds,
    fmtClock,
    entrySeconds,
    dayRange,
  } from '../../lib/quests.svelte.js';

  const MODE_KEY = 'daydeck-focus-mode';
  const POMO_KEY = 'daydeck-pomodoro'; // { entryId, phase: 'focus' | 'break', endsAt, focusMin, breakMin }
  const LEN_KEY = 'daydeck-pomodoro-lengths';
  const today = todayIso();

  const read = (k, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(k)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const write = (k, v) => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  };

  let mode = $state(read(MODE_KEY, 'stopwatch'));
  let lengths = $state(read(LEN_KEY, { focus: 25, break: 5 }));
  let pomo = $state(read(POMO_KEY, null));
  let tasks = $state([]);
  let entries = $state([]);
  let selected = $state(null);
  let busy = $state(false);
  let notice = $state('');

  $effect(() => watchTimer());
  $effect(() => write(MODE_KEY, mode));
  $effect(() => write(LEN_KEY, lengths));
  $effect(() => write(POMO_KEY, pomo));

  const fromHash = () => Number(new URLSearchParams((window.location.hash.split('?')[1] || '')).get('task')) || null;

  async function load() {
    const { from, to } = dayRange();
    try {
      const [t, e] = await Promise.all([
        api.get('/api/tasks'),
        api.get(`/api/quests/entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
        loadQuests(),
        loadTimer(),
      ]);
      tasks = t;
      entries = e;
    } catch {
      /* offline */
    }
    selected = timer.running?.task_id ?? fromHash() ?? selected ?? sorted()[0]?.id ?? null;
  }
  load();

  // Today's and overdue tasks first, then the rest.
  const sorted = () => {
    const rank = (t) => (t.due && t.due.slice(0, 10) <= today ? 0 : t.due ? 1 : 2);
    return [...tasks].sort((a, b) => rank(a) - rank(b) || (a.due || '').localeCompare(b.due || ''));
  };
  const task = $derived(tasks.find((t) => t.id === selected) || null);
  const running = $derived(!!timer.running && (!selected || timer.running.task_id === selected));
  const otherRunning = $derived(!!timer.running && selected && timer.running.task_id !== selected);

  // ---- Pomodoro ----
  const remaining = $derived(pomo ? Math.max(0, Math.round((pomo.endsAt - timer.now) / 1000)) : 0);

  function notify(title, body) {
    notice = `${title} ${body}`;
    try {
      if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, silent: false });
    } catch {
      /* ignore */
    }
    try {
      const ctx = new AudioContext();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
      o.connect(g).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.6);
    } catch {
      /* no audio */
    }
  }

  // Phase changes (also catches up after the page was closed).
  $effect(() => {
    if (!pomo || timer.now < pomo.endsAt || busy) return;
    if (pomo.phase === 'focus') {
      const endsAt = pomo.endsAt;
      const entryId = pomo.entryId;
      pomo = { ...pomo, phase: 'break', endsAt: endsAt + pomo.breakMin * 60000 };
      if (timer.running?.id === entryId) stopTimer(new Date(endsAt).toISOString()).then(load);
      notify('Time for a break.', `${pomo.breakMin} minutes, then the next round.`);
    } else {
      pomo = null;
      notify('Break over.', 'Ready for the next round?');
    }
  });
  // A Pomodoro whose timer was stopped elsewhere ends too.
  $effect(() => {
    if (pomo?.phase === 'focus' && timer.loaded && timer.running?.id !== pomo.entryId) pomo = null;
  });

  async function start() {
    if (!task) return;
    busy = true;
    notice = '';
    try {
      const r = await startTimer({ task_id: task.id, source: 'focus' });
      if (mode === 'pomodoro') {
        if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
        pomo = { entryId: r.id, phase: 'focus', endsAt: Date.now() + lengths.focus * 60000, focusMin: lengths.focus, breakMin: lengths.break };
      }
      await load();
    } finally {
      busy = false;
    }
  }

  async function stop() {
    busy = true;
    try {
      await stopTimer();
      pomo = null;
      await load();
    } finally {
      busy = false;
    }
  }

  async function finishTask() {
    if (!task) return;
    busy = true;
    try {
      if (timer.running?.task_id === task.id) await stopTimer();
      await api.patch(`/api/tasks/${task.id}`, { done: true });
      pomo = null;
      selected = null;
      await load();
    } finally {
      busy = false;
    }
  }

  const todayFor = (id) => {
    void timer.now;
    const { start, end } = dayRange();
    return entries.filter((e) => e.task_id === id).reduce((s, e) => s + entrySeconds(e, +start, +end, timer.now), 0);
  };
  const todayAll = $derived.by(() => {
    void timer.now;
    const { start, end } = dayRange();
    return entries.filter((e) => e.source === 'focus').reduce((s, e) => s + entrySeconds(e, +start, +end, timer.now), 0);
  });

  const clock = $derived(
    pomo?.phase === 'break' ? fmtClock(remaining) : mode === 'pomodoro' && pomo ? fmtClock(remaining) : fmtClock(running ? runningSeconds() : 0)
  );
  const quest = $derived(task ? questById(task.quest_id) : null);
</script>

<div class="mx-auto flex max-w-xl flex-col items-center py-4 text-center">
  <div class="flex rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-800" role="radiogroup" aria-label="Timer mode">
    {#each [['stopwatch', 'Stopwatch'], ['pomodoro', 'Pomodoro']] as [v, label] (v)}
      <button
        type="button"
        role="radio"
        aria-checked={mode === v}
        class="tap rounded-md px-3 py-1 text-xs font-medium {mode === v ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}"
        disabled={!!pomo}
        onclick={() => (mode = v)}
      >{label}</button>
    {/each}
  </div>
  {#if mode === 'pomodoro' && !pomo}
    <div class="mt-3 flex items-center gap-2 text-xs text-zinc-500">
      <label class="flex items-center gap-1">Focus <input class="input w-14 !px-2 !py-1 text-center" type="number" min="5" max="90" bind:value={lengths.focus} /> min</label>
      <label class="flex items-center gap-1">Break <input class="input w-14 !px-2 !py-1 text-center" type="number" min="1" max="30" bind:value={lengths.break} /> min</label>
    </div>
  {/if}

  <div class="mt-8 w-full">
    <select class="input w-full text-center" bind:value={selected} aria-label="Task to focus on" disabled={running || !!pomo}>
      {#if !tasks.length}<option value={null}>No open tasks</option>{/if}
      {#each sorted() as t (t.id)}
        <option value={t.id}>{taskTitle(t)}{t.due && t.due.slice(0, 10) <= today ? ' · today' : ''}</option>
      {/each}
    </select>
    {#if quest}<div class="mt-2"><QuestChip {quest} /></div>{/if}
  </div>

  <p class="mt-8 text-[11px] font-semibold uppercase tracking-[0.2em] {pomo?.phase === 'break' ? 'text-emerald-400' : 'text-zinc-500'}">
    {pomo?.phase === 'break' ? 'Break' : pomo ? 'Focus round' : running ? 'Focusing' : 'Ready'}
  </p>
  <p class="mt-2 font-mono text-6xl font-light tabular-nums text-zinc-100 sm:text-7xl" aria-live="off">{clock}</p>

  <div class="mt-8 flex flex-wrap items-center justify-center gap-2">
    {#if pomo?.phase === 'break'}
      <button type="button" class="btn btn-ghost ring-1 ring-zinc-700" onclick={() => (pomo = null)}>Skip break</button>
    {:else if running}
      <button type="button" class="btn bg-rose-500 text-white hover:bg-rose-400 px-6" onclick={stop} disabled={busy}><Icon name="stop" cls="w-4 h-4" /> Stop</button>
    {:else}
      <button type="button" class="btn btn-primary px-6" onclick={start} disabled={busy || !task}><Icon name="play" cls="w-4 h-4" /> Start</button>
    {/if}
    {#if task}
      <button type="button" class="btn btn-ghost ring-1 ring-zinc-700" onclick={finishTask} disabled={busy}><Icon name="check" cls="w-4 h-4" /> Task done</button>
    {/if}
  </div>

  {#if otherRunning}
    <p class="mt-4 text-xs text-amber-300">“{timer.running.title}” is being timed. Starting here stops it.</p>
  {/if}
  {#if notice}<p class="mt-4 text-sm text-emerald-300" role="status">{notice}</p>{/if}

  <p class="mt-10 text-xs text-zinc-500 tabular-nums">
    {#if task}On this task today: {fmtDuration(todayFor(task.id) * 1000)} · {/if}Focus time today: {fmtDuration(todayAll * 1000)}
  </p>
</div>
