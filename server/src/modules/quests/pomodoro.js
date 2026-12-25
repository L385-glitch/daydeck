// The Pomodoro's notifications on the phone. The rounds themselves run in the
// page (client/src/lib/pomodoro.svelte.js), but a page can't notify when it's
// asleep or served over plain http — so it tells the server when a phase ends,
// and the server sends the message through ntfy, if that is set up.
//
// One round at a time, kept in the settings so a restart doesn't lose it:
// { round, phase: 'focus' | 'break', ends (ms), break_ms, entry }.
// Whoever gets there first moves it on, the page or the timer here; each phase
// is announced once.
import { db, setting, setSetting, delSetting } from '../../db.js';
import { tr } from '../../i18n.js';
import { canPush, pushNow } from '../../notify.js';
import { runningEntry, stopRunning } from './timer.js';

const KEY = 'pomodoro';
const LATE_MS = 2 * 60 * 1000; // later than this (the server was off) nothing is sent
const EARLY_MS = 60 * 1000; // a timer stopped longer than this before the end was stopped by hand
const MAX_MS = 4 * 3600 * 1000;

let handle = null;

function read() {
  try {
    return JSON.parse(setting(KEY)) || null;
  } catch {
    return null;
  }
}

function write(state) {
  if (state) setSetting(KEY, JSON.stringify(state));
  else delSetting(KEY);
  arm();
}

const sayFocusDone = (s) => pushNow(tr('Time for a break.'), tr('{breakMin} minutes, then the next round.', { breakMin: Math.round(s.break_ms / 60000) }), { tag: 'coffee' });
const sayBreakOver = () => pushNow(tr('Break over.'), tr('Ready for the next round?'), { tag: 'tomato' });

/** Wait for the end of the current phase (also called at the start of the server). */
export function arm() {
  clearTimeout(handle);
  const s = read();
  if (!s) return;
  handle = setTimeout(tick, Math.max(0, s.ends - Date.now()));
  handle.unref?.();
}

/** The current phase is over (exported for the tests). */
export function tick(now = Date.now()) {
  const s = read();
  if (!s) return;
  if (s.ends > now) return arm();
  const say = now - s.ends < LATE_MS;
  if (s.phase === 'focus') {
    // Stopped by hand, maybe on another device: no break either.
    const e = db.prepare('SELECT ended_at FROM time_entries WHERE id = ?').get(s.entry);
    if (!e || (e.ended_at && Date.parse(e.ended_at) < s.ends - EARLY_MS)) return write(null);
    if (say) sayFocusDone(s);
    write({ ...s, phase: 'break', ends: s.ends + s.break_ms });
  } else {
    // The page never came back to stop the round's timer: it ended with the round.
    if (runningEntry()?.id === s.entry) stopRunning(s.ends - s.break_ms);
    if (say && !runningEntry()) sayBreakOver(); // else something else is being focused on
    write(null);
  }
}

const span = (v) => Math.min(MAX_MS, Math.max(0, Number(v) || 0));

export default async function (app) {
  // { round, phase, left_ms, break_ms }: a round started ('focus'), its break
  // started ('break'), the break is over ('ready') or it was switched off
  // (null). Time left instead of a clock time: the clocks may differ.
  app.post('/api/quests/pomodoro', (req, reply) => {
    const { round, phase = null, left_ms, break_ms } = req.body || {};
    if (typeof round !== 'string' || !round || round.length > 40) return reply.code(400).send({ error: 'round is required' });
    if (![null, 'focus', 'break', 'ready'].includes(phase)) return reply.code(400).send({ error: 'unknown phase' });
    const cur = read();
    const ends = Date.now() + span(left_ms);
    if (phase === 'focus') {
      const running = runningEntry();
      if (running) write({ round, phase, ends, break_ms: span(break_ms), entry: running.id });
    } else if (cur?.round === round) {
      if (phase === 'break' && cur.phase === 'focus') {
        sayFocusDone(cur);
        write({ ...cur, phase, ends });
      } else if (phase === 'ready') {
        if (cur.phase === 'break') sayBreakOver();
        write(null);
      } else if (phase === null) write(null);
    }
    return { ok: true, push: canPush() }; // push: the phone will hear about it
  });
}
