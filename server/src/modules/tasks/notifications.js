import { db } from '../../db.js';

/**
 * Tasks module → notification hook (see notify.js collectDue): every open
 * task with a due date that needs a reminder right now.
 * `ctx` = { today, now, dueStatus, dueLabel } supplied by notify.js.
 */
export function dueTaskReminders({ today, now, dueStatus, dueLabel }) {
  const out = [];
  const tasks = db
    .prepare('SELECT id, title, due FROM tasks WHERE done = 0 AND due IS NOT NULL')
    .all();
  for (const t of tasks) {
    const status = dueStatus(t.due, today, now);
    if (!status) continue;
    const verb = status === 'overdue' ? 'Was due' : 'Due';
    out.push({
      key: `task:${t.id}:${t.due}`,
      title: `${status === 'overdue' ? 'Overdue' : status === 'soon' ? 'Due soon' : 'Due today'}: ${t.title}`,
      message: `${verb} ${dueLabel(t.due)}`,
      tag: status === 'overdue' ? 'rotating_light' : status === 'soon' ? 'hourglass' : 'alarm_clock',
    });
  }
  return out;
}
