// Quests module: the weekly review (ROADMAP.md, Phase 4).
//
// The client sends its local week as instants (from = Monday 00:00, to = the
// next Monday) plus the Monday's date, which keys the saved reflection.
import { db, setting, setSetting } from '../../db.js';
import { nowIso, userDay, withCourseTitle, TASK_COURSE_JOIN } from '../../routes/helpers.js';
import { fallbackTz, tzInstant } from '../../tz.js';
import { appliesOn } from '../routines/routes.js';
import { isDay, instantOrNull, entriesBetween, overlapSeconds, questIdOrNull, effectiveAreaSql } from './lib.js';

const QUIET_WEEKS = 3;

/**
 * Does the week line up with the direction? (Review → "On course")
 *  - goal/area/unlinked seconds: quest time that served a goal, an area only,
 *    or nothing;
 *  - no_path: active goals without an active quest;
 *  - quiet: active goals whose quests got no time in the last QUIET_WEEKS weeks
 *    (a goal younger than that can't have been quiet for so long);
 *  - unlinked_quests: active quests in no goal and no area.
 * null while there are no areas and no goals (nothing to check against).
 */
function coherence({ questRows, quests, toMs, now }) {
  const goals = db.prepare("SELECT id, title, created_at FROM quest_goals WHERE status = 'active' ORDER BY sort_order, id").all();
  const hasAreas = db.prepare('SELECT COUNT(*) AS n FROM quest_areas').get().n > 0;
  if (!goals.length && !hasAreas) return null;
  let goalS = 0;
  let areaS = 0;
  let noneS = 0;
  for (const q of questRows) {
    if (q.goal_id) goalS += q.seconds;
    else if (q.in_area_id) areaS += q.seconds;
    else noneS += q.seconds;
  }
  const active = quests.filter((q) => q.status === 'active');
  const quietFrom = toMs - QUIET_WEEKS * 7 * DAY;
  const recent = new Map();
  for (const e of entriesBetween(new Date(quietFrom).toISOString(), new Date(toMs).toISOString())) {
    if (e.quest_id) recent.set(e.quest_id, (recent.get(e.quest_id) || 0) + overlapSeconds(e, quietFrom, toMs, now));
  }
  const noPath = [];
  const quiet = [];
  for (const g of goals) {
    const qs = active.filter((q) => q.goal_id === g.id);
    if (!qs.length) noPath.push(g);
    else if (Date.parse(g.created_at) <= quietFrom && !qs.some((q) => (recent.get(q.id) || 0) > 0)) quiet.push(g);
  }
  return {
    goal_seconds: goalS,
    area_seconds: areaS,
    unlinked_seconds: noneS,
    no_path: noPath,
    quiet,
    quiet_weeks: QUIET_WEEKS,
    unlinked_quests: active.filter((q) => !q.goal_id && !q.in_area_id).length,
  };
}

/**
 * Time per area and per goal (Direction), from the per-quest seconds:
 * { areas: [{ id, title, color, icon, seconds }], goals: [{ id, title, area_id, status, seconds }],
 *   unlinked_seconds } — areas in their order (all of them, so an area with
 * nothing this week shows as 0), goals with time or still active.
 */
function directionRollup(questRows) {
  const areas = db.prepare('SELECT id, title, color, icon FROM quest_areas ORDER BY sort_order, id').all();
  const goals = db.prepare('SELECT id, title, area_id, status FROM quest_goals ORDER BY sort_order, id').all();
  const byArea = new Map();
  const byGoal = new Map();
  let unlinked = 0;
  for (const q of questRows) {
    if (!q.seconds) continue;
    if (q.goal_id) byGoal.set(q.goal_id, (byGoal.get(q.goal_id) || 0) + q.seconds);
    if (q.in_area_id) byArea.set(q.in_area_id, (byArea.get(q.in_area_id) || 0) + q.seconds);
    else unlinked += q.seconds;
  }
  return {
    areas: areas.map((a) => ({ ...a, seconds: byArea.get(a.id) || 0 })),
    goals: goals.filter((g) => g.status === 'active' || byGoal.has(g.id)).map((g) => ({ ...g, seconds: byGoal.get(g.id) || 0 })),
    unlinked_seconds: unlinked,
  };
}

const DAY = 86400000;
const TREND_WEEKS = 12;

const pad = (n) => String(n).padStart(2, '0');
function addDaysIso(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/**
 * Midnight of a local day. The week starts at fromMs on the client; days after
 * a clock change aren't 24 hours apart, so they come from the user's time zone
 * (unless the device is in another one: then plain days from fromMs).
 */
function dayStarts(week, fromMs) {
  const tz = fallbackTz();
  const at = (iso) => tzInstant(...iso.split('-').map(Number), 0, 0, 0, tz);
  const sameZone = at(week) === fromMs;
  return (n) => (sameZone ? at(addDaysIso(week, n)) : fromMs + n * DAY);
}

export function getReview(week) {
  const r = db.prepare('SELECT * FROM quest_reviews WHERE week = ?').get(week);
  if (!r) return null;
  let top3 = [];
  try {
    top3 = JSON.parse(r.top3);
  } catch {
    /* ignore */
  }
  return { ...r, top3 };
}

/** Everything the Review tab shows for one week. */
export function weekReview({ from, to, week, today }) {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  const now = Date.now();
  const dayStart = dayStarts(week, fromMs); // n days from this week's Monday

  // Hours per quest (and without a quest), per day, and the trend.
  const quests = db
    .prepare(`SELECT q.id, q.title, q.color, q.icon, q.status, q.weekly_hours, q.goal_id, ${effectiveAreaSql('q')} AS in_area_id FROM quests q`)
    .all();
  const byQuest = new Map();
  let other = 0;
  const daily = Array.from({ length: 7 }, () => 0);
  const dailyQuest = Array.from({ length: 7 }, () => 0); // only time on quests
  for (const e of entriesBetween(from, to)) {
    const s = overlapSeconds(e, fromMs, toMs, now);
    if (e.quest_id) byQuest.set(e.quest_id, (byQuest.get(e.quest_id) || 0) + s);
    else other += s;
    for (let i = 0; i < 7; i++) {
      const d = overlapSeconds(e, dayStart(i), dayStart(i + 1), now);
      daily[i] += d;
      if (e.quest_id) dailyQuest[i] += d;
    }
  }
  const questRows = quests
    .filter((q) => q.status === 'active' || byQuest.has(q.id))
    .map((q) => ({ ...q, seconds: byQuest.get(q.id) || 0, target_seconds: q.weekly_hours ? q.weekly_hours * 3600 : null }))
    .sort((a, b) => b.seconds - a.seconds);

  const trend = [];
  const weekStart = (w) => dayStart((w - TREND_WEEKS + 1) * 7);
  const trendFrom = weekStart(0);
  const trendEntries = entriesBetween(new Date(trendFrom).toISOString(), to);
  for (let w = 0; w < TREND_WEEKS; w++) {
    const a = weekStart(w);
    const b = weekStart(w + 1);
    let quest = 0;
    let all = 0;
    for (const e of trendEntries) {
      const s = overlapSeconds(e, a, b, now);
      all += s;
      if (e.quest_id) quest += s;
    }
    trend.push({ from: new Date(a).toISOString(), quest_seconds: quest, total_seconds: all });
  }

  // Tasks finished this week, and open ones that keep getting pushed back.
  const done = db
    .prepare(`SELECT t.id, t.title, t.quest_id, t.completed_at, c.name AS course_name FROM tasks t ${TASK_COURSE_JOIN} WHERE t.done = 1 AND t.completed_at >= ? AND t.completed_at < ? ORDER BY t.completed_at ASC`)
    .all(from, to)
    .map(withCourseTitle);
  const pushed = db
    .prepare(`SELECT t.id, t.title, t.quest_id, t.due, t.moved_count, c.name AS course_name FROM tasks t ${TASK_COURSE_JOIN} WHERE t.done = 0 AND t.moved_count >= 2 ORDER BY t.moved_count DESC, t.id ASC LIMIT 5`)
    .all()
    .map(withCourseTitle);

  // Routines: how many of the check-ins that applied (up to today) were done.
  let routines = null;
  const active = db.prepare('SELECT * FROM routines WHERE active = 1').all();
  if (active.length) {
    const end = today < addDaysIso(week, 6) ? today : addDaysIso(week, 6);
    const logs = db.prepare('SELECT routine_id, date FROM routine_logs WHERE done = 1 AND date >= ? AND date <= ?').all(week, end);
    const doneSet = new Set(logs.map((l) => `${l.routine_id}:${l.date}`));
    let due = 0;
    let checked = 0;
    const rows = active.map((r) => {
      let rDue = 0;
      let rDone = 0;
      // Not missed on days before the routine was there.
      const since = r.created_at ? userDay(new Date(r.created_at)) : '';
      if (r.frequency === 'custom') {
        const days = Array.from({ length: 7 }, (_, i) => addDaysIso(week, i)).filter((d) => d >= since).length;
        rDue = r.repeat_period === 'month' ? 0 : Math.min(r.repeat_count || 1, days); // monthly ones are left out of a week
        rDone = Math.min(rDue, logs.filter((l) => l.routine_id === r.id).length);
      } else {
        for (let d = week; d <= end; d = addDaysIso(d, 1)) {
          if (!appliesOn(r, d) || (d < since && !doneSet.has(`${r.id}:${d}`))) continue;
          rDue++;
          if (doneSet.has(`${r.id}:${d}`)) rDone++;
        }
      }
      due += rDue;
      checked += rDone;
      return { id: r.id, name: r.name, quest_id: r.quest_id ?? null, due: rDue, done: rDone };
    });
    routines = { due, done: checked, rows: rows.filter((r) => r.due > 0) };
  }
  // Routines assigned to a quest count toward that quest's row.
  const routinesByQuest = new Map();
  for (const r of routines?.rows || []) {
    if (!r.quest_id) continue;
    const agg = routinesByQuest.get(r.quest_id) || { due: 0, done: 0 };
    agg.due += r.due;
    agg.done += r.done;
    routinesByQuest.set(r.quest_id, agg);
  }

  // Coming up: deadlines and exams in the week after.
  const next = db
    .prepare(
      `SELECT t.id, t.title, t.due, t.kind, t.quest_id, c.name AS course_name FROM tasks t ${TASK_COURSE_JOIN}
       WHERE t.done = 0 AND t.kind IN ('deadline', 'exam') AND substr(t.due, 1, 10) >= ? AND substr(t.due, 1, 10) <= ? ORDER BY t.due ASC`
    )
    .all(addDaysIso(week, 7), addDaysIso(week, 13))
    .map(withCourseTitle);

  return {
    week,
    quests: questRows.map((q) => ({ ...q, routines: routinesByQuest.get(q.id) || null })),
    ...directionRollup(questRows),
    coherence: coherence({ questRows, quests, toMs, now }),
    other_seconds: other,
    total_seconds: questRows.reduce((n, q) => n + q.seconds, 0) + other,
    target_seconds: questRows.filter((q) => q.status === 'active' && q.target_seconds).reduce((n, q) => n + q.target_seconds, 0),
    daily,
    daily_quest: dailyQuest,
    trend,
    tasks_done: done,
    pushed_back: pushed,
    routines,
    next_week: next,
    review: getReview(week),
  };
}

/** The user's local weekday/hour/date (Settings timezone, else the server's). */
function localNow(now = new Date()) {
  let tz = setting('user_tz') || undefined;
  try {
    if (tz) new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    tz = undefined;
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), weekday: parts.weekday };
}

/** Notification hook: Sunday evening, if this week's review isn't written yet. */
export function reviewReminder({ now }) {
  const local = localNow(new Date(now));
  if (local.weekday !== 'Sun' || local.hour < 18) return [];
  const monday = addDaysIso(local.date, -6);
  if (getReview(monday)) return [];
  // Only for people who actually use Quests.
  if (!db.prepare("SELECT 1 AS x FROM quests WHERE status = 'active' LIMIT 1").get()) return [];
  return [
    {
      key: `quests:review:${monday}`,
      title: 'Weekly review',
      message: 'How did the week go? Five minutes to look back and pick your top 3 for next week.',
      tag: 'spiral_notepad',
      href: '#/quests/review',
    },
  ];
}

// ---- Sunday review nudge ----
// Every Sunday at 16:00 (the user's time zone) a notification asks to look
// back on the week: natively in the desktop app and on the phone (ntfy), via
// the usual notification hook. Opening the Review tab that Sunday counts as
// done. If it wasn't opened, the app shows the nudge the next time it opens
// ("Take me there" / "Ignore"), until the Review tab is opened or it's
// ignored; the next Sunday starts over.
export const NUDGE_HOUR = 16;
const OPENED_KEY = 'quests_review_opened'; // local date the Review tab was last opened
const IGNORED_KEY = 'quests_review_ignored'; // the Sunday whose nudge was ignored
const SINCE_KEY = 'quests_review_nudge_since'; // first day the nudge existed: no nudge for Sundays before it

const usesQuests = () => !!db.prepare("SELECT 1 AS x FROM quests WHERE status = 'active' LIMIT 1").get();
const dayOfWeek = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = Sunday

/** The latest Sunday whose 16:00 has passed (YYYY-MM-DD), in the user's time zone. */
export function nudgeSunday(now = Date.now()) {
  const local = localNow(new Date(now));
  const back = dayOfWeek(local.date);
  if (back === 0 && local.hour < NUDGE_HOUR) return addDaysIso(local.date, -7);
  return addDaysIso(local.date, -back);
}

/** { pending, sunday }: should the app show the review nudge now? */
export function reviewNudge(now = Date.now()) {
  const local = localNow(new Date(now));
  let since = setting(SINCE_KEY);
  if (!since) {
    since = local.date;
    setSetting(SINCE_KEY, since);
  }
  const sunday = nudgeSunday(now);
  const opened = setting(OPENED_KEY) || '';
  const pending = sunday >= since && opened < sunday && setting(IGNORED_KEY) !== sunday && usesQuests();
  return { pending, sunday };
}

/** Notification hook: Sunday from 16:00, once (the key is per Sunday), unless reviewed already. */
export function reviewNudgeNotifications({ now }) {
  const local = localNow(new Date(now));
  if (dayOfWeek(local.date) !== 0 || local.hour < NUDGE_HOUR) return [];
  const { pending, sunday } = reviewNudge(now);
  if (!pending) return [];
  return [
    {
      key: `quests:review-nudge:${sunday}`,
      title: 'How did your week go?',
      message: 'Take five minutes in Review: look back, then adjust your quests and tasks for the week ahead.',
      tag: 'spiral_notepad',
      href: '#/quests/review',
    },
  ];
}

export default async function (app) {
  // The review nudge: is it due, and the two ways to settle it.
  app.get('/api/quests/review/nudge', () => reviewNudge());
  app.post('/api/quests/review/opened', () => {
    setSetting(OPENED_KEY, localNow().date);
    return reviewNudge();
  });
  app.post('/api/quests/review/nudge/ignore', () => {
    setSetting(IGNORED_KEY, nudgeSunday());
    return reviewNudge();
  });

  app.get('/api/quests/review', (req, reply) => {
    const from = instantOrNull(req.query.from);
    const to = instantOrNull(req.query.to);
    const week = String(req.query.week || '');
    const today = isDay(req.query.today) ? req.query.today : week;
    if (!from || !to || !isDay(week)) return reply.code(400).send({ error: 'from, to and week (its Monday) are required' });
    return weekReview({ from, to, week, today });
  });

  // Save the reflection: { week, went_well, change, top3: [{ title, quest_id }] }.
  // Each top-3 item becomes a task on the next Monday (once).
  app.put('/api/quests/review', (req, reply) => {
    const body = req.body || {};
    if (!isDay(body.week)) return reply.code(400).send({ error: 'week (its Monday) is required' });
    const prev = getReview(body.week);
    const nextMonday = addDaysIso(body.week, 7);
    const insert = db.prepare('INSERT INTO tasks (title, due, quest_id) VALUES (?, ?, ?)');
    const items = (Array.isArray(body.top3) ? body.top3 : []).slice(0, 3).map((item, i) => {
      const title = String(item?.title ?? '').trim().slice(0, 200);
      const quest_id = questIdOrNull(item?.quest_id);
      const old = prev?.top3?.[i];
      // Keep the task made last time when the line is unchanged.
      const task_id = old?.task_id && old.title === title && db.prepare('SELECT 1 AS x FROM tasks WHERE id = ?').get(old.task_id) ? old.task_id : null;
      return { title, quest_id, task_id };
    });
    let created = 0;
    db.transaction(() => {
      for (const it of items) {
        if (!it.title || it.task_id) continue;
        it.task_id = Number(insert.run(it.title, nextMonday, it.quest_id).lastInsertRowid);
        created++;
      }
      db.prepare(
        `INSERT INTO quest_reviews (week, went_well, change, top3, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(week) DO UPDATE SET went_well = excluded.went_well, change = excluded.change, top3 = excluded.top3, updated_at = excluded.updated_at`
      ).run(body.week, String(body.went_well ?? '').slice(0, 4000), String(body.change ?? '').slice(0, 4000), JSON.stringify(items.filter((i) => i.title)), nowIso());
    })();
    return { review: getReview(body.week), created };
  });
}
