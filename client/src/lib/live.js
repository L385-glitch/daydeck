// Live calendar updates.
//
// While the page is visible, ask the server every few seconds whether calendar
// events changed (the server pulls CalDAV changes as part of answering). When
// the version moves, every subscriber reloads its events. Hidden tabs don't
// poll; coming back to the tab checks immediately.
import { todayIso } from './util.js';

const POLL_MS = 10_000;

let version = null;
let timer = null;
let busy = false;
const subs = new Set();

async function check() {
  if (busy || document.hidden) return;
  busy = true;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const res = await fetch(`/api/calendar/live?tz=${encodeURIComponent(tz)}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { version: v } = await res.json();
    if (version !== null && v !== version) for (const fn of subs) fn();
    version = v;
  } catch {
    /* offline: try again next tick */
  } finally {
    busy = false;
  }
}

function onVisible() {
  if (!document.hidden) check();
}

function start() {
  if (timer) return;
  check();
  timer = setInterval(check, POLL_MS);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);
}

function stop() {
  clearInterval(timer);
  timer = null;
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('focus', onVisible);
}

/** Call fn whenever calendar events change on the server. Returns an unsubscribe function. */
export function onCalendarChange(fn) {
  subs.add(fn);
  start();
  return () => {
    subs.delete(fn);
    if (!subs.size) stop();
  };
}

/** Call fn when the local date changes (midnight, or a tab reopened the next day). */
export function onDayChange(fn) {
  let day = todayIso();
  const tick = () => {
    const now = todayIso();
    if (now !== day) {
      day = now;
      fn(now);
    }
  };
  const t = setInterval(tick, 30_000);
  document.addEventListener('visibilitychange', tick);
  return () => {
    clearInterval(t);
    document.removeEventListener('visibilitychange', tick);
  };
}
