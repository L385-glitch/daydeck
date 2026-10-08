import { db, setting, setSetting } from '../db.js';

// Work time logger: a "Start work" / "Stop work" toggle records the press
// timestamps as work blocks (start -> stop). Blocks are kept for four weeks and
// can be adjusted manually (edit a day's blocks) or wiped (reset all).
//
// Monthly target (matches the employer's quota): hours_per_day x days_per_week
// x 4.4 weeks — the standard monthly-quota formula (e.g. 8.4h x 2d x 4.4 =
// 73.92h, exactly what the employer billed for September 2026).
// Pace: a LIVE projection of the month-end total — hours worked so far plus
// the remaining Tue/Thu workdays this month at the contracted h/day, assuming
// a regular schedule continues to the end of the month.
// Carryover: each month's net (worked + adjustments - target) rolls into the
// next month, so partially logged overtime can be fixed with a monthly
// adjustment and keeps flowing forward.
// Defaults: 8.4 h/day, 2 days/week (8.4 x 2 x 4.4 = 73.92h, matching the
// employer's September quota). Change in settings if your contract differs.
const RETENTION_DAYS = 28;
const DEFAULT_HOURS_PER_DAY = 8.4;
const DEFAULT_DAYS_PER_WEEK = 2;
const WEEKS_PER_MONTH = 4.4;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const r2 = (n) => Math.round(n * 100) / 100;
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

/** Monthly target = the employer's quota: hours/day x days/week x 4.4 weeks. */
function monthlyTarget() {
  return hoursPerDay() * daysPerWeek() * WEEKS_PER_MONTH;
}

function monthAdjustment(month) {
  const row = db.prepare('SELECT hours FROM work_adjustments WHERE month = ?').get(month);
  return row ? row.hours : 0;
}

/** Finished (logged) hours for a month, "YYYY-MM". */
function loggedHours(month) {
  const rows = db
    .prepare('SELECT start, stop FROM work_blocks WHERE day LIKE ?')
    .all(`${month}%`);
  return rows.reduce((sum, b) => (b.stop ? sum + (new Date(b.stop) - new Date(b.start)) : sum), 0) / 3600000;
}

/**
 * Number of contracted workdays (Tue + Thu) on or before `dayOfMonth` in
 * month `m0` (0-based). Used for the live projection: the schedule is fixed
 * to Tue/Thu, so "remaining workdays x h/day" is how much more is expected.
 */
function workdayCount(y, m0, dayOfMonth) {
  let n = 0;
  for (let d = 1; d <= dayOfMonth; d++) {
    const wd = new Date(y, m0, d).getDay();
    if (wd === 2 || wd === 4) n++;
  }
  return n;
}

/**
 * { month, target_hours, worked_hours, adjustment_hours, carryover_hours,
 *   diff_hours, prorated_hours, projected_hours, pace_diff_hours } for the
 * month containing `day`.
 *
 * target_hours    — the employer's quota: hours/day x days/week x 4.4
 * worked_hours    — logged (finished) blocks + adjustments this month
 * carryover_hours — net (worked + adjustments - target) of the previous month,
 *                   plus adjustments for older months (whose blocks are pruned)
 * diff_hours      — worked + adjustments - target + carryover (month-end balance)
 * prorated_hours  — target scaled to the days elapsed (a linear reference)
 * projected_hours — LIVE month-end projection: hours worked so far + the
 *                   remaining Tue/Thu workdays this month, each at the
 *                   contracted h/day, assuming a regular schedule to month end
 * pace_diff       — projected - target (this month's projected surplus/minus;
 *                   carryover is shown separately, not folded in)
 */
function monthSummary(day) {
  const [y, m1, d] = day.split('-').map(Number);
  const m0 = m1 - 1; // 0-based month index for Date (split gives 1-based)
  const month = day.slice(0, 7);
  const target = monthlyTarget();
  const daysInMonth = new Date(y, m0 + 1, 0).getDate();
  const prorated = target * (d / daysInMonth);
  const worked = loggedHours(month);
  const adjustment = monthAdjustment(month);

  // Live projection: assume the regular Tue/Thu schedule continues to the end
  // of the month. Each remaining workday adds the contracted hours/day.
  const workdaysSoFar = workdayCount(y, m0, d);
  const workdaysTotal = workdayCount(y, m0, daysInMonth);
  const remaining = Math.max(0, workdaysTotal - workdaysSoFar);
  const projected = worked + adjustment + remaining * hoursPerDay();

  // Carryover: previous month's net + adjustments for months before that.
  const prev = new Date(y, m0 - 1, 1); // first day of the previous month
  const prevMonth = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`;
  const prevNet = loggedHours(prevMonth) + monthAdjustment(prevMonth) - monthlyTarget();
  const olderAdj =
    db.prepare('SELECT COALESCE(SUM(hours), 0) AS s FROM work_adjustments WHERE month < ?').get(prevMonth).s;
  const carryover = prevNet + olderAdj;

  return {
    month,
    target_hours: r2(target),
    worked_hours: r2(worked + adjustment),
    adjustment_hours: r2(adjustment),
    carryover_hours: r2(carryover),
    diff_hours: r2(worked + adjustment - target + carryover),
    prorated_hours: r2(prorated),
    projected_hours: r2(projected),
    pace_diff_hours: r2(projected - target),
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
    weeks_per_month: WEEKS_PER_MONTH,
  }));

  app.patch('/api/work/settings', (req, reply) => {
    const body = req.body || {};
    const out = {};
    if (body.hours_per_day !== undefined) {
      const v = parseFloat(body.hours_per_day);
      if (!Number.isFinite(v) || v <= 0 || v > 24) {
        return reply.code(400).send({ error: 'hours_per_day must be a number between 0 and 24' });
      }
      setSetting('work_hours_per_day', String(v));
      out.hours_per_day = v;
    }
    if (body.days_per_week !== undefined) {
      const v = parseFloat(body.days_per_week);
      if (!Number.isFinite(v) || v <= 0 || v > 7) {
        return reply.code(400).send({ error: 'days_per_week must be a number between 0 and 7' });
      }
      setSetting('work_days_per_week', String(v));
      out.days_per_week = v;
    }
    return { ok: true, ...out };
  });

  // Manual hour adjustments per month (e.g. partially logged overtime).
  // GET -> { adjustments: [{ month, hours }] }
  app.get('/api/work/adjustments', () => ({
    adjustments: db.prepare('SELECT month, hours FROM work_adjustments ORDER BY month DESC').all(),
  }));

  // { month, hours } — upsert; hours 0 (or null) removes the adjustment.
  app.put('/api/work/adjustments', (req, reply) => {
    const month = String(req.body?.month ?? '');
    if (!/^\d{4}-\d{2}$/.test(month)) return reply.code(400).send({ error: 'month must be YYYY-MM' });
    const hours = req.body?.hours === null || req.body?.hours === undefined ? 0 : parseFloat(req.body.hours);
    if (!Number.isFinite(hours) || Math.abs(hours) > 200) {
      return reply.code(400).send({ error: 'hours must be a number between -200 and 200' });
    }
    if (hours === 0) {
      db.prepare('DELETE FROM work_adjustments WHERE month = ?').run(month);
    } else {
      db.prepare(
        'INSERT INTO work_adjustments (month, hours) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET hours = excluded.hours'
      ).run(month, hours);
    }
    return { ok: true, month, hours: r2(hours) };
  });
}
