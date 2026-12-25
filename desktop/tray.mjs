// Quests timer in the menu bar / system tray (ROADMAP.md, Phase 4).
//
// Only while the backend has the Quests section switched on. Every few
// seconds the app asks its backend (the built-in server or a connected
// Daydeck server) what's running (GET /api/quests/timer), so a timer started
// on the phone shows here too.
//   macOS:   the elapsed time sits next to the icon in the menu bar.
//   Windows: the icon in the tray; hover for the time, click for the menu.
// A global shortcut (Ctrl/Cmd+Alt+T) stops the running timer, or starts the
// last one again.
//
// Click the icon: a small panel drops down with today's tasks (start the
// timer on one, tick it off) — opts.togglePanel(trayBounds), built in
// main.mjs. Right-click: the menu below (Stop / Start again / Open…).
import { Tray, Menu, nativeImage, globalShortcut } from 'electron';
import { tr } from './i18n.mjs';

const POLL_MS = 15 * 1000;
const SHORTCUT = 'CommandOrControl+Alt+T';
const ICON_1X =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAnUlEQVR42p1TQQ3AIAzECRKQgAQkIGESJgEJlTQJSEAC43EkTWgLW5P7tNc2vQPn7LiB39GBXxHZgPil8RporHmioWYGMXIZSEBhQ0lrTiA8A14Q0aPWwV2iYos3RPTgVE0wOnCBJGEzkvlggMidyevQpWVA2CksnBAkEcWCsKjubAxKs2nj9L2zc+Y7IJbffq7EzuGo1mbt3giourzsBEfVneNF4wAAAABJRU5ErkJggg==';
const ICON_2X =
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABOklEQVR42u1XbQ2EMAydg0k4CUhAwiQgAQmTgIRJQAISTsIkTMLdSHrJ0nRdC+MSctekf6Afr6+jHcbcVMasL6TjH8BPALBZp6wrAWCFd/aKxI+sgUha0wA+XWRWJMY6n03OVb0h5djolnyDPtdkqoAJPWifv+W/H56EnKmqN8QMxUYZI0kPJqbeV+xaAAz4qlphUfWRsZUAMBCjZIGdE05AvRYAboXjACzI2HYAYFHMxQiDPhvtkgIwEEtkqwl6ia0mqEYOAYgdAUQpAK84hJoVLpkr5Gc4m/7b1LUc8CCyJ6vHg6gpvtc6VYx1dhy3JqJ0AiYNm66y062wAOou4bQVeCJIguePyhr3BHti6qUgSjCf61hi7PzZz8ihkyzVeIR2rq9eCCSC7SX/B7sMkCAULQjwbLjdb/YbEs0ealbzUioAAAAASUVORK5CYII=';

let opts = null; // { getBackend, open(hash), notify(title, body), togglePanel(bounds) }
let tray = null;
let state = { enabled: false, running: null, last: null, offsetMs: 0 };
let pollTimer = null;
let tickTimer = null;
let shortcutOn = false;

function icon() {
  const img = nativeImage.createFromDataURL(`data:image/png;base64,${ICON_1X}`);
  img.addRepresentation({ scaleFactor: 2, dataURL: `data:image/png;base64,${ICON_2X}` });
  if (process.platform === 'darwin') img.setTemplateImage(true); // follows light/dark menu bar
  return img;
}

function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  return h ? `${h}:${m}` : `0:${m}`;
}
const elapsed = () =>
  state.running ? (Date.now() + state.offsetMs - Date.parse(state.running.started_at)) / 1000 : 0;

async function api(method, path, body) {
  const backend = opts.getBackend();
  if (!backend) throw new Error('no backend');
  const res = await fetch(backend + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null; // the Quests section is off
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function poll() {
  try {
    const r = await api('GET', '/api/quests/timer');
    if (!r) {
      state = { enabled: false, running: null, last: null, offsetMs: 0 };
    } else {
      // Server and computer clocks may differ; time from the server's view.
      const offsetMs = r.now ? Date.parse(r.now) - Date.now() : 0;
      state = { enabled: true, running: r.running, last: r.last, offsetMs };
    }
  } catch {
    /* backend unreachable: keep the last known state */
  }
  render();
}

async function toggle() {
  try {
    if (state.running) {
      const r = await api('POST', '/api/quests/timer/stop', {});
      const e = r?.stopped;
      if (e) opts.notify(tr('Timer stopped'), `${e.title || tr('Untitled')} · ${clock((Date.parse(e.ended_at) - Date.parse(e.started_at)) / 1000)} h`);
    } else if (state.last?.task_id && state.last.task_done === false) {
      // Only tasks are timed: restart the last task while it's still open.
      const r = await api('POST', '/api/quests/timer/start', { task_id: state.last.task_id });
      if (r?.running) opts.notify(tr('Timer started'), r.running.title || tr('Untitled'));
    } else {
      opts.open('#/quests/home');
    }
  } catch (e) {
    console.warn(`[tray] ${e.message}`);
  }
  poll();
}

function menu() {
  const r = state.running;
  const items = [];
  if (r) {
    items.push({ label: `${r.title || tr('Untitled')} — ${clock(elapsed())}`, enabled: false });
    if (r.quest_title) items.push({ label: r.quest_title, enabled: false });
    items.push({ label: tr('Stop timer'), accelerator: SHORTCUT, click: toggle });
  } else if (state.last?.task_id && state.last.task_done === false) {
    items.push({ label: tr('No timer running'), enabled: false });
    items.push({ label: tr('Start “{title}” again', { title: state.last.title || tr('Untitled') }), accelerator: SHORTCUT, click: toggle });
  } else {
    items.push({ label: tr('No timer running'), enabled: false });
  }
  items.push({ type: 'separator' });
  items.push({ label: tr('Open Quests'), click: () => opts.open('#/quests/home') });
  items.push({ label: tr('Open Daydeck'), click: () => opts.open('') });
  return Menu.buildFromTemplate(items);
}

function render() {
  if (!state.enabled) {
    if (tray) {
      tray.destroy();
      tray = null;
    }
    if (shortcutOn) {
      globalShortcut.unregister(SHORTCUT);
      shortcutOn = false;
    }
    return;
  }
  if (!tray) {
    tray = new Tray(icon());
    // Click: the task panel. Right-click (or Ctrl-click on a Mac): the menu.
    tray.on('click', () => (opts.togglePanel ? opts.togglePanel(tray.getBounds()) : tray?.popUpContextMenu(menu())));
    tray.on('right-click', () => tray?.popUpContextMenu(menu()));
  }
  if (!shortcutOn) shortcutOn = globalShortcut.register(SHORTCUT, toggle); // false if another app has it
  const r = state.running;
  if (process.platform === 'darwin') tray.setTitle(r ? ` ${clock(elapsed())}` : '', { fontType: 'monospacedDigit' });
  tray.setToolTip(r ? `Daydeck — ${r.title || tr('Untitled')} (${clock(elapsed())})` : tr('Daydeck — no timer running'));
  // No setContextMenu: it would take over the left click on macOS (the panel).
}

/** The timer changed (e.g. started from the panel): update the menu bar now. */
export function refreshTray() {
  if (opts) poll();
}

export function startTrayTimer(o) {
  opts = o;
  stopTrayTimer();
  poll();
  pollTimer = setInterval(poll, POLL_MS);
  // The menu-bar clock shows minutes; refresh it a few times a minute.
  tickTimer = setInterval(() => state.running && render(), 10 * 1000);
}

export function stopTrayTimer() {
  clearInterval(pollTimer);
  clearInterval(tickTimer);
  if (shortcutOn) globalShortcut.unregister(SHORTCUT);
  shortcutOn = false;
}
