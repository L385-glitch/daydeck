import { db } from '../../db.js';
import { tr } from '../../i18n.js';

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
    const when = dueLabel(t.due);
    out.push({
      key: `task:${t.id}:${t.due}`,
      title: `${status === 'overdue' ? tr('Overdue') : status === 'soon' ? tr('Due soon') : tr('Due today')}: ${t.title}`,
      message: status === 'overdue' ? tr('Was due {when}', { when }) : tr('Due {when}', { when }),
      tag: status === 'overdue' ? 'rotating_light' : status === 'soon' ? 'hourglass' : 'alarm_clock',
    });
  }
  return out;
}
