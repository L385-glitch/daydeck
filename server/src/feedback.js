// Feedback to the developer, and replies back (Settings → Feedback, Today).
//
// Every friend runs their own Daydeck, so feedback has to leave this
// install: it goes to a small relay (feedback-relay/, a Cloudflare Worker)
// that forwards it to the developer's Telegram. The developer's Telegram
// replies and /ask questions come back the same way. This file never talks
// to Telegram and knows no token.
//
//   send       → a row in feedback_messages ('out', 'pending') → POST relay /v1/messages → 'sent'
//                (offline / relay down: stays pending, retried by the poller)
//   poll       → GET relay /v1/inbox → new replies and questions as 'in' rows
//
// Without a relay address Feedback is off: no route answers, nothing polls,
// nothing is shown.
import fs from 'node:fs';
import { db, setting, setSetting, delSetting } from './db.js';
import { versionInfo, versionLabel } from './version.js';
import { enabledModules } from './modules/index.js';
import { tr } from './i18n.js';

// The address of the deployed relay (feedback-relay/README.md, step 7).
// Built into releases; empty = Feedback is hidden. A Docker install can set
// or override it with DAYDECK_FEEDBACK_URL ("off" switches it off).
export const RELAY_URL = 'https://daydeck-feedback.luca-dd.workers.dev';

export const OUT_KINDS = ['bug', 'idea', 'other', 'answer', 'reply'];
const MAX_TEXT = 3000;
// Replies should feel instant. Each check is one Worker request and about one
// KV read: 4,320 a day per install running around the clock, so ~16 such
// installs stay under Cloudflare's free 100,000 a day.
const POLL_SECONDS = 20;
const CHECK_AT_MOST_EVERY_MS = POLL_SECONDS * 1000; // when a page asks for a fresh check
const TIMEOUT_MS = 10_000;

export function relayUrl() {
  const env = (process.env.DAYDECK_FEEDBACK_URL ?? '').trim();
  if (env.toLowerCase() === 'off') return '';
  return (env || RELAY_URL).replace(/\/+$/, '');
}

export const feedbackEnabled = () => !!relayUrl();

/** A random id for this install (made once). Addresses the developer's replies to it. */
export function installId() {
  let id = setting('feedback_install_id');
  if (!id) {
    id = crypto.randomUUID();
    setSetting('feedback_install_id', id);
  }
  return id;
}

export const ownerName = () => setting('feedback_owner') || 'the developer';

// Introducing Feedback, once per install (not per device): 'new' → the
// "You can give feedback now" notice was shown ('shown') → the person opened
// Feedback once ('opened'), which also clears the blue dot on its button.
const INTRO_STEPS = ['new', 'shown', 'opened'];
export const introStep = () => (INTRO_STEPS.includes(setting('feedback_intro')) ? setting('feedback_intro') : 'new');
/** Moves forward only. Returns false for an unknown step. */
export function advanceIntro(step) {
  if (!INTRO_STEPS.includes(step)) return false;
  if (INTRO_STEPS.indexOf(step) > INTRO_STEPS.indexOf(introStep())) setSetting('feedback_intro', step);
  return true;
}

const PLATFORMS = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

/** App info sent along with every message (the dialog shows it under "show"). */
export function serverDiag() {
  const v = versionInfo();
  let platform = PLATFORMS[process.platform] || process.platform;
  if (v.channel !== 'desktop' && fs.existsSync('/.dockerenv')) platform += ' (Docker)';
  return {
    version: versionLabel(v),
    platform,
    sections: enabledModules()
      .map((m) => m.id)
      .join(', '),
  };
}

const nowIso = () => new Date().toISOString();
const clip = (v, max) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length > max ? s.slice(0, max) : s;
};
const parse = (s) => {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};

async function relay(path, opts = {}) {
  const res = await fetch(relayUrl() + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || `relay answered ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

// ---------- sending ----------

/**
 * Save a message and try to deliver it right away.
 * { kind, text, name?, diag?, replyTo? } — replyTo: for 'answer' the question's
 * id, for 'reply' the id of the developer's reply being answered.
 * → { message, delivered }. Throws on invalid input (err.statusCode = 400).
 */
export async function sendFeedback({ kind, text, name, diag, replyTo } = {}) {
  const bad = (m) => Object.assign(new Error(m), { statusCode: 400 });
  if (!OUT_KINDS.includes(kind)) throw bad('kind must be bug, idea, other, answer or reply');
  const body = clip(text, MAX_TEXT);
  if (!body) throw bad('Write something first');

  let quote = null;
  let inRow = null;
  if (kind === 'answer' || kind === 'reply') {
    inRow = db.prepare("SELECT * FROM feedback_messages WHERE direction = 'in' AND remote_id = ?").get(String(replyTo ?? ''));
    if (!inRow || inRow.kind !== (kind === 'answer' ? 'question' : 'reply')) throw bad('Nothing to answer with that id');
    quote = inRow.text;
  }

  // A name given here is remembered; without one (answers on Today) the remembered one is used.
  const who = name !== undefined ? clip(name, 60) : setting('feedback_name') || '';
  if (name !== undefined) who ? setSetting('feedback_name', who) : delSetting('feedback_name');

  const info = db
    .prepare(
      `INSERT INTO feedback_messages (direction, kind, text, name, client_id, reply_to, quote, diag, status)
       VALUES ('out', ?, ?, ?, ?, ?, ?, ?, 'pending')`
    )
    .run(kind, body, who || null, crypto.randomUUID(), inRow?.remote_id ?? null, quote, diag ? JSON.stringify(diag) : null);
  if (inRow) db.prepare('UPDATE feedback_messages SET answered_at = ?, read_at = COALESCE(read_at, ?) WHERE id = ?').run(nowIso(), nowIso(), inRow.id);

  await deliver(info.lastInsertRowid);
  const message = getMessage(info.lastInsertRowid);
  return { message, delivered: message.status === 'sent' };
}

/** Try to hand one pending message to the relay. Never throws. */
async function deliver(id) {
  const m = db.prepare("SELECT * FROM feedback_messages WHERE id = ? AND direction = 'out' AND status = 'pending'").get(id);
  if (!m || !feedbackEnabled()) return;
  try {
    const res = await relay('/v1/messages', {
      method: 'POST',
      body: JSON.stringify({
        install: installId(),
        clientId: m.client_id,
        kind: m.kind,
        text: m.text,
        name: m.name || undefined,
        question: m.kind === 'answer' ? m.quote : undefined,
        quote: m.kind === 'reply' ? m.quote : undefined,
        diag: parse(m.diag) || undefined,
      }),
    });
    db.prepare("UPDATE feedback_messages SET status = 'sent', remote_id = ?, sent_at = ?, error = NULL WHERE id = ?").run(String(res.id), nowIso(), id);
  } catch (e) {
    // 4xx (except "too many") won't get better by retrying.
    const final = e.status >= 400 && e.status < 500 && e.status !== 429;
    db.prepare('UPDATE feedback_messages SET status = ?, error = ? WHERE id = ?').run(final ? 'failed' : 'pending', e.message, id);
  }
}

export async function deliverPending() {
  const ids = db.prepare("SELECT id FROM feedback_messages WHERE direction = 'out' AND status = 'pending' ORDER BY id").all();
  for (const { id } of ids) await deliver(id);
}

// ---------- receiving ----------

let lastCheck = 0;

/** Fetch the developer's replies and open questions. Returns the number of new items. */
export async function checkInbox() {
  if (!feedbackEnabled()) return 0;
  lastCheck = Date.now();
  const box = await relay(`/v1/inbox?install=${encodeURIComponent(installId())}`);
  if (box.owner) setSetting('feedback_owner', clip(box.owner, 60));
  setSetting('feedback_checked_at', nowIso());

  const insert = db.prepare(
    `INSERT INTO feedback_messages (direction, kind, text, remote_id, reply_to, quote, created_at)
     VALUES ('in', ?, ?, ?, ?, ?, ?) ON CONFLICT(remote_id) DO NOTHING`
  );
  const quoteOf = db.prepare("SELECT text FROM feedback_messages WHERE direction = 'out' AND remote_id = ?");
  let added = 0;
  db.transaction(() => {
    for (const m of Array.isArray(box.messages) ? box.messages : []) {
      if (!m?.id || typeof m.text !== 'string') continue;
      const replyTo = m.replyTo ? String(m.replyTo) : null;
      const quote = replyTo ? quoteOf.get(replyTo)?.text ?? null : null;
      added += insert.run('reply', clip(m.text, MAX_TEXT), String(m.id), replyTo, quote, m.at || nowIso()).changes;
    }
    const open = (Array.isArray(box.questions) ? box.questions : []).filter((q) => q?.id && typeof q.text === 'string');
    for (const q of open) added += insert.run('question', clip(q.text, 500), String(q.id), null, null, q.at || nowIso()).changes;
    // A question the developer closed disappears unless it was answered already.
    const openIds = new Set(open.map((q) => String(q.id)));
    for (const q of db.prepare("SELECT id, remote_id FROM feedback_messages WHERE direction = 'in' AND kind = 'question' AND status IS NULL").all()) {
      if (!openIds.has(q.remote_id)) db.prepare("UPDATE feedback_messages SET status = 'closed' WHERE id = ?").run(q.id);
    }
  })();
  return added;
}

/** A check unless one ran in the last two minutes (pages ask when they open). */
export async function checkSoon() {
  if (Date.now() - lastCheck < CHECK_AT_MOST_EVERY_MS) return 0;
  await deliverPending();
  return checkInbox();
}

export function startFeedbackPoller() {
  if (!feedbackEnabled()) return;
  // Offline, every check fails: log the first failure of a streak only.
  let failing = false;
  const tick = async () => {
    try {
      await deliverPending();
      await checkInbox();
      if (failing) console.log('[feedback] relay reachable again');
      failing = false;
    } catch (e) {
      if (!failing) console.error(`[feedback] check failed: ${e.message} (retrying every ${POLL_SECONDS} s, quietly)`);
      failing = true;
    }
  };
  const first = setTimeout(tick, 15_000);
  const t = setInterval(tick, POLL_SECONDS * 1000);
  for (const x of [first, t]) if (typeof x.unref === 'function') x.unref();
}

// ---------- reading ----------

function getMessage(id) {
  return shape(db.prepare('SELECT * FROM feedback_messages WHERE id = ?').get(id));
}

function shape(r) {
  if (!r) return r;
  const { client_id, diag, ...rest } = r; // eslint-disable-line no-unused-vars
  return rest;
}

/** What Today shows: unread replies and open, unanswered questions, oldest first. */
export function inboxItems() {
  return db
    .prepare(
      `SELECT * FROM feedback_messages
       WHERE direction = 'in' AND read_at IS NULL AND answered_at IS NULL AND status IS NULL
       ORDER BY created_at, id`
    )
    .all()
    .map(shape);
}

/** Everything both ways, newest first (Settings → Feedback). */
export function history(limit = 30) {
  return db
    .prepare("SELECT * FROM feedback_messages WHERE NOT (direction = 'in' AND kind = 'question' AND status = 'closed' AND answered_at IS NULL) ORDER BY created_at DESC, id DESC LIMIT ?")
    .all(limit)
    .map(shape);
}

/** "Not now" / "OK": hides an item from Today (it stays in the history). */
export function dismiss(id) {
  return db.prepare("UPDATE feedback_messages SET read_at = COALESCE(read_at, ?) WHERE id = ? AND direction = 'in'").run(nowIso(), id).changes > 0;
}

/** For the reminder hook (desktop notifications, ntfy): one per new reply or question. */
export function feedbackNotifications() {
  if (!feedbackEnabled()) return [];
  const owner = ownerName();
  const name = owner === 'the developer' ? 'The developer' : owner;
  return inboxItems().map((m) => ({
    key: `feedback:${m.remote_id}`,
    title: m.kind === 'question' ? tr('{name} asks', { name }) : tr('{name} replied', { name }),
    message: m.text.length > 200 ? `${m.text.slice(0, 199)}…` : m.text,
    tag: 'speech_balloon',
  }));
}
