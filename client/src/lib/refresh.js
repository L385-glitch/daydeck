// Fresh data without rebuilding the page. Pages register how they reload
// (onRefresh) and refresh() runs that in place: after a quick add, when
// changes made offline were sent, and when something changed on another device
// (a cheap question to the server every few seconds while visible).
// Forms stay as they are; while something is being typed or a window is open
// the refresh waits.
import { anyModalOpen } from './dialog.svelte.js';
import { CLIENT_HEADER } from './client.js';
import { send } from './net.js';

const POLL_MS = 10_000;
const RETRY_MS = 1000;

const subs = new Set();
/** Call fn on every refresh. Returns an unsubscribe function (use it as an $effect's cleanup). */
export function onRefresh(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

const isText = (el) =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !/^(checkbox|radio|button|submit|range|color|file)$/.test(el.type));

/** Is someone in the middle of something? A window is open, or a filled field has the cursor. */
export function busy() {
  const el = document.activeElement;
  return anyModalOpen() || (isText(el) && !!el.value);
}

/** Also counts half-filled forms without the cursor in them (before the page is rebuilt). */
export function hasDraft() {
  if (busy() || document.activeElement?.isContentEditable) return true;
  return [...document.querySelectorAll('main textarea, main input')].some((el) => isText(el) && el.type !== 'time' && el.value && el.value !== el.defaultValue);
}

let waiting = null;
export function refresh() {
  if (waiting) return;
  const run = () => {
    if (busy()) {
      waiting = setTimeout(run, RETRY_MS);
      return;
    }
    waiting = null;
    for (const fn of [...subs]) Promise.resolve().then(fn).catch(() => {}); // offline: what's shown stays
  };
  waiting = setTimeout(run, 0);
}

/** Ask for changes from other devices while Daydeck is visible. Returns a stop function.
 * The server can ask for shorter pauses (`again`), and the phone app is told
 * about changes right away (daydeck:remote-change, lib/phone/link.js). */
export function watchChanges() {
  let seen = null;
  let asking = false;
  let missed = false; // told about a change while asking
  let pause = POLL_MS;
  let timer = null;
  async function check() {
    if (document.hidden) return;
    if (asking) return void (missed = true);
    asking = true;
    missed = false;
    try {
      const res = await send('/api/changes', { cache: 'no-store', headers: CLIENT_HEADER });
      if (!res.ok) return;
      const { changes, again } = await res.json();
      pause = again || POLL_MS;
      if (seen !== null && changes !== seen) refresh();
      seen = changes;
    } catch {
      /* offline: again next time */
    } finally {
      asking = false;
      if (missed) check();
    }
  }
  let stopped = false;
  const next = () => stopped || (timer = setTimeout(() => check().finally(next), pause));
  check().finally(next);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  window.addEventListener('daydeck:remote-change', check);
  return () => {
    clearTimeout(timer);
    stopped = true;
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', check);
    window.removeEventListener('daydeck:remote-change', check);
  };
}
