// Planned focus sessions (Quests → Plan, Home). A layer over the calendar:
// planning never changes a task's date/time or a calendar event. A plan is
// for a task (its title and quest follow the task) or for a quest alone.
//
//   GET    /api/quests/plans?from=YYYY-MM-DD&to=YYYY-MM-DD
//   POST   /api/quests/plans   { day, start_min?, end_min?, task_id? | title + quest_id? }
//          With a title and no task_id a task is created first (no date).
//   PATCH  /api/quests/plans/:id  { day?, start_min?, end_min?, sort_order? }
//   DELETE /api/quests/plans/:id  (the task stays)
import { db } from '../../db.js';
import { isDay, questIdOrNull } from './lib.js';

const MIN_DAY = 24 * 60;
const minOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= MIN_DAY ? n : undefined; // undefined = invalid
};

const SELECT = `
  SELECT p.*, t.title AS task_title, t.done AS task_done, t.kind AS task_kind,
         COALESCE(t.quest_id, p.quest_id) AS plan_quest_id,
         q.title AS quest_title, q.color AS quest_color, q.icon AS quest_icon
    FROM quest_plans p
    LEFT JOIN tasks t ON t.id = p.task_id
    LEFT JOIN quests q ON q.id = COALESCE(t.quest_id, p.quest_id)`;

function shape(r) {
  if (!r) return null;
  return {
    id: r.id,
    task_id: r.task_id,
    quest_id: r.plan_quest_id ?? null,
    title: r.task_id ? r.task_title || r.title : r.title || r.quest_title || '',
    done: !!r.task_done,
    kind: r.task_kind || null,
    day: r.day,
    start_min: r.start_min,
    end_min: r.end_min,
    sort_order: r.sort_order,
    quest_title: r.quest_title || null,
    quest_color: r.quest_color || null,
    quest_icon: r.quest_icon || null,
  };
}
const getPlan = (id) => shape(db.prepare(`${SELECT} WHERE p.id = ?`).get(id));

/** Checks start/end; returns an error message or null. */
function badTimes(start, end) {
  if (start === undefined || end === undefined) return '`start_min`/`end_min` are minutes after midnight (0–1440)';
  if (start === null && end !== null) return '`end_min` needs a `start_min`';
  if (start !== null && end !== null && end <= start) return '`end_min` must be after `start_min`';
  return null;
}

export default async function planRoutes(app) {
  app.get('/api/quests/plans', (req, reply) => {
    const { from, to } = req.query || {};
    if (!isDay(from) || !isDay(to)) return reply.code(400).send({ error: '`from` and `to` (YYYY-MM-DD) are required' });
    return db
      .prepare(`${SELECT} WHERE p.day BETWEEN ? AND ? ORDER BY p.day, (p.start_min IS NULL) DESC, p.start_min, p.sort_order, p.id`)
      .all(from, to)
      .map(shape);
  });

  app.post('/api/quests/plans', (req, reply) => {
    const b = req.body || {};
    if (!isDay(b.day)) return reply.code(400).send({ error: '`day` (YYYY-MM-DD) is required' });
    const start = minOrNull(b.start_min);
    const end = minOrNull(b.end_min);
    const bad = badTimes(start, end);
    if (bad) return reply.code(400).send({ error: bad });

    let taskId = b.task_id == null ? null : Number(b.task_id);
    let questId = questIdOrNull(b.quest_id);
    const title = String(b.title || '').trim();
    if (taskId !== null) {
      if (!db.prepare('SELECT 1 AS x FROM tasks WHERE id = ?').get(taskId)) return reply.code(400).send({ error: 'task not found' });
    } else if (title && b.new_task !== false) {
      // A new task, without a date: planning doesn't put anything in the calendar.
      taskId = Number(db.prepare('INSERT INTO tasks (title, quest_id) VALUES (?, ?)').run(title, questId).lastInsertRowid);
    } else if (!questId) {
      return reply.code(400).send({ error: 'a `task_id`, a `title` or a `quest_id` is required' });
    }
    const order = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM quest_plans WHERE day = ?').get(b.day).n;
    const r = db
      .prepare('INSERT INTO quest_plans (task_id, quest_id, title, day, start_min, end_min, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(taskId, taskId ? null : questId, taskId ? '' : title, b.day, start, end, order);
    return getPlan(Number(r.lastInsertRowid));
  });

  app.patch('/api/quests/plans/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM quest_plans WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const b = req.body || {};
    const day = 'day' in b ? (isDay(b.day) ? b.day : null) : cur.day;
    if (!day) return reply.code(400).send({ error: '`day` must be YYYY-MM-DD' });
    const start = 'start_min' in b ? minOrNull(b.start_min) : cur.start_min;
    // Without a start there's no end either; a new start without an end keeps none.
    const end = 'end_min' in b ? minOrNull(b.end_min) : start === null ? null : cur.end_min;
    const bad = badTimes(start, end);
    if (bad) return reply.code(400).send({ error: bad });
    const order = 'sort_order' in b && Number.isInteger(Number(b.sort_order)) ? Number(b.sort_order) : cur.sort_order;
    db.prepare('UPDATE quest_plans SET day = ?, start_min = ?, end_min = ?, sort_order = ? WHERE id = ?').run(day, start, end, order, id);
    return getPlan(id);
  });

  app.delete('/api/quests/plans/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM quest_plans WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return reply.code(204).send();
  });
}
