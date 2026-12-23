// The Pomodoro: focus rounds with short breaks on top of the Quests timer.
// Its phase is kept on this device; the time itself is the server-side timer.
// Runs from the Shell (runPomodoro), so a round ends on time on every page,
// not only while the Focus tab is open.
import { resolveId } from './offline.js';
import { timer, watchTimer, stopTimer } from './quests.svelte.js';
import { toast } from './toast.svelte.js';

const KEY = 'daydeck-pomodoro';
const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
};

// current: { entryId, phase: 'focus' | 'break', endsAt, focusMin, breakMin } or null
export const pomodoro = $state({ current: read(), notice: '' });

export function setPomodoro(value) {
  pomodoro.current = value;
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

export function startRound(entryId, { focus, break: pause }) {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  pomodoro.notice = '';
  setPomodoro({ entryId, phase: 'focus', endsAt: Date.now() + focus * 60000, focusMin: focus, breakMin: pause });
}

/** Seconds left in the current phase. */
export const pomodoroLeft = () => (pomodoro.current ? Math.max(0, Math.round((pomodoro.current.endsAt - timer.now) / 1000)) : 0);

function announce(title, body) {
  pomodoro.notice = `${title} ${body}`;
  if (!window.location.hash.startsWith('#/quests/focus')) {
    toast({ text: `${title} ${body}`, action: { label: 'Open Focus', run: () => (window.location.hash = '#/quests/focus') }, timeout: 30_000 });
  }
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

// Is this the running entry? (One started offline gets its real id later.)
const isRunning = (id) => !!timer.running && resolveId(timer.running.id) === resolveId(id);

/** Call once while setting up a component that is always there (it uses $effect). */
export function runPomodoro() {
  $effect(() => (pomodoro.current ? watchTimer() : undefined));

  // Phase changes (also catches up after Daydeck was closed).
  $effect(() => {
    const p = pomodoro.current;
    if (!p || timer.now < p.endsAt) return;
    if (p.phase === 'focus') {
      if (!timer.loaded) return; // know first whether its timer still runs
      if (isRunning(p.entryId)) stopTimer(new Date(p.endsAt).toISOString()).catch(() => {});
      setPomodoro({ ...p, phase: 'break', endsAt: p.endsAt + p.breakMin * 60000 });
      announce('Time for a break.', `${p.breakMin} minutes, then the next round.`);
    } else {
      setPomodoro(null);
      announce('Break over.', 'Ready for the next round?');
    }
  });
  // A round whose timer was stopped (its task done, or from another device) ends too.
  $effect(() => {
    const p = pomodoro.current;
    if (p?.phase === 'focus' && timer.loaded && timer.now < p.endsAt && !isRunning(p.entryId)) setPomodoro(null);
  });
}
