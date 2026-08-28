// Push reminders to the iPhone via ntfy (https://ntfy.sh): a tiny pub/sub
// server that runs next to daydeck and that the free "ntfy" iOS app
// subscribes to. daydeck POSTs a message to the topic; ntfy pushes it to the
// phone (real APNs push, no Apple developer account needed).
//
// Config: Settings -> Notifications (stored in the DB, wins) or the
// NTFY_URL / NTFY_TOPIC environment variables (fallback).
import { db, setting, setSetting, delSetting } from './db.js';

const ENV_URL = (process.env.NTFY_URL || '').trim().replace(/\/+$/, '');
const ENV_TOPIC = (process.env.NTFY_TOPIC || '').trim();
export const DEFAULT_URL = 'http://ntfy:2020';
const SOON_MS = 60 * 60 * 1000; // "due soon" horizon for time-specific due dates
const PRUNE_AFTER_DAYS = 90;

const KIND_LABELS = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };

export function ntfyUrl() {
  return ((setting('ntfy_url') || '').trim() || ENV_URL || DEFAULT_URL).replace(/\/+$/, '');
}

export function ntfyTopic() {
  return (setting('ntfy_topic') || '').trim() || ENV_TOPIC;
}

export function isEnabled() {
  return setting('ntfy_enabled') === '1';
}

/** Today's date (YYYY-MM-DD) in the container's local timezone. */
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dueLabel(due) {
  const day = String(due).slice(0, 10);
  const time = String(due).length > 10 ? String(due).slice(11, 16) : '';
  return time ? `${day} ${time}` : day;
}

/**
 * Which reminder (if any) is due for a due value right now:
 *  - 'overdue' — due date/time already passed
 *  - 'soon'    — time-specific due date within the next hour
 *  - 'today'   — date-only due date is today
 *  - null      — not yet (or not applicable)
 */
function dueStatus(due, today, now) {
  const s = String(due);
  const day = s.slice(0, 10);
  if (day < today) return 'overdue';
  if (day > today) {
    if (s.length > 10) {
      const ms = Date.parse(s);
      if (!Number.isNaN(ms) && ms <= now + SOON_MS) return 'soon';
    }
    return null;
  }
  // Due day is today
  if (s.length > 10) {
    const ms = Date.parse(s);
    if (!Number.isNaN(ms)) {
      if (ms < now) return 'overdue';
      if (ms <= now + SOON_MS) return 'soon';
      return null; // later today — reminded when the hour approaches
    }
  }
  return 'today';
}

/**
 * All open tasks + study items that need a reminder. Each item is reminded
 * at most once per due value (dedupe key in the `notifications` table), so a
 * recurring task that rolls its due date forward gets one fresh reminder.
 */
export function collectDue(now = Date.now()) {
  const today = localToday();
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

  const items = db
    .prepare(
      `SELECT i.id, i.title, i.kind, i.due, c.name AS course_name
       FROM study_items i
       LEFT JOIN courses c ON c.id = i.course_id
       WHERE i.done = 0 AND i.due IS NOT NULL`
    )
    .all();
  for (const it of items) {
    const status = dueStatus(it.due, today, now);
    if (!status) continue;
    const verb = status === 'overdue' ? 'Was due' : 'Due';
    const lines = [`${KIND_LABELS[it.kind] || 'Item'}${it.course_name ? ` · ${it.course_name}` : ''}`];
    lines.push(`${verb} ${dueLabel(it.due)}`);
    out.push({
      key: `study:${it.id}:${it.due}`,
      title: `${status === 'overdue' ? 'Overdue' : status === 'soon' ? 'Due soon' : 'Due today'}: ${it.title}`,
      message: lines.join('\n'),
      tag: status === 'overdue' ? 'rotating_light' : status === 'soon' ? 'hourglass' : 'alarm_clock',
    });
  }
  return out;
}

/** POST one message to the configured ntfy topic. */
export async function sendNtfy(title, message, { tag = 'bell', priority = 3 } = {}) {
  const topic = ntfyTopic();
  if (!topic) throw new Error('ntfy topic is not configured (Settings → Notifications)');
  const res = await fetch(`${ntfyUrl()}/${encodeURIComponent(topic)}`, {
    method: 'POST',
    body: message,
    signal: AbortSignal.timeout(10_000),
    headers: {
      Title: title,
      Priority: String(priority),
      ...(tag ? { Tags: tag } : {}),
    },
  });
  if (!res.ok) throw new Error(`ntfy answered ${res.status}`);
}

/** Drop dedupe rows older than the prune window so the table stays tiny. */
function prune() {
  db.prepare(`DELETE FROM notifications WHERE sent_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${PRUNE_AFTER_DAYS} days')`).run();
}

/**
 * One check cycle: send every due/overdue reminder that hasn't been sent yet.
 * Returns { sent } and, when nothing ran, { skipped }.
 */
export async function runCheck() {
  if (!isEnabled()) return { sent: 0, skipped: 'disabled' };
  if (!ntfyTopic()) return { sent: 0, skipped: 'no topic' };
  let sent = 0;
  for (const n of collectDue()) {
    if (db.prepare('SELECT 1 AS x FROM notifications WHERE key = ?').get(n.key)) continue;
    try {
      await sendNtfy(n.title, n.message, { tag: n.tag });
      db.prepare('INSERT INTO notifications (key, title, message) VALUES (?, ?, ?)').run(n.key, n.title, n.message);
      setSetting('ntfy_last_sent', new Date().toISOString());
      delSetting('ntfy_last_error');
      sent++;
      console.log(`[notify] sent: ${n.title}`);
    } catch (e) {
      setSetting('ntfy_last_error', e.message);
      console.error(`[notify] failed to send "${n.title}": ${e.message}`);
      break; // ntfy unreachable — stop for this tick, retry on the next one
    }
  }
  prune();
  return { sent };
}

/** Explicit test message (Settings → Send test). */
export async function sendTest() {
  await sendNtfy('Daydeck test', 'If you can read this on your phone, notifications work.', { tag: 'white_check_mark' });
}

export function startNotifyPoller() {
  const minutes = Math.max(1, Number(process.env.NOTIFY_CHECK_MINUTES || 15));
  const tick = async () => {
    try {
      await runCheck();
    } catch (e) {
      console.error(`[notify] check error: ${e.message}`);
    }
  };
  tick();
  const t = setInterval(tick, minutes * 60000);
  if (typeof t.unref === 'function') t.unref();
}
