// Push reminders to the iPhone via ntfy (https://ntfy.sh): a tiny pub/sub
// server that runs next to daydeck and that the free "ntfy" iOS app
// subscribes to. daydeck POSTs a message to the topic; ntfy pushes it to the
// phone (real APNs push, no Apple developer account needed).
//
// Config: Settings -> Notifications (stored in the DB, wins) or the
// NTFY_URL / NTFY_TOPIC environment variables (fallback).
import { db, setting, setSetting, delSetting } from './db.js';
import { collectModuleNotifications } from './modules/index.js';
import { feedbackNotifications } from './feedback.js';
import { userDay } from './routes/helpers.js';
import { fallbackTz, tzInstant, tzParts } from './tz.js';
import { language, tr } from './i18n.js';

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

/** From when on a day its date-only tasks are announced (HH:MM, Settings → Notifications). */
export const DEFAULT_FROM = '08:00';
export const notifyFrom = () => (/^\d{2}:\d{2}$/.test(setting('notify_from') || '') ? setting('notify_from') : DEFAULT_FROM);

function dueLabel(due) {
  const day = String(due).slice(0, 10);
  const time = String(due).length > 10 ? String(due).slice(11, 16) : '';
  if (language() === 'de') return `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.${time ? ` ${time}` : ''}`;
  return time ? `${day} ${time}` : day;
}

/**
 * Which reminder (if any) is due for a due value right now:
 *  - 'overdue' — due date/time already passed
 *  - 'soon'    — time-specific due date within the next hour
 *  - 'today'   — date-only due date is today
 *  - null      — not yet (or not applicable)
 * Date-only ones wait for the morning (notifyFrom) instead of coming at
 * midnight. Days and times are the user's, whatever zone the server runs in.
 */
export function dueStatus(due, today, now) {
  const s = String(due);
  const day = s.slice(0, 10);
  if (s.length > 10) {
    const [y, mo, d] = day.split('-').map(Number);
    const [hh, mi] = s.slice(11, 16).split(':').map(Number);
    const at = tzInstant(y, mo, d, hh, mi, 0, fallbackTz());
    if (Number.isNaN(at)) return null;
    return at < now ? 'overdue' : at <= now + SOON_MS ? 'soon' : null;
  }
  if (day > today) return null;
  const p = tzParts(now, fallbackTz());
  if (`${String(p.hh).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}` < notifyFrom()) return null;
  return day < today ? 'overdue' : 'today';
}

/**
 * Everything that needs a reminder right now. Each enabled module provides
 * its own due items (modules/<id>/index.js `notifications`); disabled modules
 * provide nothing. Each item is reminded at most once per due value (dedupe
 * key in the `notifications` table), so a recurring task that rolls its due
 * date forward gets one fresh reminder.
 */
export function collectDue(now = Date.now()) {
  const today = userDay(new Date(now));
  // + new replies / questions from the developer (Feedback), so they also
  // reach the desktop app's native notifications and ntfy.
  return [...collectModuleNotifications({ today, now, dueStatus, dueLabel }), ...feedbackNotifications()];
}

/**
 * HTTP headers only carry Latin-1 (an emoji makes fetch throw, umlauts arrive
 * garbled), so any other title is sent RFC 2047-encoded, which ntfy decodes.
 */
function headerText(s) {
  const text = String(s).replace(/\s+/g, ' ').trim();
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text).toString('base64')}?=`;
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
      Title: headerText(title),
      Priority: String(priority),
      ...(tag ? { Tags: tag } : {}),
    },
  });
  if (!res.ok) {
    const err = new Error(`ntfy answered ${res.status}`);
    err.badMessage = res.status === 400 || res.status === 413; // this message, not the server
    throw err;
  }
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
      if (e.badMessage) continue; // only this one is refused: the others still go out
      break; // ntfy unreachable — stop for this tick, retry on the next one
    }
  }
  prune();
  return { sent };
}

/** Are reminders to the phone set up and switched on? */
export const canPush = () => isEnabled() && !!ntfyTopic();

/** Something that can't wait for the next check (the end of a Pomodoro round). Never throws; not repeated if it fails. */
export async function pushNow(title, message, options) {
  if (!canPush()) return false;
  try {
    await sendNtfy(title, message, options);
    setSetting('ntfy_last_sent', new Date().toISOString());
    delSetting('ntfy_last_error');
    return true;
  } catch (e) {
    setSetting('ntfy_last_error', e.message);
    console.error(`[notify] failed to send "${title}": ${e.message}`);
    return false;
  }
}

/** Explicit test message (Settings → Send test). */
export async function sendTest() {
  await sendNtfy(tr('Daydeck test'), tr('If you can read this on your phone, notifications work.'), { tag: 'white_check_mark' });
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
