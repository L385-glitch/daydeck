// Quests module: exams become quests (ROADMAP.md, Phase 4).
//
// An exam (a task of kind 'exam') can be turned into a quest: the quest is
// named after the course, ends on the exam's day, keeps the course, and the
// exam joins it. Other open tasks and deadlines of that course are offered as
// tasks to add to it — never as quests of their own.
import { db } from '../../db.js';
import { nowIso, TASK_COURSE_JOIN, withCourseTitle } from '../../routes/helpers.js';
import { QUEST_COLORS } from './lib.js';

const TASK_SELECT = `SELECT t.*, c.name AS course_name, c.color AS course_color FROM tasks t ${TASK_COURSE_JOIN}`;
const getTask = (id) => withCourseTitle(db.prepare(`${TASK_SELECT} WHERE t.id = ?`).get(id));
const questForExam = (id) => db.prepare('SELECT * FROM quests WHERE exam_task_id = ?').get(id) || null;

/** Open tasks and deadlines of a course that aren't in any quest (exams aren't offered: they're quests). */
export function courseTasksToAdd(courseId, exceptId = null) {
  if (!courseId) return [];
  return db
    .prepare(
      `${TASK_SELECT} WHERE t.course_id = ? AND t.done = 0 AND t.quest_id IS NULL AND COALESCE(t.kind, 'task') != 'exam' AND t.id IS NOT ?
       ORDER BY (t.due IS NULL) ASC, t.due ASC, t.id ASC`
    )
    .all(courseId, exceptId)
    .map(withCourseTitle);
}

/** Upcoming exams that aren't quests yet (from yesterday on; past ones are done with). */
export function examSuggestions() {
  return db
    .prepare(
      `${TASK_SELECT} WHERE t.kind = 'exam' AND t.done = 0 AND t.quest_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM quests q WHERE q.exam_task_id = t.id)
         AND (t.due IS NULL OR substr(t.due, 1, 10) >= date('now', '-1 day'))
       ORDER BY (t.due IS NULL) ASC, t.due ASC`
    )
    .all()
    .map((t) => ({ ...withCourseTitle(t), course_tasks: courseTasksToAdd(t.course_id, t.id) }));
}

/** A suggested name for a quest made from an exam: "<course> exam", else the exam's title. */
export const examQuestTitle = (t) => (t.course_name ? `${t.course_name} exam` : t.title);

export default async function (app) {
  // Suggestions for the Quests tab:
  //  - exams: upcoming exams that aren't quests yet (with their course's open tasks)
  //  - add_tasks: per active course quest, the course's open tasks and deadlines not in a quest yet
  app.get('/api/quests/suggestions', () => {
    const add_tasks = db
      .prepare("SELECT id, course_id, exam_task_id FROM quests WHERE status = 'active' AND course_id IS NOT NULL")
      .all()
      .map((q) => ({ quest_id: q.id, tasks: courseTasksToAdd(q.course_id, q.exam_task_id) }))
      .filter((x) => x.tasks.length);
    return { exams: examSuggestions(), add_tasks };
  });

  // Make an exam a quest: { title?, icon?, color?, weekly_hours?, task_ids?: [...] }.
  // The quest ends on the exam's day and keeps its course; the exam and the
  // picked tasks (of the same course) join it.
  app.post('/api/quests/from-exam/:taskId', (req, reply) => {
    const exam = getTask(Number(req.params.taskId));
    if (!exam) return reply.code(404).send({ error: 'exam not found' });
    if (exam.kind !== 'exam') return reply.code(400).send({ error: 'only exams can become quests; add tasks and deadlines to a quest instead' });
    const existing = questForExam(exam.id);
    if (existing) return reply.code(409).send({ error: 'this exam is already a quest', quest: existing });

    const body = req.body || {};
    const title = String(body.title ?? '').trim().slice(0, 120) || examQuestTitle(exam);
    const color = /^#[0-9a-fA-F]{6}$/.test(String(body.color || '')) ? String(body.color).toLowerCase() : exam.course_color || QUEST_COLORS[0];
    const icon = String(body.icon ?? '').trim() ? [...String(body.icon).trim()].slice(0, 2).join('') : '🎓';
    const hours = Number(body.weekly_hours);
    const weekly = Number.isFinite(hours) && hours > 0 ? Math.min(168, Math.round(hours * 4) / 4) : null;
    const endsOn = exam.due ? exam.due.slice(0, 10) : null;
    const allowed = new Set(courseTasksToAdd(exam.course_id, exam.id).map((t) => t.id));
    const taskIds = (Array.isArray(body.task_ids) ? body.task_ids : []).map(Number).filter((id) => allowed.has(id));

    const quest = db.transaction(() => {
      const order = db.prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM quests WHERE status = 'active'").get().n;
      const id = Number(
        db
          .prepare(
            `INSERT INTO quests (title, description, color, icon, starts_on, ends_on, weekly_hours, status, sort_order, course_id, exam_task_id, updated_at)
             VALUES (?, '', ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
          )
          .run(title, color, icon, new Date().toISOString().slice(0, 10), endsOn, weekly, order, exam.course_id ?? null, exam.id, nowIso()).lastInsertRowid
      );
      const join = db.prepare('UPDATE tasks SET quest_id = ? WHERE id = ?');
      join.run(id, exam.id);
      for (const t of taskIds) join.run(id, t);
      return db.prepare('SELECT * FROM quests WHERE id = ?').get(id);
    })();
    return { quest, added_tasks: taskIds.length };
  });

  // Add tasks to a quest in one go: { task_ids: [...] } (e.g. its course's open tasks).
  app.post('/api/quests/:id/tasks', (req, reply) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 AS x FROM quests WHERE id = ?').get(id)) return reply.code(404).send({ error: 'not found' });
    const ids = (Array.isArray(req.body?.task_ids) ? req.body.task_ids : []).map(Number).filter(Number.isInteger);
    const join = db.prepare('UPDATE tasks SET quest_id = ? WHERE id = ? AND done = 0');
    let n = 0;
    db.transaction(() => ids.forEach((t) => (n += join.run(id, t).changes)))();
    return { added: n };
  });
}
