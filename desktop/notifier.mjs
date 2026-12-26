// Native OS notifications for the desktop app (ROADMAP Phase 2).
//
// Every 20 seconds the app asks its backend — the built-in server, or a
// Daydeck server it's connected to — what needs a reminder
// (GET /api/notifications/due) and shows a native notification for each item
// it hasn't shown yet. What was shown is remembered per computer and per
// backend (notified.json), so the NAS's ntfy channel and every desktop app
// each remind independently.
import { Notification } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from './i18n.mjs';

// 20 s: replies from the developer (Feedback) should pop up right away. It's
// a request to the app's own backend, so it costs nothing.
const EVERY_MS = 20 * 1000;
const FIRST_MS = 15 * 1000;
const MAX_PER_ROUND = 5; // more than that → one summary notification
const KEEP_DAYS = 90;

let opts = null; // { dataDir, getBackend, isEnabled, onClick }
let timer = null;

function storePath() {
  return path.join(opts.dataDir, 'notified.json');
}
function readStore() {
  try {
    return JSON.parse(fs.readFileSync(storePath(), 'utf8'));
  } catch {
    return {};
  }
}
function writeStore(store) {
  try {
    fs.writeFileSync(storePath(), JSON.stringify(store));
  } catch (e) {
    console.error('[notifier] could not save notified.json', e);
  }
}

export function supported() {
  return Notification.isSupported();
}

/** Show one native notification; clicking it brings Daydeck to the front. */
export function show(title, body, hash = '') {
  if (!supported()) return false;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => opts?.onClick?.(hash));
  n.on('failed', (_event, error) => console.error('[notifier] not shown:', error));
  n.show();
  return true;
}

/**
 * Like show(), but tells whether the system really showed it, for "Send test":
 * { ok, unconfirmed? }.
 * From Electron 42 on, macOS refuses notifications from apps without a paid Apple
 * signature (tried with 45 on 26 Dec 2026). So: stay on 39–41 until Daydeck is signed.
 * And there's probably no way back: 42+ uses another macOS interface, and an app that used it
 * once gets nothing through the old one any more, without an error (Daydeck Test, 26 Dec 2026).
 * Never release a version with 42+ before notifications were tried on a Mac.
 */
export function showAndCheck(title, body) {
  if (!supported()) return Promise.resolve({ ok: false });
  return new Promise((resolve) => {
    const n = new Notification({ title, body, silent: false });
    const timer = setTimeout(() => resolve(process.platform === 'darwin' ? { ok: false, unconfirmed: true } : { ok: true }), 4000); // no news
    const done = (ok) => (clearTimeout(timer), resolve({ ok }));
    n.on('show', () => done(true));
    n.on('failed', (_event, error) => {
      console.error('[notifier] not shown:', error);
      done(false);
    });
    n.show();
  });
}

/** One round: fetch due items from the backend, show the new ones. */
export async function checkNow() {
  if (!opts || !opts.isEnabled() || !supported()) return { shown: 0, skipped: true };
  const backend = opts.getBackend();
  if (!backend) return { shown: 0, skipped: true };
  const res = await fetch(`${backend}/api/notifications/due`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`backend answered HTTP ${res.status}`);
  const { items = [] } = await res.json();

  const store = readStore();
  const seen = store[backend] || {};
  const fresh = items.filter((i) => i?.key && !seen[i.key]);
  const now = Date.now();
  if (fresh.length > MAX_PER_ROUND) {
    for (const i of fresh.slice(0, MAX_PER_ROUND - 1)) show(i.title, i.message, i.href || '#/tasks');
    show('Daydeck', tr('{n} more tasks are due or overdue', { n: fresh.length - MAX_PER_ROUND + 1 }), '#/tasks');
  } else {
    for (const i of fresh) show(i.title, i.message, i.href || '#/tasks'); // items may name their page
  }
  for (const i of fresh) seen[i.key] = now;
  // Forget old entries so the file stays small.
  for (const [k, at] of Object.entries(seen)) if (now - at > KEEP_DAYS * 86400000) delete seen[k];
  store[backend] = seen;
  writeStore(store);
  return { shown: fresh.length };
}

export function startNotifier(o) {
  opts = o;
  stopNotifier();
  const tick = () => checkNow().catch((e) => console.warn(`[notifier] ${e.message}`));
  timer = setTimeout(function loop() {
    tick();
    timer = setTimeout(loop, EVERY_MS);
  }, FIRST_MS);
}

export function stopNotifier() {
  if (timer) clearTimeout(timer);
  timer = null;
}
