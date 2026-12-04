// "Next up": open tasks ranked by importance, from the Direction tree.
//
//   GET /api/quests/next?today=YYYY-MM-DD&limit=8
//
// Order:
//   1. Due within URGENT_DAYS (or overdue) — a close deadline jumps the queue,
//      soonest first.
//   2. Then one next step per quest, then the second step of each, …: within a
//      round, by the tree — area order, goal order inside the area, quest
//      order. A quest's steps are its tasks by date (undated last), priority.
//      Quests in no area come after those in areas.
//   3. Tasks without a quest last, by date and priority.
// Each item carries its "why" (quest, goal, area) and the reason it's here.
import { db } from '../../db.js';
import { TASK_COURSE_JOIN, withCourseTitle } from '../../routes/helpers.js';
import { isDay, effectiveAreaSql } from './lib.js';

const URGENT_DAYS = 2;
const BIG = 1e6;

function addDaysIso(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function nextUp({ today, limit = 8 }) {
  const urgentBy = addDaysIso(today, URGENT_DAYS);
  const areas = db.prepare('SELECT id, title, color, icon FROM quest_areas ORDER BY sort_order, id').all();
  const areaRank = new Map(areas.map((a, i) => [a.id, i]));
  const areaById = new Map(areas.map((a) => [a.id, a]));
  const goals = db.prepare("SELECT id, title, area_id FROM quest_goals WHERE status = 'active' ORDER BY sort_order, id").all();
  const goalRank = new Map(goals.map((g, i) => [g.id, i]));
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const quests = db
    .prepare(`SELECT q.id, q.title, q.color, q.icon, q.goal_id, q.sort_order, ${effectiveAreaSql('q')} AS in_area_id FROM quests q WHERE q.status = 'active'`)
    .all();
  const questById = new Map(quests.map((q) => [q.id, q]));

  const tasks = db
    // Exams aren't something to do next (they can't be timed): their quest's tasks are.
    .prepare(`SELECT t.*, c.name AS course_name, c.color AS course_color FROM tasks t ${TASK_COURSE_JOIN} WHERE t.done = 0 AND t.kind IS NOT 'exam'`)
    .all()
    .map(withCourseTitle);

  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (b.priority || 0) - (a.priority || 0) || a.id - b.id;
  const isUrgent = (t) => !!t.due && t.due.slice(0, 10) <= urgentBy;
  // Position of each task among its quest's open tasks (0 = the next step);
  // urgent ones are already at the top, so they don't take a quest's turn.
  const step = new Map();
  const perQuest = new Map();
  for (const t of [...tasks].sort(byDue)) {
    if (!t.quest_id || !questById.has(t.quest_id) || isUrgent(t)) continue;
    const k = perQuest.get(t.quest_id) || 0;
    step.set(t.id, k);
    perQuest.set(t.quest_id, k + 1);
  }

  const ranked = tasks.map((t) => {
    const q = questById.get(t.quest_id) || null;
    const g = q?.goal_id ? goalById.get(q.goal_id) || null : null;
    const a = q?.in_area_id ? areaById.get(q.in_area_id) || null : null;
    const urgent = isUrgent(t);
    const key = urgent
      ? [0, t.due.slice(0, 10), 0, 0, 0]
      : q
        ? [1, step.get(t.id), a ? areaRank.get(a.id) : BIG, g ? goalRank.get(g.id) : BIG, q.sort_order]
        : [2, 0, 0, 0, 0];
    return {
      task: t,
      key,
      reason: urgent ? (t.due.slice(0, 10) < today ? 'overdue' : 'due') : q ? (g ? 'goal' : a ? 'area' : 'quest') : 'other',
      why: {
        quest: q && { id: q.id, title: q.title, color: q.color, icon: q.icon },
        goal: g && { id: g.id, title: g.title },
        area: a && { id: a.id, title: a.title, color: a.color, icon: a.icon },
      },
    };
  });
  const cmp = (x, y) => {
    for (let i = 0; i < x.key.length; i++) {
      const a = x.key[i];
      const b = y.key[i];
      if (a === b) continue;
      return typeof a === 'string' ? a.localeCompare(b) : a - b;
    }
    return byDue(x.task, y.task);
  };
  return ranked
    .sort(cmp)
    .slice(0, Math.max(1, Math.min(50, Number(limit) || 8)))
    .map(({ task, reason, why }) => ({ ...task, reason, why }));
}

export default async function nextRoutes(app) {
  app.get('/api/quests/next', (req, reply) => {
    const today = req.query.today;
    if (!isDay(today)) return reply.code(400).send({ error: '`today` (YYYY-MM-DD) is required' });
    return nextUp({ today, limit: req.query.limit });
  });
}
