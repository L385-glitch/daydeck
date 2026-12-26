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

/** Ask for changes from other devices while Daydeck is visible. Returns a stop function. */
export function watchChanges() {
  let seen = null;
  let asking = false;
  async function check() {
    if (asking || document.hidden) return;
    asking = true;
    try {
      const res = await send('/api/changes', { cache: 'no-store', headers: CLIENT_HEADER });
      if (!res.ok) return;
      const { changes } = await res.json();
      if (seen !== null && changes !== seen) refresh();
      seen = changes;
    } catch {
      /* offline: again next time */
    } finally {
      asking = false;
    }
  }
  check();
  const t = setInterval(check, POLL_MS);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  return () => {
    clearInterval(t);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', check);
  };
}
