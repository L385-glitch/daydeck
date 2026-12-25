// Since v1.32 a repeating task is a routine. Open ones become routines when the
// server starts: title (with the time, if it had one), notes, quest, and the
// weekday or day of the month they were due. Kept as tasks: reminders from a
// calendar account (they repeat there) and study entries (they're in the
// calendar). The task as it was stays in `moved_tasks`.
import { db } from '../../db.js';
import { courseTitle, TASK_COURSE_JOIN, userDay } from '../../routes/helpers.js';
import { cleanRule } from './rules.js';

export function moveRepeatingTasks() {
  const tasks = db
    .prepare(
      `SELECT t.*, c.name AS course_name FROM tasks t ${TASK_COURSE_JOIN}
        WHERE t.repeat IN ('daily', 'weekly', 'monthly') AND t.done = 0 AND t.kind != 'exam'
          AND COALESCE(t.source, '') NOT IN ('reminder', 'study') AND t.caldav_href IS NULL ORDER BY t.id`
    )
    .all();
  if (!tasks.length) return 0;
  db.exec('CREATE TABLE IF NOT EXISTS moved_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, task TEXT NOT NULL, routine_id INTEGER, moved_at TEXT NOT NULL)');
  db.transaction(() => {
    for (const { course_name, ...t } of tasks) {
      const day = t.due?.slice(0, 10) || userDay();
      const rule = cleanRule({ frequency: t.repeat, month_day: t.repeat_day || Number(day.slice(8, 10)) }, day);
      const f = { name: [courseTitle(t.title, course_name), t.due?.slice(11, 16)].filter(Boolean).join(' '), description: t.notes || '', quest_id: t.quest_id, ...rule };
      const cols = Object.keys(f);
      const id = db.prepare(`INSERT INTO routines (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(f)).lastInsertRowid;
      db.prepare('INSERT INTO moved_tasks (task, routine_id, moved_at) VALUES (?, ?, ?)').run(JSON.stringify(t), id, new Date().toISOString());
      db.prepare('DELETE FROM tasks WHERE id = ?').run(t.id);
    }
  })();
  console.log(`[routines] ${tasks.length} repeating task(s) are routines now`);
  return tasks.length;
}
