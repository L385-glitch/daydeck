import { db, setting, setSetting } from '../db.js';

// Work time logger: a "Start work" / "Stop work" toggle records the press
// timestamps as work blocks (start -> stop). Blocks are kept for ~5 weeks and
// can be adjusted manually (edit a day's blocks) or wiped (reset all).
//
// Overtime is tracked WEEKLY (Mon-Sun), which is how the contract is framed:
// a weekly target (default hours_per_day x days_per_week = 16.8h; set the
// exact contractual figure, e.g. 16.81h) and overtime = logged - target.
// Each finished week's net is snapshotted into work_week_nets while its
// blocks are still in retention, so the cumulative overtime balance survives
// the pruning of old logs. (The old code recomputed the balance from
// live blocks only: every month, the previous month's net silently shrank as
// its logs aged out, producing a large fake "overtime debt".)
//
// Monthly target (matches the employer's quota): hours_per_day x days_per_week
// x 4.4 weeks — the standard monthly-quota formula (e.g. 8.4h x 2d x 4.4 =
// 73.92h, exactly what the employer billed for September 2026).
// Pace: a LIVE projection of the month-end total — hours worked so far plus
// the remaining Tue/Thu workdays this month at the contracted h/day, assuming
// a regular schedule continues to the end of the month.
// Defaults: 8.4 h/day, 2 days/week (8.4 x 2 x 4.4 = 73.92h, matching the
// employer's September quota). Change in settings if your contract differs.
const RETENTION_WEEKS = 5; // current week + 4 previous, Monday-aligned
const WEEK_LIST_SIZE = 8; // weeks shown in the weekly overtime list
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

/** Weekly target: per-week override, else the weekly-target setting, else h/day x days/week. */
function weeklyTarget(week) {
  const row = db.prepare('SELECT hours FROM work_week_targets WHERE week = ?').get(week);
  if (row && Number.isFinite(row.hours) && row.hours > 0) return row.hours;
  const v = parseFloat(setting('work_weekly_target'));
  if (Number.isFinite(v) && v > 0) return v;
  return hoursPerDay() * daysPerWeek();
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

// --- week helpers (Mon-Sun weeks, ISO calendar week numbering) ---

/** Monday of the Mon-Sun week containing `day` ("YYYY-MM-DD"). */
function weekMonday(day) {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
  return localDay(dt);
}

/** Sunday of the week whose Monday is `mondayIso`. */
function weekSunday(mondayIso) {
  const [y, m, d] = mondayIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12);
  dt.setDate(dt.getDate() + 6);
  return localDay(dt);
}

/** ISO calendar week key ("YYYY-Www") for a day; sorts chronologically as text. */
function weekKey(day) {
  const mon = weekMonday(day);
  const [y, m, d] = mon.split('-').map(Number);
  const thuUtc = Date.UTC(y, m - 1, d + 3); // ISO weeks are named by their Thursday
  const year = new Date(thuUtc).getUTCFullYear(); // ISO week-year = the Thursday's year
  const jan4Utc = Date.UTC(year, 0, 4); // Jan 4 is always inside ISO week 1
  const week = 1 + Math.round((thuUtc - jan4Utc) / 604800000);
  return `${year}-W${pad(week)}`;
}

/** Finished logged hours for the week whose Monday is `mondayIso`. */
function weekLogged(mondayIso) {
  const rows = db
    .prepare('SELECT start, stop FROM work_blocks WHERE day >= ? AND day <= ?')
    .all(mondayIso, weekSunday(mondayIso));
  return rows.reduce((sum, b) => (b.stop ? sum + (new Date(b.stop) - new Date(b.start)) : sum), 0) / 3600000;
}

/**
 * Snapshot finished weeks into work_week_nets BEFORE their blocks are pruned,
 * then prune. Every week present in work_blocks is snapshotted (no lower
 * bound), so nothing is ever deleted without a record — including
 * data that predates this feature. The cutoff is Monday-aligned (current week +
 * RETENTION_WEEKS-1 previous), so a week never straddles it and each snapshot
 * is computed from a complete week. Snapshots are recomputed on
 * every visit while a week is still live, so manual day edits propagate; once
 * pruned, the snapshot is that week's permanent record and keeps the
 * cumulative overtime balance correct.
 */
function snapshotAndPrune(now) {
  const today = localDay(now);
  const currentWeek = weekKey(today);
  const monday = new Date(`${weekMonday(today)}T12:00:00`);
  monday.setDate(monday.getDate() - (RETENTION_WEEKS - 1) * 7);
  const cutoff = localDay(monday); // oldest retained Monday

  const snap = db.prepare(
    'INSERT INTO work_week_nets (week, net) VALUES (?, ?) ON CONFLICT(week) DO UPDATE SET net = excluded.net'
  );

  const tx = db.transaction(() => {
    const mondays = new Set(db.prepare('SELECT DISTINCT day FROM work_blocks').all().map((r) => weekMonday(r.day)));
    for (const mondayIso of mondays) {
      const key = weekKey(mondayIso);
      if (key >= currentWeek) continue; // the current week stays live
      const logged = weekLogged(mondayIso);
      if (logged <= 0) {
        // Nothing actually worked that week: no overtime, no debt. Drop any
        // stale snapshot (e.g. after a manual day edit cleared the week).
        db.prepare('DELETE FROM work_week_nets WHERE week = ?').run(key);
        continue;
      }
      snap.run(key, r2(logged - weeklyTarget(key)));
    }
    db.prepare('DELETE FROM work_blocks WHERE day < ?').run(cutoff);
  });
  tx();
}

/**
 * Weekly overtime: the last WEEK_LIST_SIZE weeks (newest first), each with
 * logged hours, target and overtime (logged - target). Weeks whose blocks were
 * pruned are reconstructed from the work_week_nets snapshots, so finished
 * weeks are never lost from the balance.
 *
 * { current_week, overtime_total_hours, weeks: [{ week, monday, sunday,
 *   target_hours, logged_hours, overtime_hours, snapshot }] }
 */
function weeklySummary(now) {
  const today = localDay(now);
  const currentWeek = weekKey(today);

  const snaps = db.prepare('SELECT week, net FROM work_week_nets ORDER BY week DESC').all();
  const snapByWeek = new Map(snaps.map((s) => [s.week, s.net]));

  const weeks = [];
  const monday = new Date(`${weekMonday(today)}T12:00:00`);
  for (let i = 0; i < WEEK_LIST_SIZE; i++) {
    const mondayIso = localDay(monday);
    const key = weekKey(mondayIso);
    const target = weeklyTarget(key);
    let logged, overtime, snapshot = false;
    if (key === currentWeek) {
      logged = weekLogged(mondayIso);
      overtime = logged - target;
    } else if (snapByWeek.has(key)) {
      overtime = snapByWeek.get(key);
      logged = overtime + target;
      snapshot = true;
    } else {
      logged = weekLogged(mondayIso);
      // A week with no logs at all was never worked — it must not count as
      // -target of fake overtime debt. Only weeks you actually logged hours
      // in are measured against the target.
      overtime = logged > 0 ? logged - target : 0;
    }
    weeks.push({
      week: key,
      monday: mondayIso,
      sunday: weekSunday(mondayIso),
      target_hours: r2(target),
      logged_hours: r2(logged),
      overtime_hours: r2(overtime),
      snapshot,
    });
    monday.setDate(monday.getDate() - 7);
  }

  // Cumulative overtime balance: every FINISHED week's snapshot. The current
  // week is deliberately excluded — mid-week it would swing the total by
  // a fake -target debt; its live figure is shown in its own row.
  const snapTotal = snaps.reduce((s, r) => (r.week < currentWeek ? s + r.net : s), 0);
  return { current_week: currentWeek, overtime_total_hours: r2(snapTotal), weeks };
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
 * { month, target_hours, worked_hours, adjustment_hours, prorated_hours,
 *   projected_hours, pace_diff_hours } for the month containing `day`.
 *
 * target_hours    — the employer's quota: hours/day x days/week x 4.4
 * worked_hours    — logged (finished) blocks + adjustments this month
 * adjustment_hours— the manual correction for this month
 * prorated_hours  — target scaled to the days elapsed (a linear reference)
 * projected_hours — LIVE month-end projection: hours worked so far + the
 *                   remaining Tue/Thu workdays this month, each at the
 *                   contracted h/day, assuming a regular schedule to month end
 * pace_diff       — projected - target (this month's projected surplus/minus)
 *
 * Overtime itself is reported weekly (see weeklySummary); the monthly
 * card is about this month's pace only, so no fabricated multi-month debt.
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

  return {
    month,
    target_hours: r2(target),
    worked_hours: r2(worked + adjustment),
    adjustment_hours: r2(adjustment),
    prorated_hours: r2(prorated),
    projected_hours: r2(projected),
    pace_diff_hours: r2(projected - target),
  };
}

export default async function (app) {
  // Days shown: current week + 4 previous (Monday-aligned). Finished weeks are
  // snapshotted first, then older blocks are pruned, so the weekly overtime
  // balance stays accurate even after the logs themselves are gone.
  app.get('/api/work', () => {
    const now = new Date();
    snapshotAndPrune(now);
    const today = localDay(now);
    const oldest = new Date(`${weekMonday(today)}T12:00:00`);
    oldest.setDate(oldest.getDate() - (RETENTION_WEEKS - 1) * 7);
    const days = [];
    for (let i = 0; i < RETENTION_WEEKS * 7; i++) {
      const dt = new Date(oldest);
      dt.setDate(oldest.getDate() + i);
      const day = localDay(dt);
      if (day > today) break; // never list future days
      days.push(day);
    }
    days.reverse(); // newest first, as the UI expects
    return {
      days: days.map((day) => buildDay(day, day === today)),
      month: monthSummary(today),
      weekly: weeklySummary(now),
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

  // Reset: delete every logged block and the weekly overtime ledger built from them.
  app.delete('/api/work', () => {
    const r = db.prepare('DELETE FROM work_blocks').run();
    db.prepare('DELETE FROM work_week_nets').run();
    db.prepare('DELETE FROM work_week_targets').run();
    return { ok: true, removed: r.changes };
  });

  // Target settings: { hours_per_day, days_per_week, weekly_target }
  app.get('/api/work/settings', () => ({
    hours_per_day: hoursPerDay(),
    days_per_week: daysPerWeek(),
    weeks_per_month: WEEKS_PER_MONTH,
    weekly_target: weeklyTarget(weekKey(localDay(new Date()))),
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

  // Weekly overtime target: { default, overrides: [{ week, hours }] }
  app.get('/api/work/weekly-targets', () => ({
    default: weeklyTarget(weekKey(localDay(new Date()))),
    overrides: db.prepare('SELECT week, hours FROM work_week_targets ORDER BY week DESC').all(),
  }));

  // Default weekly target for weeks without an override (e.g. 16.81).
  app.patch('/api/work/weekly-targets', (req, reply) => {
    const v = parseFloat(req.body?.default);
    if (!Number.isFinite(v) || v <= 0 || v > 80) {
      return reply.code(400).send({ error: 'default must be a number between 0 and 80' });
    }
    setSetting('work_weekly_target', String(v));
    return { ok: true, default: v };
  });

  // { week: "YYYY-Www", hours } — override one week's target; 0 (or null) removes it.
  app.put('/api/work/weekly-targets', (req, reply) => {
    const week = String(req.body?.week ?? '');
    if (!/^\d{4}-W\d{2}$/.test(week)) return reply.code(400).send({ error: 'week must be YYYY-Www' });
    const hours = req.body?.hours === null || req.body?.hours === undefined ? 0 : parseFloat(req.body.hours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 80) {
      return reply.code(400).send({ error: 'hours must be a number between 0 and 80' });
    }
    if (hours === 0) {
      db.prepare('DELETE FROM work_week_targets WHERE week = ?').run(week);
    } else {
      db.prepare(
        'INSERT INTO work_week_targets (week, hours) VALUES (?, ?) ON CONFLICT(week) DO UPDATE SET hours = excluded.hours'
      ).run(week, hours);
    }
    return { ok: true, week, hours: r2(hours) };
  });

  // Manual hour adjustments per month (e.g. overtime that wasn't logged).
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
