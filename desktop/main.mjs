// Daydeck desktop shell (ROADMAP.md, Phase 2).
//
// The main process runs the normal Daydeck server (Fastify + SQLite) in-process
// on 127.0.0.1 and opens a window on it. Nothing in server/ or client/ knows it
// is running in Electron: platform differences are just env vars
// (HOST, PORT, DATA_DIR, PUBLIC_DIR). Quitting the app stops the server.
//
//   Data:  macOS   ~/Library/Application Support/Daydeck/app.db
//          Windows %APPDATA%\Daydeck\app.db
//
// The port is random on first launch and then kept (desktop.json) so the page
// origin stays the same — tab order, Today layout and the offline queue live in
// localStorage, which is per origin. A new port is only picked if the old one
// is taken.
//
// DAYDECK_SMOKE_TEST=1 starts the server on a throwaway data folder, loads the
// UI in a hidden window, checks a few requests and exits 0/1 (used in CI).
import { app, BrowserWindow, Menu, dialog, ipcMain, powerMonitor, screen, shell } from 'electron';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { initUpdater, checkForUpdates } from './updater.mjs';
import { initServerUpdate, checkServerUpdate, serverUpdateStatus } from './serverUpdate.mjs';
import { startNotifier, checkNow as checkNotifications, show as showNotification, showAndCheck, supported as notificationsSupported } from './notifier.mjs';
import { startTrayTimer, stopTrayTimer, refreshTray } from './tray.mjs';
import { editMenu, language, role, setLanguage, tr, windowMenu } from './i18n.mjs';

const HOST = '127.0.0.1';
const SMOKE = process.env.DAYDECK_SMOKE_TEST === '1';
const isMac = process.platform === 'darwin';
const HERE = path.dirname(fileURLToPath(import.meta.url));

// "Daydeck Test" (scripts/prepare.mjs, DAYDECK_TEST_APP=1): a second app next to
// the real one, with its own data folder. It tries out the phone app, never
// updates itself and sends no feedback.
const TEST_APP = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')).daydeckTest === true;
  } catch {
    return false;
  }
})();
if (TEST_APP) Object.assign(process.env, { DAYDECK_PHONE: '1', DAYDECK_NO_UPDATE: '1', DAYDECK_FEEDBACK_URL: 'off' });

// Fixed folder name regardless of how Electron derives the app name.
app.setPath('userData', path.join(app.getPath('appData'), TEST_APP ? 'Daydeck Test' : 'Daydeck'));
const DATA_DIR = SMOKE ? fs.mkdtempSync(path.join(os.tmpdir(), 'daydeck-smoke-')) : app.getPath('userData');
const CONFIG_PATH = path.join(DATA_DIR, 'desktop.json');

let mainWindow = null;
let origin = null;
// Backend: the built-in server (local) or a Daydeck server this app is connected to.
let remote = false;
let fallbackFrom = null; // server URL that couldn't be reached at launch (using local data instead)

// ── desktop.json (port, window bounds) ───────────────────────────────────────
function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch {
    return {};
  }
}
function writeConfig(patch) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ ...readConfig(), ...patch }, null, 2));
  } catch (e) {
    console.error('[desktop] could not save desktop.json', e);
  }
}

// ── Port ─────────────────────────────────────────────────────────────────────
function listenOnce(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(null));
    srv.listen(port, HOST, () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}
async function choosePort() {
  const saved = Number(readConfig().port);
  if (Number.isInteger(saved) && saved > 1024 && saved < 65536 && (await listenOnce(saved))) return saved;
  const port = await listenOnce(0);
  if (!port) throw new Error('No free local port found');
  if (!SMOKE) writeConfig({ port });
  return port;
}

// ── Server ───────────────────────────────────────────────────────────────────
async function startServer() {
  const port = await choosePort();
  const bundle = path.join(app.getAppPath(), 'bundle');
  Object.assign(process.env, {
    NODE_ENV: 'production',
    HOST,
    PORT: String(port),
    DATA_DIR,
    PUBLIC_DIR: path.join(bundle, 'client', 'dist'),
    LOG_LEVEL: process.env.LOG_LEVEL || 'warn',
    DAYDECK_VERSION: app.getVersion(),
    DAYDECK_CHANNEL: 'desktop',
  });
  // server/src/index.js awaits app.listen() at top level, so this resolves
  // once the server is accepting connections.
  await import(pathToFileURL(path.join(bundle, 'server', 'src', 'index.js')).href);
  // Hooks the server calls (server/src/host.js): restart after a backup import.
  const { setHost } = await import(pathToFileURL(path.join(bundle, 'server', 'src', 'host.js')).href);
  setHost({
    restart: () => {
      app.relaunch();
      app.exit(0);
    },
  });
  if (TEST_APP) {
    const { lastLetters, wakePhones } = await import(pathToFileURL(path.join(bundle, 'server', 'src', 'phone', 'link.js')).href);
    powerMonitor.on('resume', wakePhones);
    powerMonitor.on('suspend', () => lastLetters());
    // Quitting: what the phone doesn't have yet goes into the relay's mailbox first.
    let done = false;
    powerMonitor.on('shutdown', () => {
      done = true; // the computer shuts down: don't hold it up
      lastLetters();
    });
    app.on('will-quit', (event) => {
      if (done) return;
      event.preventDefault();
      lastLetters().finally(() => {
        done = true;
        app.quit();
      });
    });
  }
  origin = `http://${HOST}:${port}`;
  return origin;
}

// ── Remote backend (a Daydeck server, e.g. the Docker install on a NAS) ──────
/** Check that `url` is a reachable Daydeck server. → { ok, origin, version } | { ok: false, error } */
async function probeServer(url) {
  let o;
  try {
    const u = new URL(String(url || '').trim());
    if (!['http:', 'https:'].includes(u.protocol)) return { ok: false, error: tr('The address must start with http:// or https://') };
    o = u.origin;
  } catch {
    return { ok: false, error: tr('That is not a valid address (e.g. http://192.168.1.10:3000)') };
  }
  try {
    const res = await fetch(`${o}/api/health`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return { ok: false, error: tr('{address} answered HTTP {status}', { address: o, status: res.status }) };
    const body = await res.json().catch(() => null);
    if (body?.name !== 'daydeck') return { ok: false, error: tr("{address} doesn't look like a Daydeck server", { address: o }) };
    return { ok: true, origin: o, version: body.version || null };
  } catch (e) {
    return { ok: false, error: tr("Can't reach {address} ({reason})", { address: o, reason: e?.cause?.code || e?.name || e?.message || tr('no answer') }) };
  }
}

/** At launch, with a server configured: connect, or ask what to do. Returns true if connected. */
async function connectConfiguredServer(server) {
  for (;;) {
    const p = await probeServer(server);
    if (p.ok) {
      origin = p.origin;
      remote = true;
      return true;
    }
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      message: tr("Can't reach your Daydeck server"),
      detail: `${p.error}\n\n${tr('Check that the server is running and that this computer can reach it (e.g. Tailscale is connected).')}`,
      buttons: [tr('Try again'), tr("Use this computer's data"), tr('Quit')],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 0) continue;
    if (response === 2) {
      app.exit(0);
      return null;
    }
    fallbackFrom = server;
    return false;
  }
}

function relaunchSoon() {
  setTimeout(() => {
    app.relaunch();
    app.exit(0);
  }, 300);
}

// ── Window ───────────────────────────────────────────────────────────────────
function isInternal(url) {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}
function openExternal(url) {
  try {
    const { protocol } = new URL(url);
    if (['http:', 'https:', 'mailto:'].includes(protocol)) shell.openExternal(url);
  } catch {
    /* ignore malformed links */
  }
}

/** Saved x/y only if that spot is still on a connected display. */
function onScreen(b) {
  if (!Number.isInteger(b.x) || !Number.isInteger(b.y)) return false;
  return screen.getAllDisplays().some(({ workArea: a }) =>
    b.x >= a.x - 50 && b.y >= a.y - 50 && b.x < a.x + a.width - 100 && b.y < a.y + a.height - 100
  );
}

function createWindow({ show = true } = {}) {
  const saved = readConfig().bounds || {};
  const pos = onScreen(saved) ? { x: saved.x, y: saved.y } : {};
  const win = new BrowserWindow({
    width: saved.width || 1280,
    height: saved.height || 860,
    ...pos,
    minWidth: 380,
    minHeight: 500,
    title: 'Daydeck',
    backgroundColor: '#09090b',
    autoHideMenuBar: !isMac,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      preload: path.join(HERE, 'preload.cjs'),
    },
  });
  if (saved.maximized) win.maximize();
  if (TEST_APP) {
    win.setTitle('Daydeck Test');
    win.on('page-title-updated', (event) => event.preventDefault());
  }

  // Links to other sites (ntfy.sh, event URLs, note links) open in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isInternal(url)) openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isInternal(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });

  if (show) win.once('ready-to-show', () => win.show());
  win.on('close', () => {
    if (SMOKE) return;
    const maximized = win.isMaximized();
    writeConfig({ bounds: { ...(maximized ? saved : win.getBounds()), maximized } });
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  win.loadURL(origin);
  return win;
}

// ── Menu-bar panel ───────────────────────────────────────────────────────────
// Clicking the menu-bar / tray icon drops a small window under it with today's
// quests (the page's #/panel view): focus on one, tick off what's in it. It
// hides when it loses focus. In server mode it's the server's page, so it
// needs a server on this version or newer.
const PANEL_W = 360;
const PANEL_H = 540;
let panel = null;

function createPanel() {
  const win = new BrowserWindow({
    width: PANEL_W,
    height: PANEL_H,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#09090b',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(HERE, 'preload.cjs'),
    },
  });
  if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isInternal(url)) openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    // Links inside the panel open in the main window, other sites in the browser.
    event.preventDefault();
    if (!isInternal(url)) return openExternal(url);
    win.hide();
    openFromNotification(new URL(url).hash || '');
  });
  win.on('blur', () => {
    if (!win.webContents.isDevToolsOpened()) win.hide();
  });
  win.on('closed', () => {
    if (panel === win) panel = null;
  });
  win.loadURL(`${origin}/#/panel`);
  return win;
}

/** Under the menu-bar icon (macOS), above the tray icon (Windows), kept on screen. */
function placePanel(win, trayBounds) {
  const display = screen.getDisplayNearestPoint({ x: Math.round(trayBounds.x), y: Math.round(trayBounds.y) });
  const area = display.workArea;
  let x = Math.round(trayBounds.x + trayBounds.width / 2 - PANEL_W / 2);
  let y = trayBounds.y < area.y + area.height / 2 ? Math.round(trayBounds.y + trayBounds.height + 4) : Math.round(trayBounds.y - PANEL_H - 4);
  x = Math.min(Math.max(x, area.x + 4), area.x + area.width - PANEL_W - 4);
  y = Math.min(Math.max(y, area.y + 4), area.y + area.height - PANEL_H - 4);
  win.setPosition(x, y, false);
}

function togglePanel(trayBounds) {
  if (!origin) return;
  if (panel?.isVisible()) return panel.hide();
  if (!panel) panel = createPanel();
  placePanel(panel, trayBounds);
  const show = () => {
    panel.show();
    panel.focus();
    panel.webContents.send('desktop:panel-shown'); // the page reloads its list
  };
  if (panel.webContents.isLoading()) panel.webContents.once('did-finish-load', show);
  else show();
}

function showWindow() {
  if (!origin) return;
  if (!mainWindow) mainWindow = createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// ── Bridge to the page (preload.cjs → window.daydeckDesktop) ─────────────────
// Only the page Daydeck itself loaded may call these.
function fromOurPage(event) {
  try {
    return !!origin && new URL(event.senderFrame?.url || '').origin === origin;
  } catch {
    return false;
  }
}
const notificationsOn = () => readConfig().notifications !== false; // on by default

function desktopState() {
  return {
    platform: process.platform,
    version: app.getVersion(),
    notifications: { supported: notificationsSupported(), enabled: notificationsOn() },
    backend: {
      mode: remote ? 'server' : 'local',
      server: readConfig().server || null,
      origin,
      fallbackFrom, // configured server that was unreachable at launch
      update: serverUpdateStatus(), // { server, latest, available, appNewer } once checked
    },
  };
}

function registerIpc() {
  const handle = (channel, fn) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (!fromOurPage(event)) throw new Error('not allowed');
      return fn(...args);
    });
  handle('desktop:get-state', () => desktopState());
  handle('desktop:set-notifications', (on) => {
    writeConfig({ notifications: !!on });
    if (on) checkNotifications().catch(() => {});
    return desktopState();
  });
  handle('desktop:test-server', (url) => probeServer(url));
  handle('desktop:server-update', () => checkServerUpdate({ manual: true }).then(() => desktopState()));
  // Settings → This computer → "Check for updates" (same as the menu item; it answers with its own dialogs).
  handle('desktop:check-updates', () => checkForUpdates({ manual: true }).then(() => desktopState()));
  // url → connect to that server; null → use this computer's data. Restarts the app.
  handle('desktop:use-server', async (url) => {
    if (url) {
      const p = await probeServer(url);
      if (!p.ok) return p;
      writeConfig({ server: p.origin });
    } else {
      writeConfig({ server: null });
    }
    relaunchSoon();
    return { ok: true, restarting: true };
  });
  // From the menu-bar panel: open the main window (at a page) / the timer changed.
  handle('desktop:open-main', (hash) => {
    panel?.hide();
    openFromNotification(typeof hash === 'string' ? hash : '');
    return true;
  });
  // The page's language: menus and dialogs follow it, also at the next start.
  handle('desktop:set-language', (id) => {
    if (setLanguage(id)) {
      writeConfig({ language: language() });
      buildMenu();
      refreshTray();
    }
    return language();
  });
  handle('desktop:timer-changed', () => {
    refreshTray();
    return true;
  });
  handle('desktop:notify', (title, body) => !!title && notificationsOn() && showNotification(String(title).slice(0, 100), String(body || '').slice(0, 300), '#/quests/home'));
  handle('desktop:test-notification', () => showAndCheck('Daydeck', tr('Notifications from Daydeck work on this computer.')));
}

function openFromNotification(hash) {
  showWindow();
  if (hash && mainWindow) mainWindow.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`).catch(() => {});
}

// ── Menu ─────────────────────────────────────────────────────────────────────
function buildMenu() {
  const updates = { label: tr('Check for Updates…'), click: () => checkForUpdates({ manual: true }) };
  const dataFolder = { label: tr('Open Data Folder'), click: () => shell.openPath(DATA_DIR) };
  // The Docker command to update the server, any time (server mode only).
  const serverUpdate = { label: tr('Update Server…'), visible: remote, click: () => checkServerUpdate({ manual: true }) };
  // Works even if the connected server runs an older Daydeck without the
  // "This computer" card in Settings.
  const disconnect = {
    label: tr("Use This Computer's Data"),
    visible: remote,
    click: async () => {
      const { response } = await dialog.showMessageBox(mainWindow || undefined, {
        type: 'question',
        message: tr("Use this computer's data instead of the server?"),
        detail: `${tr('Daydeck restarts and shows the data stored on this computer. Nothing is copied or deleted; reconnect any time in Settings → This computer.')}\n\nServer: ${origin}`,
        buttons: [tr('Switch'), tr('Cancel')],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) {
        writeConfig({ server: null });
        relaunchSoon();
      }
    },
  };
  const template = [
    ...(isMac
      ? [
          {
            role: 'appMenu',
            submenu: [
              role('about'),
              updates,
              serverUpdate,
              { type: 'separator' },
              role('services'),
              { type: 'separator' },
              role('hide'),
              role('hideOthers'),
              role('unhide'),
              { type: 'separator' },
              role('quit'),
            ],
          },
        ]
      : [{ label: tr('File'), submenu: [dataFolder, disconnect, { type: 'separator' }, role('quit')] }]),
    editMenu(isMac),
    {
      label: tr('View'),
      submenu: [
        role('reload'),
        { type: 'separator' },
        role('resetZoom'),
        role('zoomIn'),
        role('zoomOut'),
        { type: 'separator' },
        role('togglefullscreen'),
        { type: 'separator' },
        role('toggleDevTools'),
      ],
    },
    windowMenu(isMac),
    {
      role: 'help',
      ...(language() === 'en' ? {} : { label: tr('Help') }),
      submenu: [
        ...(isMac ? [dataFolder, disconnect] : [updates, serverUpdate]),
        { label: tr('Daydeck on GitHub'), click: () => shell.openExternal('https://github.com/L385-glitch/daydeck') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ── Smoke test (CI) ──────────────────────────────────────────────────────────
async function smokeTest() {
  const checks = [];
  const check = async (name, fn) => {
    try {
      await fn();
      checks.push({ name, ok: true });
    } catch (e) {
      checks.push({ name, ok: false, error: String(e?.message || e) });
    }
  };
  const get = async (p) => {
    const res = await fetch(origin + p);
    if (!res.ok) throw new Error(`${p} → HTTP ${res.status}`);
    return res;
  };

  await check('api ping', async () => {
    const body = await (await get('/api/ping')).json();
    if (!body.ok) throw new Error('ping not ok');
  });
  await check('sqlite (tasks)', async () => {
    await (await get('/api/tasks')).json();
  });
  // A fresh desktop install starts like a fresh Docker one: core sections
  // only, first-launch screen pending, Study asks for a setup level, no
  // weather until a city is set (ROADMAP Phase 1).
  await check('new install: core modules, welcome screen pending', async () => {
    const m = await (await get('/api/modules')).json();
    if (m.setup_done) throw new Error('setup_done should be false on a new install');
    const on = Object.fromEntries(m.modules.map((x) => [x.id, x.enabled]));
    for (const id of ['today', 'calendar', 'tasks', 'routines', 'study', 'quests']) if (!on[id]) throw new Error(`${id} should be on`);
    for (const id of ['work', 'notes']) if (on[id]) throw new Error(`${id} should be off`);
  });
  await check('new install: Study asks for a setup level, no plan seeded', async () => {
    const r = await (await get('/api/study/roadmap')).json();
    if (r.level !== null) throw new Error(`level should be null, got ${r.level}`);
    if ((r.groups || []).length) throw new Error('no study plan should be seeded');
  });
  await check('new install: no weather until a city is set', async () => {
    const w = await (await get('/api/weather')).json();
    if (w.configured !== false) throw new Error('weather should be unconfigured');
  });
  await check('due reminders endpoint (native notifications)', async () => {
    const d = await (await get('/api/notifications/due')).json();
    if (!Array.isArray(d.items)) throw new Error('items missing');
  });
  await check('switched-off module answers 404', async () => {
    const res = await fetch(origin + '/api/work');
    if (res.status !== 404) throw new Error(`/api/work → HTTP ${res.status}, expected 404`);
  });
  let html = '';
  await check('index.html', async () => {
    html = await (await get('/')).text();
    if (!html.includes('<div') && !html.includes('<script')) throw new Error('not the client');
  });
  await check('client asset', async () => {
    const asset = html.match(/(?:src|href)="(\/assets\/[^"]+\.js)"/)?.[1];
    if (!asset) throw new Error('no /assets/*.js in index.html');
    await get(asset);
  });
  await check('window renders', async () => {
    const win = createWindow({ show: false });
    await new Promise((resolve, reject) => {
      win.webContents.once('did-finish-load', resolve);
      win.webContents.once('did-fail-load', (_e, code, desc) => reject(new Error(`${code} ${desc}`)));
    });
    const title = await win.webContents.executeJavaScript('document.title');
    if (!title) throw new Error('empty document title');
    const bridge = await win.webContents.executeJavaScript('window.daydeckDesktop ? Object.keys(window.daydeckDesktop).join(",") : ""');
    if (!bridge.includes('getState')) throw new Error('desktop bridge (preload) missing');
    const state = await win.webContents.executeJavaScript('window.daydeckDesktop.getState()');
    if (typeof state?.notifications?.enabled !== 'boolean') throw new Error('desktop bridge state broken');
    if (state?.backend?.mode !== 'local') throw new Error('backend should be local');
    // The built-in server is a valid "Daydeck server" for the connect check.
    const probe = await win.webContents.executeJavaScript(`window.daydeckDesktop.testServer(${JSON.stringify(origin)})`);
    if (!probe?.ok) throw new Error(`testServer(own origin) failed: ${probe?.error}`);
    const bad = await win.webContents.executeJavaScript(`window.daydeckDesktop.testServer('ftp://nope')`);
    if (bad?.ok) throw new Error('testServer accepted ftp://');
  });
  if (TEST_APP) {
    await check('test app: phones can be connected, and the encryption works in Electron', async () => {
      if (!app.getPath('userData').endsWith('Daydeck Test')) throw new Error('shares the data folder with the real app');
      const res = await fetch(`${origin}/api/phone/pairing`, { method: 'POST' });
      if (!(await res.json()).pairing?.url) throw new Error('no pairing code');
      const { selfTest } = await import(pathToFileURL(path.join(app.getAppPath(), 'bundle', 'server', 'src', 'phone', 'channel.js')).href);
      await selfTest();
    });
  }
  await check('data dir', async () => {
    if (!fs.existsSync(path.join(DATA_DIR, 'app.db'))) throw new Error('app.db not created in DATA_DIR');
  });

  const ok = checks.every((c) => c.ok);
  const report = JSON.stringify({ ok, version: app.getVersion(), electron: process.versions.electron, checks }, null, 2);
  console.log(report);
  if (process.env.DAYDECK_SMOKE_OUT) fs.writeFileSync(process.env.DAYDECK_SMOKE_OUT, report);
  app.exit(ok ? 0 : 1);
}

// ── Lifecycle ────────────────────────────────────────────────────────────────
if (!SMOKE && !app.requestSingleInstanceLock()) {
  // Another Daydeck is running (it will focus its window). Two servers on one
  // SQLite file is never what you want.
  app.exit(0);
} else {
  app.on('second-instance', showWindow);
  app.on('activate', showWindow); // macOS: dock icon clicked
  app.on('window-all-closed', () => {
    // macOS convention: the app (and its server, so ntfy reminders keep
    // coming) stays running until Cmd+Q. Elsewhere closing the window quits.
    if (!isMac && !SMOKE) app.quit();
  });

  app.whenReady().then(async () => {
    setLanguage(readConfig().language);
    try {
      // A configured Daydeck server is the backend; else (or if unreachable and
      // the user chose so) the built-in server with this computer's data.
      const server = SMOKE ? null : readConfig().server;
      const connected = server ? await connectConfiguredServer(server) : false;
      if (connected === null) return; // quit from the dialog
      if (!connected) await startServer();
    } catch (e) {
      console.error('[desktop] server failed to start', e);
      if (SMOKE) {
        if (process.env.DAYDECK_SMOKE_OUT) {
          fs.writeFileSync(process.env.DAYDECK_SMOKE_OUT, JSON.stringify({ ok: false, error: String(e?.stack || e) }));
        }
        app.exit(1);
        return;
      }
      dialog.showErrorBox(tr('Daydeck could not start'), `${e?.message || e}\n\n${tr('Data folder: {folder}', { folder: DATA_DIR })}`);
      app.exit(1);
      return;
    }
    registerIpc();
    if (SMOKE) return smokeTest();
    buildMenu();
    showWindow();
    initUpdater({ getWindow: () => mainWindow });
    initServerUpdate({
      getWindow: () => mainWindow,
      getOrigin: () => origin,
      isRemote: () => remote,
      readConfig,
      writeConfig,
      notify: (title, body) => notificationsOn() && showNotification(title, body),
    });
    startNotifier({
      dataDir: DATA_DIR,
      getBackend: () => origin,
      isEnabled: notificationsOn,
      onClick: openFromNotification,
    });
    // Quests timer in the menu bar / tray (only while the section is on).
    startTrayTimer({
      getBackend: () => origin,
      open: openFromNotification,
      notify: (title, body) => notificationsOn() && showNotification(title, body, '#/quests/home'),
      togglePanel,
    });
  });
  app.on('will-quit', stopTrayTimer);
}
