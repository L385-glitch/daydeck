// Work-time logger: every "start"/"stop" button press is stored as an event.
// Events are paired per day into work blocks and kept for one week, so a
// forgotten end-of-day "stop" can still be read off the log later.
import { db } from '../db.js';

const RETENTION_DAYS = 7;

const pad = (n) => String(n).padStart(2, '0');
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Pair a day's chronological events into blocks: start→stop. An unmatched start stays open. */
function toBlocks(events) {
  const blocks = [];
  let cur = null;
  for (const e of events) {
    if (e.type === 'start') {
      if (cur) blocks.push(cur);
      cur = { start: e.at, stop: null };
    } else if (cur) {
      cur.stop = e.at;
      blocks.push(cur);
      cur = null;
    }
  }
  if (cur) blocks.push(cur);
  return blocks;
}

function record(type) {
  const now = new Date();
  db.prepare('INSERT INTO work_events (type, at, day) VALUES (?, ?, ?)').run(type, now.toISOString(), localDay(now));
}

export default async function (app) {
  app.get('/api/work', () => {
    const now = new Date();
    const days = [];
    for (let i = 0; i < RETENTION_DAYS; i++) {
      days.push(localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
    }
    const oldest = days[days.length - 1];
    // Keep only the retention window (today + the previous RETENTION_DAYS-1 days)
    db.prepare('DELETE FROM work_events WHERE day < ?').run(oldest);

    const rows = db
      .prepare('SELECT type, at, day FROM work_events WHERE day >= ? ORDER BY day ASC, at ASC, id ASC')
      .all(oldest);
    const byDay = new Map();
    for (const r of rows) {
      if (!byDay.has(r.day)) byDay.set(r.day, []);
      byDay.get(r.day).push(r);
    }
    const today = localDay(now);
    return {
      days: days.map((day) => {
        const blocks = toBlocks(byDay.get(day) || []);
        return {
          day,
          is_today: day === today,
          blocks,
          working: blocks.length > 0 && blocks[blocks.length - 1].stop === null,
        };
      }),
    };
  });

  app.post('/api/work/start', () => {
    record('start');
    return { ok: true };
  });

  app.post('/api/work/stop', () => {
    record('stop');
    return { ok: true };
  });
}
