// Shared state of the Quests section (ROADMAP.md, Phase 4): the quest list
// and small helpers used by its tabs and by the quest chips on tasks.
import { tr } from '../i18n/index.js';
import { api } from './api.js';
import { overlay } from './offlineView.js';
import { addDays } from './util.js';

// Daydeck's own palette for quests (same family as the calendar colours).
export const QUEST_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7', '#ec4899', '#84cc16', '#f97316', '#14b8a6'];

// known: the list really came from the server (or its offline copy), so an empty one means "no quests yet".
export const quests = $state({ list: [], loaded: false, known: false });

// "Full day" of the time log, kept in this browser.
const FULL_DAY_KEY = 'daydeck.quests.fullDay';
export const questGrid = $state({
  fullDay: (() => {
    try {
      return localStorage.getItem(FULL_DAY_KEY) === '1';
    } catch {
      return false;
    }
  })(),
});
export function toggleQuestFullDay() {
  questGrid.fullDay = !questGrid.fullDay;
  try {
    localStorage.setItem(FULL_DAY_KEY, questGrid.fullDay ? '1' : '0');
  } catch {
    /* private mode */
  }
}

/** Monday 00:00 (local) of the week containing `ref`, and the week after it. */
export function weekRange(ref = new Date()) {
  const monday = addDays(ref, -((ref.getDay() + 6) % 7));
  const next = addDays(monday, 7);
  return { monday, next, from: monday.toISOString(), to: next.toISOString() };
}

/** Load all quests, with the time tracked in the current week (range_seconds). */
export async function loadQuests() {
  const { from, to } = weekRange();
  try {
    quests.list = await api.get(`/api/quests?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    quests.known = true;
  } catch {
    /* offline without cache, or the section is off */
  } finally {
    quests.loaded = true;
  }
  return quests.list;
}

export const questById = (id) => (id ? quests.list.find((q) => q.id === Number(id)) : null) || null;
/** Is time tracked on this quest? (Older servers don't say: then yes.) */
export const tracksTime = (q) => !!q && q.track_time !== 0;
/** The quests you can focus on (active, with "Track time" on), by end date. */
export const focusable = () =>
  quests.list
    .filter((q) => q.status === 'active' && tracksTime(q))
    .sort((a, b) => (a.ends_on || '9999').localeCompare(b.ends_on || '9999') || a.sort_order - b.sort_order || a.id - b.id);
/** Seconds as hours for quest stats: 0 → "0 h", 2700 → "45 m", 16200 → "4.5 h". */
export function fmtHours(seconds) {
  const s = Number(seconds) || 0;
  if (s > 0 && s < 3600) return tr('{m} m', { m: Math.round(s / 60) });
  return `${Math.round((s / 3600) * 10) / 10} h`;
}

/** Days from today until an ISO date (negative = past). */
export function daysUntil(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const today = new Date();
  const a = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(y, m - 1, d) - a) / 86400000);
}

// ---------- the timer (one at a time, kept on the server) ----------

export const timer = $state({ running: null, loaded: false, now: Date.now() });

let tickHandle = null;
let pollHandle = null;
let users = 0;

/** Ask the server what's running (also picks up timers started on another device). */
export async function loadTimer() {
  try {
    const r = await api.get('/api/quests/timer');
    timer.running = r.running;
  } catch {
    /* offline: keep the last known state */
  } finally {
    timer.loaded = true;
  }
  return timer.running;
}

// Completing a task stops its timer (on the server): show that right away.
const onTaskChanged = (e) => timer.running && /^\/api\/(tasks|study\/items|reminders)\//.test(e.detail?.path || '') && loadTimer();
// Back on this device: maybe started or stopped on another one meanwhile.
const onShown = () => !document.hidden && loadTimer();
const onQueued = () => (timer.running = overlay('/api/quests/timer', { running: timer.running }).running); // offline

/**
 * Keep `timer.now` ticking every second and the running state fresh every
 * 20 s while something on screen shows the timer. Returns a stop function
 * (use it as an $effect's cleanup).
 */
export function watchTimer() {
  users++;
  if (users === 1) {
    loadTimer();
    tickHandle = setInterval(() => (timer.now = Date.now()), 1000);
    pollHandle = setInterval(onShown, 20_000);
    document.addEventListener('visibilitychange', onShown);
    window.addEventListener('daydeck:changed', onTaskChanged);
    window.addEventListener('daydeck:queue', onQueued);
  }
  return () => {
    users--;
    if (users === 0) {
      clearInterval(tickHandle);
      clearInterval(pollHandle);
      document.removeEventListener('visibilitychange', onShown);
      window.removeEventListener('daydeck:changed', onTaskChanged);
      window.removeEventListener('daydeck:queue', onQueued);
    }
  };
}

/** Start timing ({ quest_id }). Stops the running one. */
export async function startTimer(body) {
  const r = await api.post('/api/quests/timer/start', body);
  if (r?.running) timer.running = r.running;
  else if (r?.queued) timer.running = overlay('/api/quests/timer', { running: timer.running }).running;
  timer.now = Date.now();
  return timer.running;
}

/** Stop focusing (optionally at an earlier moment, e.g. a Pomodoro's end). */
export async function stopTimer(endedAt = null) {
  const r = await api.post('/api/quests/timer/stop', endedAt ? { ended_at: endedAt } : {});
  timer.running = null;
  return r?.stopped || null;
}

/** Focus on a quest: starts its timer and shows the focus view (Quests → Home). */
export async function focusOn(quest) {
  await startTimer({ quest_id: quest.id });
  if (!/^#\/panel/.test(window.location.hash)) window.location.hash = '#/quests/home';
}

/** Seconds the running timer has been going (0 when none). */
export const runningSeconds = () =>
  timer.running ? Math.max(0, Math.floor((timer.now - Date.parse(timer.running.started_at)) / 1000)) : 0;

/** 3725 → "1:02:05", 125 → "2:05". */
export function fmtClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Seconds of an entry inside [fromMs, toMs); a running entry counts up to now. */
export function entrySeconds(e, fromMs = -Infinity, toMs = Infinity, now = Date.now()) {
  const s = Date.parse(e.started_at);
  const end = e.ended_at ? Date.parse(e.ended_at) : now;
  const a = Math.max(s, fromMs);
  const b = Math.min(end, toMs);
  return b > a ? (b - a) / 1000 : 0;
}

/** Local midnight of a day and of the next one, as ISO instants. */
export function dayRange(d = new Date()) {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return { start, end, from: start.toISOString(), to: end.toISOString() };
}
