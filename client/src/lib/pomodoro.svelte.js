// The Pomodoro: focus rounds with short breaks on top of the Quests timer.
// Its phase is kept on this device (shared by the main window and the menu-bar
// panel); the time itself is the server-side timer. Switched on and off in the
// focus view (components/quests/FocusView.svelte) and in the panel. Runs from the Shell
// (runPomodoro), so a round ends on time on every page. The server is told when
// each phase ends and sends that to the phone (server/src/modules/quests/pomodoro.js).
import { tr } from '../i18n/index.js';
import { api } from './api.js';
import { desktop } from './desktop.js';
import { resolveId } from './offline.js';
import { timer, watchTimer, startTimer, stopTimer } from './quests.svelte.js';
import { toast } from './toast.svelte.js';

const KEY = 'daydeck-pomodoro';
const LEN_KEY = 'daydeck-pomodoro-lengths';
const load = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key)) || null;
  } catch {
    return null;
  }
};
const store = (key, value) => {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    /* private mode */
  }
};

/** Focus / break in minutes, as offered in the focus view. */
export const LENGTHS = [
  { focus: 25, break: 5 },
  { focus: 45, break: 10 },
  { focus: 60, break: 15 },
];

// current: { round, entryId, taskId, questId, title, phase: 'focus' | 'break' | 'ready', endsAt, focusMin, breakMin } or null.
// 'ready' = the break is over and the next round hasn't been started yet.
export const pomodoro = $state({ current: load(KEY), lengths: load(LEN_KEY) || LENGTHS[0], push: null }); // push: does the phone get a message?
if (typeof window !== 'undefined') {
  // Switched on, off or on to the next phase in another window.
  window.addEventListener('storage', (e) => e.key === KEY && (pomodoro.current = load(KEY)));
}

export function setPomodoro(value) {
  const round = value?.round ?? pomodoro.current?.round;
  pomodoro.current = value;
  store(KEY, value);
  if (!round) return;
  api
    .post('/api/quests/pomodoro', value ? { round, phase: value.phase, left_ms: value.endsAt - Date.now(), break_ms: value.breakMin * 60000 } : { round, phase: null })
    .then((r) => (pomodoro.push = !!r?.push))
    .catch(() => {}); // offline: only this device tells
}

/** Can this device show a notification? Browsers only do over https (or on this computer). */
export const canNotify = () => !!desktop?.notify || ('Notification' in window && Notification.permission !== 'denied');

async function notify(title, body) {
  try {
    if (desktop?.notify) return void desktop.notify(title, body);
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    // Phones only allow it through the service worker.
    const sw = await navigator.serviceWorker?.getRegistration();
    if (sw?.showNotification) await sw.showNotification(title, { body, icon: '/icon-192.png', tag: 'pomodoro', renotify: true });
    else new Notification(title, { body, silent: false });
  } catch {
    /* ignore */
  }
}

/** Start a round on the running timer (from now), with the lengths used last or new ones. */
export function startRound(lengths = pomodoro.lengths) {
  const r = timer.running;
  if (!r) return;
  if (!desktop?.notify && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  pomodoro.lengths = { focus: lengths.focus, break: lengths.break };
  store(LEN_KEY, pomodoro.lengths);
  setPomodoro({
    round: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    entryId: r.id,
    taskId: r.task_id,
    questId: r.quest_id,
    title: r.title,
    phase: 'focus',
    endsAt: Date.now() + lengths.focus * 60000,
    focusMin: lengths.focus,
    breakMin: lengths.break,
  });
}

/** After a break: focus on the same quest again, in a new round. */
export async function nextRound() {
  const p = pomodoro.current;
  if (!p?.questId && !p?.taskId) return setPomodoro(null);
  await startTimer(p.questId ? { quest_id: p.questId } : { task_id: p.taskId });
  startRound({ focus: p.focusMin, break: p.breakMin });
}

/** Seconds left in the current phase. */
export const pomodoroLeft = () => (pomodoro.current ? Math.max(0, Math.round((pomodoro.current.endsAt - timer.now) / 1000)) : 0);
/** In a break, or after it: the focus view stays although no timer is running. */
export const onBreak = () => pomodoro.current?.phase === 'break' || pomodoro.current?.phase === 'ready';

function announce(title, body, action = null) {
  // The focus view and the panel say it already.
  if (!/^#\/(quests(\/home)?(\?|$)|panel)/.test(window.location.hash)) toast({ text: `${title} ${body}`, action, timeout: 30_000 });
  notify(title, body);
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

// Is this the running entry? (One started offline gets its real id later.)
const isRunning = (id) => !!timer.running && resolveId(timer.running.id) === resolveId(id);

/**
 * Call once while setting up a component that is always there (it uses $effect).
 * The menu-bar panel runs one too, a few seconds late (`lateMs`): it only steps
 * in when the main window is closed.
 */
export function runPomodoro(lateMs = 0) {
  $effect(() => (pomodoro.current ? watchTimer() : undefined));

  // Phase changes (also catches up after Daydeck was closed).
  $effect(() => {
    const p = pomodoro.current;
    if (!p || p.phase === 'ready' || timer.now < p.endsAt + lateMs) return;
    if (lateMs && load(KEY)?.phase !== p.phase) return void (pomodoro.current = load(KEY)); // the main window did it
    if (p.phase === 'focus') {
      if (!timer.loaded) return; // know first whether its timer still runs
      if (isRunning(p.entryId)) stopTimer(new Date(p.endsAt).toISOString()).catch(() => {});
      setPomodoro({ ...p, phase: 'break', endsAt: p.endsAt + p.breakMin * 60000 });
      announce(tr('Time for a break.'), tr('{breakMin} minutes, then the next round.', { breakMin: p.breakMin }));
    } else {
      setPomodoro({ ...p, phase: 'ready' });
      announce(tr('Break over.'), tr('Ready for the next round?'), p.questId || p.taskId ? { label: tr('Next round'), run: () => nextRound().catch(() => {}) } : null);
    }
  });
  // A round ends too when its timer was stopped (its quest completed, or from another
  // device), and a break when something else is being timed.
  $effect(() => {
    const p = pomodoro.current;
    if (!p || !timer.loaded) return;
    if (p.phase === 'focus' ? timer.now < p.endsAt && !isRunning(p.entryId) : timer.running && !isRunning(p.entryId)) setPomodoro(null);
  });
}
