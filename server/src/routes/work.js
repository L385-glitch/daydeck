import { db, setting, setSetting } from '../db.js';

// Work time logger: a "Start work" / "Stop work" toggle records the press
// timestamps as work blocks (start -> stop). Blocks are kept for four weeks and
// can be adjusted manually (edit a day's blocks) or wiped (reset all).
//
// Monthly target: hours_per_day x days_per_week x (days in month / 7).
// Defaults: 8.5 h/day, 2 days/week.

const RETENTION_DAYS = 28;
const DEFAULT_HOURS_PER_DAY = 8.5;
const DEFAULT_DAYS_PER_WEEK = 2;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function dayBlocks(day) {
  return db
    .prepare('SELECT id, day, start, stop FROM work_blocks WHERE day = ? ORDER BY start ASC, id ASC')
    .all(day);
}

function buildDay(day, isToday) {
  const blocks = dayBlocks(day).map((b) => ({ id: b.id, start: b.start, stop: b.stop }));
  return { day, is_today: isToday, blocks, working: blocks.some((b) => b.stop === null) };
}

function lastOpenBlock(day) {
  return db
    .prepare('SELECT * FROM work_blocks WHERE day = ? AND stop IS NULL ORDER BY start DESC, id DESC LIMIT 1')
    .get(day);
}

function hoursPerDay() {
  const v = parseFloat(setting('work_hours_per_day'));
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_HOURS_PER_DAY;
}

function daysPerWeek() {
  const v = parseFloat(setting('work_days_per_week'));
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_DAYS_PER_WEEK;
}

/**
 * { month, target_hours, worked_hours, diff_hours, prorated_hours, pace_diff_hours }
 * for the month containing `day`.
 *
 * target_hours  — full month: hours/day x days/week x (days in month / 7)
 * worked_hours  — logged (finished) blocks so far this month
 * diff_hours    — worked - target (final verdict, meaningful at month end)
 * prorated_hours— target scaled to the days elapsed up to `day` (inclusive)
 * pace_diff     — worked - prorated (are you ahead/behind pace right now)
 */
function monthSummary(day) {
  const [y, m, d] = day.split('-').map(Number);
  const prefix = `${day.slice(0, 7)}-`;
  const rows = db
    .prepare('SELECT day, start, stop FROM work_blocks WHERE day LIKE ?')
    .all(`${prefix}%`);
  const workedMs = rows.reduce((sum, b) => (b.stop ? sum + (new Date(b.stop) - new Date(b.start)) : sum), 0);
  const daysInMonth = new Date(y, m, 0).getDate();
  const target = (hoursPerDay() * daysPerWeek() * daysInMonth) / 7;
  const prorated = (target * d) / daysInMonth;
  const worked = workedMs / 3600000;
  const r2 = (n) => Math.round(n * 100) / 100;
  return {
    month: day.slice(0, 7),
    target_hours: r2(target),
    worked_hours: r2(worked),
    diff_hours: r2(worked - target),
    prorated_hours: r2(prorated),
    pace_diff_hours: r2(worked - prorated),
  };
}

export default async function (app) {
  // Four weeks of days (today + 27 previous), anything older pruned.
  // Pruning keeps the full current AND previous month, so the monthly
  // summary stays accurate until the month before last.
  app.get('/api/work', () => {
    const now = new Date();
    const days = [];
    for (let i = 0; i < RETENTION_DAYS; i++) {
      days.push(localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
    }
    const prevMonthFirst = localDay(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    db.prepare('DELETE FROM work_blocks WHERE day < ?').run(prevMonthFirst);
    const today = localDay(now);
    return {
      days: days.map((day) => buildDay(day, day === today)),
      month: monthSummary(today),
    };
  });

  // "Start work": open a block for today (no-op if one is already open).
  app.post('/api/work/start', () => {
    const day = localDay(new Date());
    if (lastOpenBlock(day)) return { ok: true };
    db.prepare('INSERT INTO work_blocks (day, start, stop) VALUES (?, ?, NULL)').run(day, new Date().toISOString());
    return { ok: true };
  });

  // "Stop work": close today's open block (no-op if none is open).
  app.post('/api/work/stop', () => {
    const day = localDay(new Date());
    const open = lastOpenBlock(day);
    if (!open) return { ok: true };
    db.prepare('UPDATE work_blocks SET stop = ? WHERE id = ?').run(new Date().toISOString(), open.id);
    return { ok: true };
  });

  // Manually replace a day's blocks: { day, blocks: [{ start, stop }] }.
  app.put('/api/work/day', (req, reply) => {
    const day = String(req.body?.day ?? '').slice(0, 10);
    if (!DAY_RE.test(day)) return reply.code(400).send({ error: 'day must be YYYY-MM-DD' });
    const blocks = Array.isArray(req.body?.blocks) ? req.body.blocks : null;
    if (!blocks) return reply.code(400).send({ error: 'blocks must be an array' });

    const cleaned = [];
    for (const b of blocks) {
      const start = b?.start ? new Date(b.start) : null;
      const stop = b?.stop ? new Date(b.stop) : null;
      if (!start || Number.isNaN(start.getTime())) return reply.code(400).send({ error: 'invalid start time' });
      if (stop && Number.isNaN(stop.getTime())) return reply.code(400).send({ error: 'invalid stop time' });
      if (stop && stop < start) return reply.code(400).send({ error: 'stop must be after start' });
      cleaned.push({ start: start.toISOString(), stop: stop ? stop.toISOString() : null });
    }

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM work_blocks WHERE day = ?').run(day);
      const ins = db.prepare('INSERT INTO work_blocks (day, start, stop) VALUES (?, ?, ?)');
      for (const b of cleaned) ins.run(day, b.start, b.stop);
    });
    tx();
    return buildDay(day, day === localDay(new Date()));
  });

  // Reset: delete every logged block.
  app.delete('/api/work', () => {
    const r = db.prepare('DELETE FROM work_blocks').run();
    return { ok: true, removed: r.changes };
  });

  // Monthly target settings: { hours_per_day, days_per_week }
  app.get('/api/work/settings', () => ({
    hours_per_day: hoursPerDay(),
    days_per_week: daysPerWeek(),
  }));

  app.patch('/api/work/settings', (req, reply) => {
    const body = req.body || {};
    const out = {};
    for (const [key, field] of [
      ['work_hours_per_day', 'hours_per_day'],
      ['work_days_per_week', 'days_per_week'],
    ]) {
      if (body[field] === undefined) continue;
      const v = parseFloat(body[field]);
      if (!Number.isFinite(v) || v <= 0 || v > 24) {
        return reply.code(400).send({ error: `${field} must be a number between 0 and 24` });
      }
      setSetting(key, String(v));
      out[field] = v;
    }
    return { ok: true, ...out };
  });
}
