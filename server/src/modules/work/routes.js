import { db, setting, setSetting } from '../../db.js';
import { madeAt, SKEW_MS } from '../../routes/helpers.js';

// Work time logger: "Start work" / "Stop work" record work blocks (start ->
// stop). Blocks are kept for ~5 weeks and can be edited per day or wiped.
//
// Overtime is tracked WEEKLY (Mon-Sun), which is how the contract is framed:
// overtime = logged - weekly target. A block counts for the day (and week) it
// started on, also when it runs past midnight.
//
// Each finished week is snapshotted into work_week_nets (net, logged, target)
// while its blocks are still retained, so the cumulative balance survives the
// pruning of old logs. Snapshots store the target they were measured against.
//
// The weekly target has a history (work_target_history): changing it applies
// from the current week on, so finished weeks keep their figures — unless the
// change is explicitly applied to past weeks too. Single weeks can still be
// overridden (work_week_targets).
//
// The ledger starts at a configurable week (setting `work_ledger_start`,
// "YYYY-Www"): earlier weeks are not listed and don't count toward the
// balance. Month adjustments count from the month of that week's Thursday on
// (ISO weeks belong to the month their Thursday is in). Existing installs keep
// 2026-W40 → 2026-10 (the original hardcoded start); new installs start the
// week Daydeck was first started. Weeks before the start keep their snapshots,
// so moving the start back and forth never loses history.
const RETENTION_WEEKS = 5; // current week + 4 previous, Monday-aligned
const WEEK_LIST_SIZE = 8; // weeks shown in the weekly overtime list
// Fallback contract for new installs (40 h/week). Existing installs had 8.4 × 2
// as the built-in default; the migration below stores that explicitly for them.
const DEFAULT_HOURS_PER_DAY = 8;
const DEFAULT_DAYS_PER_WEEK = 5;
const LEGACY_HOURS_PER_DAY = 8.4;
const LEGACY_DAYS_PER_WEEK = 2;
const LEGACY_LEDGER_START = '2026-W40';
const LEDGER_KEY = 'work_ledger_start';
const WEEK_RE = /^\d{4}-W\d{2}$/;
const MAX_BLOCK_HOURS = 24 * 7; // longer than a week is a mistake
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const r2 = (n) => Math.round(n * 100) / 100;

// ---- days ----------------------------------------------------------------------

/** The user's timezone (sent by the browser), else the container's. */
function userTz() {
  const tz = setting('user_tz');
  if (!tz) return undefined;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

/** Calendar day ("YYYY-MM-DD") of an instant in the user's timezone. */
function dayOf(instant = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: userTz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

/** Date arithmetic on "YYYY-MM-DD" keys (timezone-independent). */
function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Monday of the Mon-Sun week containing `day`. */
function weekMonday(day) {
  const [y, m, d] = day.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(day, -((dow + 6) % 7));
}

const weekSunday = (mondayIso) => addDays(mondayIso, 6);

/** Monday ("YYYY-MM-DD") of an ISO week key ("YYYY-Www"). */
function mondayOfWeek(key) {
  const [y, w] = key.split('-W').map(Number);
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const week1Monday = addDays(jan4.toISOString().slice(0, 10), -((jan4.getUTCDay() + 6) % 7));
  return addDays(week1Monday, (w - 1) * 7);
}

/** ISO calendar week key ("YYYY-Www"); sorts chronologically as text. */
function weekKey(day) {
  const [y, m, d] = weekMonday(day).split('-').map(Number);
  const thuUtc = Date.UTC(y, m - 1, d + 3); // ISO weeks are named by their Thursday
  const year = new Date(thuUtc).getUTCFullYear();
  const week = 1 + Math.round((thuUtc - Date.UTC(year, 0, 4)) / 604800000);
  return `${year}-W${pad(week)}`;
}

// ---- blocks ----------------------------------------------------------------------

function dayBlocks(day) {
  return db.prepare('SELECT id, day, start, stop FROM work_blocks WHERE day = ? ORDER BY start ASC, id ASC').all(day);
}

function buildDay(day, isToday) {
  const blocks = dayBlocks(day).map((b) => ({ id: b.id, start: b.start, stop: b.stop }));
  return { day, is_today: isToday, blocks, working: blocks.some((b) => b.stop === null) };
}

/** The running block, whatever day it started on (e.g. before midnight). */
function openBlock() {
  return db.prepare('SELECT * FROM work_blocks WHERE stop IS NULL ORDER BY start DESC, id DESC LIMIT 1').get();
}

/** Finished logged hours for the week whose Monday is `mondayIso`. */
function weekLogged(mondayIso) {
  const rows = db.prepare('SELECT start, stop FROM work_blocks WHERE day >= ? AND day <= ?').all(mondayIso, weekSunday(mondayIso));
  return rows.reduce((sum, b) => (b.stop ? sum + (new Date(b.stop) - new Date(b.start)) : sum), 0) / 3600000;
}

// ---- ledger start ------------------------------------------------------------------

function ledgerStartWeek() {
  const v = setting(LEDGER_KEY);
  return v && WEEK_RE.test(v) ? v : LEGACY_LEDGER_START;
}

/** Month ("YYYY-MM") of the start week's Thursday: adjustments count from here. */
function ledgerStartMonth() {
  return addDays(mondayOfWeek(ledgerStartWeek()), 3).slice(0, 7);
}

/** Has this install used Work before (blocks, history, settings)? */
function hasWorkData() {
  for (const t of ['work_blocks', 'work_week_nets', 'work_adjustments', 'work_week_targets', 'work_target_history']) {
    if (db.prepare(`SELECT 1 AS x FROM ${t} LIMIT 1`).get()) return true;
  }
  return !!db.prepare("SELECT 1 AS x FROM settings WHERE key LIKE 'work\\_%' ESCAPE '\\' LIMIT 1").get();
}

// ---- targets ---------------------------------------------------------------------

function hoursPerDay() {
  const v = parseFloat(setting('work_hours_per_day'));
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_HOURS_PER_DAY;
}

function daysPerWeek() {
  const v = parseFloat(setting('work_days_per_week'));
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_DAYS_PER_WEEK;
}

function legacyDefault() {
  const v = parseFloat(setting('work_weekly_target'));
  return Number.isFinite(v) && v > 0 ? v : hoursPerDay() * daysPerWeek();
}

/** Weekly target: per-week override, else the target in force that week. */
function weeklyTarget(week) {
  const row = db.prepare('SELECT hours FROM work_week_targets WHERE week = ?').get(week);
  if (row && Number.isFinite(row.hours) && row.hours > 0) return row.hours;
  const hist = db.prepare('SELECT hours FROM work_target_history WHERE from_week <= ? ORDER BY from_week DESC LIMIT 1').get(week);
  if (hist) return hist.hours;
  const first = db.prepare('SELECT hours FROM work_target_history ORDER BY from_week ASC LIMIT 1').get();
  return first ? first.hours : legacyDefault();
}

// ---- migrations ----------------------------------------------------------------------

(function migrate() {
  // Contract settings (once): existing installs keep the values that used to be
  // hardcoded; new installs start counting this week with the 40 h default.
  if (setting(LEDGER_KEY) === null) {
    if (hasWorkData()) {
      if (setting('work_hours_per_day') === null) setSetting('work_hours_per_day', String(LEGACY_HOURS_PER_DAY));
      if (setting('work_days_per_week') === null) setSetting('work_days_per_week', String(LEGACY_DAYS_PER_WEEK));
      setSetting(LEDGER_KEY, LEGACY_LEDGER_START);
    } else {
      setSetting(LEDGER_KEY, weekKey(dayOf()));
    }
  }
  const cols = new Set(db.prepare('PRAGMA table_info(work_week_nets)').all().map((c) => c.name));
  const tx = db.transaction(() => {
    if (db.prepare('SELECT COUNT(*) AS n FROM work_target_history').get().n === 0) {
      // Before the history existed one target applied to everything.
      db.prepare('INSERT INTO work_target_history (from_week, hours) VALUES (?, ?)').run(ledgerStartWeek(), legacyDefault());
    }
    if (!cols.has('logged')) db.exec('ALTER TABLE work_week_nets ADD COLUMN logged REAL');
    if (!cols.has('target')) db.exec('ALTER TABLE work_week_nets ADD COLUMN target REAL');
    // Older snapshots only stored the net: the target in force then is the
    // best record of what it was measured against.
    for (const r of db.prepare('SELECT week, net FROM work_week_nets WHERE logged IS NULL OR target IS NULL').all()) {
      const target = weeklyTarget(r.week);
      db.prepare('UPDATE work_week_nets SET target = ?, logged = ? WHERE week = ?').run(target, r2(r.net + target), r.week);
    }
  });
  tx();
})();

// ---- ledger ----------------------------------------------------------------------

/**
 * Snapshot finished weeks into work_week_nets, then prune blocks older than
 * the retention window. Snapshots are refreshed on every visit while a week's
 * blocks are retained, so day edits propagate; once pruned, the snapshot is
 * that week's permanent record.
 */
function snapshotAndPrune(now) {
  const today = dayOf(now);
  const currentWeek = weekKey(today);
  const cutoff = addDays(weekMonday(today), -(RETENTION_WEEKS - 1) * 7); // oldest retained Monday
  const snap = db.prepare(
    `INSERT INTO work_week_nets (week, net, logged, target) VALUES (?, ?, ?, ?)
     ON CONFLICT(week) DO UPDATE SET net = excluded.net, logged = excluded.logged, target = excluded.target`
  );
  const drop = db.prepare('DELETE FROM work_week_nets WHERE week = ?');

  const tx = db.transaction(() => {
    const mondays = new Set(db.prepare('SELECT DISTINCT day FROM work_blocks').all().map((r) => weekMonday(r.day)));
    for (const mondayIso of mondays) {
      const key = weekKey(mondayIso);
      if (key >= currentWeek) continue; // the current week stays live
      const logged = weekLogged(mondayIso);
      // A week without any work (holiday, sick): no overtime and no debt.
      // (Weeks before the ledger start are still snapshotted, just not counted,
      // so moving the start earlier brings them back.)
      if (logged <= 0) {
        drop.run(key);
        continue;
      }
      const target = weeklyTarget(key);
      snap.run(key, r2(logged - target), r2(logged), target);
    }
    // Never prune a running block, whatever its day.
    db.prepare('DELETE FROM work_blocks WHERE day < ? AND stop IS NOT NULL').run(cutoff);
  });
  tx();
}

function adjustmentTotal() {
  return db.prepare('SELECT COALESCE(SUM(hours), 0) AS total FROM work_adjustments WHERE month >= ?').get(ledgerStartMonth()).total;
}

/**
 * Weeks from the ledger start up to the current one (newest first, at most
 * WEEK_LIST_SIZE) with logged hours, target and overtime, plus the balance:
 * finished weeks + month adjustments (the current week is shown separately,
 * since mid-week it would count as a large fake debt).
 */
function weeklySummary(now) {
  const today = dayOf(now);
  const currentWeek = weekKey(today);
  const snaps = db.prepare('SELECT week, net, logged, target FROM work_week_nets ORDER BY week DESC').all();
  const snapByWeek = new Map(snaps.map((s) => [s.week, s]));
  const startWeek = ledgerStartWeek();

  const weeks = [];
  let monday = weekMonday(today);
  for (let i = 0; i < WEEK_LIST_SIZE; i++) {
    const key = weekKey(monday);
    if (key < startWeek) break;
    let target = weeklyTarget(key);
    let logged;
    let overtime;
    let snapshot = false;
    if (key === currentWeek) {
      logged = weekLogged(monday);
      overtime = logged - target;
    } else if (snapByWeek.has(key)) {
      const s = snapByWeek.get(key);
      ({ logged, target } = s);
      overtime = s.net;
      snapshot = true;
    } else {
      logged = weekLogged(monday);
      overtime = logged > 0 ? logged - target : 0;
    }
    weeks.push({
      week: key,
      monday,
      sunday: weekSunday(monday),
      current: key === currentWeek,
      target_hours: r2(target),
      logged_hours: r2(logged),
      overtime_hours: r2(overtime),
      snapshot,
    });
    monday = addDays(monday, -7);
  }

  const weeksBalance = snaps.reduce((s, r) => (r.week < currentWeek && r.week >= startWeek ? s + r.net : s), 0);
  const adjustments = adjustmentTotal();
  return {
    current_week: currentWeek,
    weeks_balance_hours: r2(weeksBalance),
    adjustments_hours: r2(adjustments),
    overtime_total_hours: r2(weeksBalance + adjustments),
    ledger_start_week: startWeek,
    ledger_start_month: ledgerStartMonth(),
    weeks,
  };
}

// ---- validation ------------------------------------------------------------------------

/** Clean a day's blocks: valid times, stop after start, ≤ 24 h, no overlaps, only the last may run. */
function cleanBlocks(blocks) {
  const out = [];
  for (const b of blocks) {
    const start = b?.start ? new Date(b.start) : null;
    const stop = b?.stop ? new Date(b.stop) : null;
    if (!start || Number.isNaN(start.getTime())) return { error: 'A block has an invalid start time' };
    if (stop && Number.isNaN(stop.getTime())) return { error: 'A block has an invalid end time' };
    if (stop && stop <= start) return { error: 'A block must end after it starts' };
    if (stop && stop - start > MAX_BLOCK_HOURS * 3600000) return { error: 'A block can be at most 7 days long' };
    if (!stop && start > new Date()) return { error: 'A running block cannot start in the future' };
    out.push({ start: start.toISOString(), stop: stop ? stop.toISOString() : null });
  }
  out.sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 0; i < out.length; i++) {
    if (!out[i].stop && i !== out.length - 1) return { error: 'Only the last block of a day can still be running' };
    if (i > 0 && out[i - 1].stop && out[i].start < out[i - 1].stop) return { error: 'Blocks overlap — the same time would count twice' };
  }
  return { blocks: out };
}

// ---- routes ------------------------------------------------------------------------

export default async function (app) {
  // Days shown: current week + 4 previous (Monday-aligned), newest first.
  app.get('/api/work', () => {
    const now = new Date();
    snapshotAndPrune(now);
    const today = dayOf(now);
    const days = [];
    for (let day = today, oldest = addDays(weekMonday(today), -(RETENTION_WEEKS - 1) * 7); day >= oldest; day = addDays(day, -1)) {
      days.push(buildDay(day, day === today));
    }
    const open = openBlock();
    return {
      today,
      now: now.toISOString(),
      days,
      open_block: open ? { id: open.id, day: open.day, start: open.start } : null,
      weekly: weeklySummary(now),
    };
  });

  // Start work: open a block for today (no-op if one is running, from any day).
  app.post('/api/work/start', (req) => {
    if (openBlock()) return { ok: true };
    // Pressed offline: count from then, but not into time already logged since.
    const lastStop = db.prepare('SELECT MAX(stop) AS stop FROM work_blocks').get().stop;
    const start = new Date(Math.max(madeAt(req), Math.min(Date.parse(lastStop) || 0, Date.now())));
    db.prepare('INSERT INTO work_blocks (day, start, stop) VALUES (?, ?, NULL)').run(dayOf(start), start.toISOString());
    return { ok: true };
  });

  // Stop work: close the running block, also when it started before midnight.
  app.post('/api/work/stop', (req) => {
    const open = openBlock();
    const at = madeAt(req);
    // Pressed offline before this block was started (on another device): not for this one.
    if (!open || at < Date.parse(open.start) - SKEW_MS) return { ok: true };
    db.prepare('UPDATE work_blocks SET stop = ? WHERE id = ?').run(new Date(Math.max(at, Date.parse(open.start))).toISOString(), open.id);
    return { ok: true };
  });

  // Replace a day's blocks: { day, blocks: [{ start, stop }] } (full ISO times;
  // a block that runs past midnight has a stop on the next date).
  app.put('/api/work/day', (req, reply) => {
    const day = String(req.body?.day ?? '').slice(0, 10);
    if (!DAY_RE.test(day)) return reply.code(400).send({ error: 'day must be YYYY-MM-DD' });
    if (day > dayOf()) return reply.code(400).send({ error: 'Future days cannot be logged' });
    if (!Array.isArray(req.body?.blocks)) return reply.code(400).send({ error: 'blocks must be an array' });
    const { blocks, error } = cleanBlocks(req.body.blocks);
    if (error) return reply.code(400).send({ error });
    const open = openBlock();
    if (blocks.some((b) => !b.stop) && open && open.day !== day) {
      return reply.code(400).send({ error: `Work is already running since ${open.day} — stop that first` });
    }
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM work_blocks WHERE day = ?').run(day);
      const ins = db.prepare('INSERT INTO work_blocks (day, start, stop) VALUES (?, ?, ?)');
      for (const b of blocks) ins.run(day, b.start, b.stop);
    });
    tx();
    return buildDay(day, day === dayOf());
  });

  // Reset: delete every logged block, the weekly snapshots and per-week
  // overrides. The weekly target and month adjustments are kept.
  app.delete('/api/work', () => {
    const r = db.prepare('DELETE FROM work_blocks').run();
    db.prepare('DELETE FROM work_week_nets').run();
    db.prepare('DELETE FROM work_week_targets').run();
    return { ok: true, removed: r.changes };
  });

  app.get('/api/work/settings', () => ({
    hours_per_day: hoursPerDay(),
    days_per_week: daysPerWeek(),
    weekly_target: weeklyTarget(weekKey(dayOf())),
    ledger_start_week: ledgerStartWeek(),
    ledger_start_monday: mondayOfWeek(ledgerStartWeek()),
    ledger_start_month: ledgerStartMonth(),
  }));

  app.patch('/api/work/settings', (req, reply) => {
    const body = req.body || {};
    const out = {};
    if (body.hours_per_day !== undefined) {
      const v = parseFloat(body.hours_per_day);
      if (!Number.isFinite(v) || v <= 0 || v > 24) return reply.code(400).send({ error: 'hours_per_day must be a number between 0 and 24' });
      setSetting('work_hours_per_day', String(v));
      out.hours_per_day = v;
    }
    if (body.days_per_week !== undefined) {
      const v = parseFloat(body.days_per_week);
      if (!Number.isFinite(v) || v <= 0 || v > 7) return reply.code(400).send({ error: 'days_per_week must be a number between 0 and 7' });
      setSetting('work_days_per_week', String(v));
      out.days_per_week = v;
    }
    // ledger_start: a day ("YYYY-MM-DD", its week is used) or a week key.
    if (body.ledger_start !== undefined) {
      const raw = String(body.ledger_start).trim();
      const week = WEEK_RE.test(raw) ? raw : DAY_RE.test(raw) ? weekKey(raw) : null;
      if (!week) return reply.code(400).send({ error: 'ledger_start must be a date (YYYY-MM-DD) or a week (YYYY-Www)' });
      if (week > weekKey(dayOf())) return reply.code(400).send({ error: 'The start cannot be in a future week' });
      setSetting(LEDGER_KEY, week);
      out.ledger_start_week = week;
      out.ledger_start_month = ledgerStartMonth();
    }
    return { ok: true, ...out };
  });

  // Weekly target: { default (in force this week), history, overrides }
  app.get('/api/work/weekly-targets', () => ({
    default: weeklyTarget(weekKey(dayOf())),
    history: db.prepare('SELECT from_week, hours FROM work_target_history ORDER BY from_week DESC').all(),
    overrides: db.prepare('SELECT week, hours FROM work_week_targets ORDER BY week DESC').all(),
  }));

  // { default, apply_to_past } — new target from this week on; with
  // apply_to_past also for every earlier week (snapshots are recomputed).
  app.patch('/api/work/weekly-targets', (req, reply) => {
    const v = parseFloat(req.body?.default);
    if (!Number.isFinite(v) || v <= 0 || v > 80) return reply.code(400).send({ error: 'The weekly target must be between 0 and 80 hours' });
    const current = weekKey(dayOf());
    const tx = db.transaction(() => {
      if (req.body?.apply_to_past) {
        db.prepare('DELETE FROM work_target_history').run();
        db.prepare('INSERT INTO work_target_history (from_week, hours) VALUES (?, ?)').run(ledgerStartWeek() < current ? ledgerStartWeek() : current, v);
        for (const s of db.prepare('SELECT week, logged FROM work_week_nets').all()) {
          if (db.prepare('SELECT 1 FROM work_week_targets WHERE week = ?').get(s.week)) continue; // explicit override wins
          db.prepare('UPDATE work_week_nets SET target = ?, net = ? WHERE week = ?').run(v, r2(s.logged - v), s.week);
        }
      } else {
        db.prepare('DELETE FROM work_target_history WHERE from_week > ?').run(current);
        db.prepare(
          'INSERT INTO work_target_history (from_week, hours) VALUES (?, ?) ON CONFLICT(from_week) DO UPDATE SET hours = excluded.hours'
        ).run(current, v);
      }
    });
    tx();
    setSetting('work_weekly_target', String(v));
    return { ok: true, default: v };
  });

  // { week: "YYYY-Www", hours } — override one week's target; 0 (or null) removes it.
  app.put('/api/work/weekly-targets', (req, reply) => {
    const week = String(req.body?.week ?? '');
    if (!/^\d{4}-W\d{2}$/.test(week)) return reply.code(400).send({ error: 'week must be YYYY-Www' });
    const hours = req.body?.hours === null || req.body?.hours === undefined ? 0 : parseFloat(req.body.hours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 80) return reply.code(400).send({ error: 'hours must be a number between 0 and 80' });
    if (hours === 0) db.prepare('DELETE FROM work_week_targets WHERE week = ?').run(week);
    else db.prepare('INSERT INTO work_week_targets (week, hours) VALUES (?, ?) ON CONFLICT(week) DO UPDATE SET hours = excluded.hours').run(week, hours);
    return { ok: true, week, hours: r2(hours) };
  });

  // Manual hour adjustments per month (e.g. overtime that wasn't logged).
  app.get('/api/work/adjustments', () => ({
    ledger_start_month: ledgerStartMonth(),
    adjustments: db
      .prepare('SELECT month, hours FROM work_adjustments ORDER BY month DESC')
      .all()
      .map((a) => ({ ...a, counted: a.month >= ledgerStartMonth() })),
  }));

  // { month, hours } — upsert; hours 0 (or null) removes the adjustment.
  app.put('/api/work/adjustments', (req, reply) => {
    const month = String(req.body?.month ?? '');
    if (!/^\d{4}-\d{2}$/.test(month)) return reply.code(400).send({ error: 'month must be YYYY-MM' });
    const hours = req.body?.hours === null || req.body?.hours === undefined ? 0 : parseFloat(req.body.hours);
    if (hours !== 0 && month < ledgerStartMonth()) return reply.code(400).send({ error: `Adjustments count from ${ledgerStartMonth()} on` });
    if (!Number.isFinite(hours) || Math.abs(hours) > 200) return reply.code(400).send({ error: 'hours must be a number between -200 and 200' });
    if (hours === 0) db.prepare('DELETE FROM work_adjustments WHERE month = ?').run(month);
    else db.prepare('INSERT INTO work_adjustments (month, hours) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET hours = excluded.hours').run(month, hours);
    return { ok: true, month, hours: r2(hours) };
  });
}
