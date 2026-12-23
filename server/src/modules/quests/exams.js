// Quests module: exams become quests (ROADMAP.md, Phase 4).
//
// An exam (a task of kind 'exam') can be turned into a quest: the quest is
// named after the course, ends on the exam's day and keeps the course. The
// exam stays a task of its own (Tasks, Study, calendar), linked through
// quests.exam_task_id, not one of the quest's tasks: the quest already is the
// exam. Other open tasks and deadlines of that course are offered as tasks to
// add to it — never as quests of their own.
//
// Every exam quest also joins the semester's "Pass all exams this semester"
// goal (made on demand, in the Study area if there is one) and gets one
// default task, "Learn the course" — the only task made automatically — so
// you can start focusing straight away.
import { db, setting, setSetting } from '../../db.js';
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

export const EXAMS_GOAL_TITLE = 'Pass all exams this semester';
export const LEARN_TASK_TITLE = 'Learn the course';
const LEARN_TASK_NO_COURSE = 'Learn for the exam';
const today = () => new Date().toISOString().slice(0, 10);

/**
 * The semester's exams goal, for an exam on `examDay` (YYYY-MM-DD or null):
 * the active goal of kind 'exams' whose date hasn't passed yet — its date
 * moves to the latest exam — or a new one (in the first Study area, if any).
 * Call inside a transaction.
 */
export function examsGoalFor(examDay) {
  let g = db
    .prepare("SELECT * FROM quest_goals WHERE kind = 'exams' AND status = 'active' AND (target_date IS NULL OR target_date >= ?) ORDER BY id DESC LIMIT 1")
    .get(today());
  if (g) {
    if (examDay && (!g.target_date || examDay > g.target_date)) {
      db.prepare('UPDATE quest_goals SET target_date = ?, updated_at = ? WHERE id = ?').run(examDay, nowIso(), g.id);
    }
    if (g.area_id == null) {
      // A Study area made since: the goal moves into it.
      const area = db.prepare("SELECT id FROM quest_areas WHERE kind = 'study' ORDER BY sort_order, id LIMIT 1").get();
      if (area) db.prepare('UPDATE quest_goals SET area_id = ? WHERE id = ?').run(area.id, g.id);
    }
    return g.id;
  }
  const area = db.prepare("SELECT id FROM quest_areas WHERE kind = 'study' ORDER BY sort_order, id LIMIT 1").get();
  const order = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM quest_goals').get().n;
  return Number(
    db
      .prepare("INSERT INTO quest_goals (title, area_id, target_date, sort_order, kind) VALUES (?, ?, ?, ?, 'exams')")
      .run(EXAMS_GOAL_TITLE, area?.id ?? null, examDay || null, order).lastInsertRowid
  );
}

/**
 * An exam got another date (or none): its active quest ends on that day too,
 * unless its end was set to something else by hand, and the semester's exams
 * goal follows. `from` / `to` are the task's due before and after.
 */
export function moveExamQuest(taskId, from, to) {
  const [old, day] = [from, to].map((v) => (v ? String(v).slice(0, 10) : null));
  if (old === day) return;
  const q = db.prepare("SELECT * FROM quests WHERE exam_task_id = ? AND status = 'active'").get(taskId);
  if (!q || (q.ends_on && q.ends_on !== old)) return;
  db.transaction(() => {
    const starts = q.starts_on && day && q.starts_on > day ? day : q.starts_on;
    db.prepare('UPDATE quests SET ends_on = ?, starts_on = ?, updated_at = ? WHERE id = ?').run(day, starts, nowIso(), q.id);
    const g = q.goal_id && db.prepare("SELECT * FROM quest_goals WHERE id = ? AND kind = 'exams' AND status = 'active'").get(q.goal_id);
    if (!g) return;
    const last = db.prepare("SELECT MAX(ends_on) AS day FROM quests WHERE goal_id = ? AND status = 'active'").get(g.id).day;
    // The goal's date is its latest exam: later exams push it, and it comes back when that exam does.
    const target = g.target_date === old || !g.target_date || (last && last > g.target_date) ? last : g.target_date;
    if (target !== g.target_date) db.prepare('UPDATE quest_goals SET target_date = ?, updated_at = ? WHERE id = ?').run(target, nowIso(), g.id);
  })();
}

/** The default first task of an exam quest ("Learn the course", with the course). Inside a transaction. */
export function addLearnTask(questId, courseId) {
  const title = courseId ? LEARN_TASK_TITLE : LEARN_TASK_NO_COURSE;
  return Number(db.prepare('INSERT INTO tasks (title, quest_id, course_id) VALUES (?, ?, ?)').run(title, questId, courseId ?? null).lastInsertRowid);
}

/**
 * Once per install, for active exam quests made before this existed: the
 * exam leaves the quest's task list (it stays a task, linked by
 * exam_task_id); quests not linked to a goal or area by hand join the exams
 * goal; a quest with no other open task gets "Learn the course".
 */
export function backfillExamQuests() {
  if (setting('quests_exam_goal_backfill') === '1') return 0;
  let n = 0;
  db.transaction(() => {
    const list = db
      .prepare("SELECT id, course_id, exam_task_id, ends_on, goal_id, area_id FROM quests WHERE status = 'active' AND exam_task_id IS NOT NULL ORDER BY ends_on")
      .all();
    for (const q of list) {
      if (q.ends_on && q.ends_on < today()) continue; // that exam is over
      db.prepare('UPDATE tasks SET quest_id = NULL WHERE id = ? AND quest_id = ?').run(q.exam_task_id, q.id);
      if (q.goal_id == null && q.area_id == null) {
        db.prepare('UPDATE quests SET goal_id = ?, updated_at = ? WHERE id = ?').run(examsGoalFor(q.ends_on), nowIso(), q.id);
      }
      const open = db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE quest_id = ? AND done = 0').get(q.id).n;
      if (!open) addLearnTask(q.id, q.course_id);
      n++;
    }
    setSetting('quests_exam_goal_backfill', '1');
  })();
  if (n) console.log(`[quests] ${n} exam quest(s) updated (exam goal, learn task)`);
  return n;
}

/** A suggested name for a quest made from an exam: "<course> exam", else the exam's title. */
export const examQuestTitle = (t) => (t.course_name ? `${t.course_name} exam` : t.title);

export default async function (app) {
  try {
    backfillExamQuests();
  } catch (e) {
    console.error(`[quests] exam quest backfill failed: ${e.message}`);
  }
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
  // The quest ends on the exam's day, keeps its course and joins the semester's
  // exams goal; it gets a "Learn the course" task, and the picked tasks (of the
  // same course) join it. The exam itself stays out of the quest's tasks.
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
            `INSERT INTO quests (title, description, color, icon, starts_on, ends_on, weekly_hours, status, sort_order, course_id, exam_task_id, goal_id, updated_at)
             VALUES (?, '', ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
          )
          .run(title, color, icon, new Date().toISOString().slice(0, 10), endsOn, weekly, order, exam.course_id ?? null, exam.id, examsGoalFor(endsOn), nowIso()).lastInsertRowid
      );
      addLearnTask(id, exam.course_id);
      const join = db.prepare('UPDATE tasks SET quest_id = ? WHERE id = ?');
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
