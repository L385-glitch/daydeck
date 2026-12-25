import { db } from '../../db.js';
import { tr } from '../../i18n.js';
import { fallbackTz, tzParts } from '../../tz.js';

const EVE_HOUR = 18; // exams and deadlines: also the evening before, from then on

/**
 * Tasks module → notification hook (see notify.js collectDue): every open
 * task with a due date that needs a reminder right now. To-dos that come from
 * a calendar account (iPhone reminders) are left out: the phone tells about
 * those itself. One made an exam or a deadline in Daydeck counts again.
 * `ctx` = { today, now, dueStatus, dueLabel } supplied by notify.js.
 */
export function dueTaskReminders({ today, now, dueStatus, dueLabel }) {
  const out = [];
  const p = tzParts(now, fallbackTz());
  const tomorrow = p.hh >= EVE_HOUR ? new Date(Date.UTC(p.y, p.mo - 1, p.d + 1)).toISOString().slice(0, 10) : null;
  const tasks = db
    .prepare("SELECT id, title, due, kind FROM tasks WHERE done = 0 AND due IS NOT NULL AND NOT (COALESCE(source, '') = 'reminder' AND kind = 'task')")
    .all();
  for (const t of tasks) {
    const status = dueStatus(t.due, today, now);
    const when = dueLabel(t.due);
    if (!status) {
      // Its own key: the day itself is announced too.
      if (['exam', 'deadline'].includes(t.kind) && String(t.due).slice(0, 10) === tomorrow)
        out.push({ key: `task:${t.id}:${t.due}:eve`, title: tr('Tomorrow: {title}', { title: t.title }), message: tr('Due {when}', { when }), tag: 'alarm_clock' });
      continue;
    }
    out.push({
      key: `task:${t.id}:${t.due}`,
      title: `${status === 'overdue' ? tr('Overdue') : status === 'soon' ? tr('Due soon') : tr('Due today')}: ${t.title}`,
      message: status === 'overdue' ? tr('Was due {when}', { when }) : tr('Due {when}', { when }),
      tag: status === 'overdue' ? 'rotating_light' : status === 'soon' ? 'hourglass' : 'alarm_clock',
    });
  }
  return out;
}
