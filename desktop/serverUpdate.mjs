// Server updates, from the desktop app (only in server mode).
//
// A Daydeck server runs in Docker; a container can't update itself, so the
// app tells you when there's a newer release than your server runs and gives
// you the Docker command to update it:
//   - 45 s after start, then every 6 h: compare the server's version
//     (GET <server>/api/version) with GitHub's latest release.
//   - Newer release → a dialog, once per version: Copy command · Remind me
//     tomorrow · Skip this version. "Skip" is ignored while this app is newer
//     than the server (they should match).
//   - The command stays reachable: Daydeck menu → Update Server… (and Settings
//     → This computer, once the server's own page is new enough to show it).
//   - After copying, the app watches the server for up to 20 min and confirms
//     "Server updated to X" when it comes back with the new version.
// Lives in desktop.json: serverUpdate = { skipped, remindAfter }.
import { app, clipboard, dialog, net } from 'electron';
import { isNewer, fetchLatestRelease } from './updater.mjs';
import { tr } from './i18n.mjs';

const FIRST_CHECK_MS = 45_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const REMIND_LATER_MS = 24 * 60 * 60 * 1000;
const WATCH_EVERY_MS = 20_000;
const WATCH_FOR_MS = 20 * 60 * 1000;
const IMAGE = 'ghcr.io/l385-glitch/daydeck:latest';

export const COMPOSE_COMMAND = 'docker compose pull && docker compose up -d';
export const RUN_COMMAND = `docker pull ${IMAGE}`;

let o = {
  getWindow: () => null,
  getOrigin: () => null,
  isRemote: () => false,
  readConfig: () => ({}),
  writeConfig: () => {},
  notify: () => false,
};
let busy = false;
let shownThisSession = null; // version shown automatically since start
let watching = null; // interval while waiting for the server to come back updated
/** Last known { server, latest, available, appNewer } (for Settings). */
let status = null;

export const serverUpdateStatus = () => status;

export function initServerUpdate(opts) {
  o = { ...o, ...opts };
  if (!o.isRemote()) return;
  setTimeout(() => checkServerUpdate().catch(() => {}), FIRST_CHECK_MS);
  setInterval(() => checkServerUpdate().catch(() => {}), CHECK_EVERY_MS).unref?.();
}

async function serverVersion() {
  const origin = o.getOrigin();
  const res = await net.fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(tr('The server answered HTTP {status}', { status: res.status }));
  return (await res.json()).version || null;
}

/** For the app's own updater: a line to add when the server is older than `version`. */
export async function serverNoteFor(version) {
  if (!o.isRemote()) return null;
  if (!status?.server) {
    try {
      status = { ...(status || {}), server: await serverVersion() };
    } catch {
      return null;
    }
  }
  if (!status.server || !isNewer(version, status.server)) return null;
  return tr('Your server still runs Daydeck {version}. Update the server first (menu: Update Server…), then restart this app — so the two match.', { version: status.server });
}

function message(opts) {
  const win = o.getWindow();
  return win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts);
}

function notes(release) {
  const body = String(release.body || '').trim();
  if (!body) return '';
  const lines = body.split('\n').filter((l) => l.trim()).slice(0, 6);
  return `\n\n${tr("What's new:")}\n${lines.join('\n')}${body.split('\n').filter((l) => l.trim()).length > 6 ? '\n…' : ''}`;
}

/** Check and, if there's an update (or manual), show the dialog. */
export async function checkServerUpdate({ manual = false } = {}) {
  if (!o.isRemote()) {
    if (manual) await message({ type: 'info', message: tr('This app uses the data on this computer'), detail: tr('Server updates only apply when Daydeck shows a server (Settings → This computer).') });
    return;
  }
  if (busy) return;
  busy = true;
  try {
    const [release, server] = await Promise.all([fetchLatestRelease(), serverVersion()]);
    const latest = String(release.tag_name || '').replace(/^v/, '');
    const appNewer = !!server && isNewer(app.getVersion(), server);
    const available = !!server && isNewer(latest, server);
    status = { server, latest, available, appNewer };

    if (!available) {
      if (manual) await message({ type: 'info', message: tr('Your server is up to date'), detail: tr('It runs Daydeck {version}, the newest version.', { version: server || '?' }) });
      return;
    }
    if (!manual) {
      const cfg = o.readConfig().serverUpdate || {};
      if (shownThisSession === latest) return;
      if (cfg.remindAfter && Date.now() < cfg.remindAfter) return;
      if (cfg.skipped === latest && !appNewer) return;
    }
    shownThisSession = latest;
    await showDialog({ server, latest, appNewer, release, manual });
  } catch (e) {
    if (manual) await message({ type: 'warning', message: tr("Couldn't check the server version"), detail: String(e?.message || e) });
  } finally {
    busy = false;
  }
}

async function showDialog({ server, latest, appNewer, release, manual }) {
  const COPY = tr('Copy command');
  const TOMORROW = tr('Remind me tomorrow');
  const SKIP = tr('Skip this version');
  const buttons = [COPY, TOMORROW, ...(appNewer ? [] : [SKIP]), ...(manual ? [tr('Close')] : [])];
  const { response } = await message({
    type: 'info',
    message: tr('Your Daydeck server can be updated: {server} → {latest}', { server, latest }),
    detail:
      (appNewer ? `${tr('This app is already {version} — update the server so the two match.', { version: app.getVersion() })}\n\n` : '') +
      `${tr('On the machine that runs the server, in the folder with its docker-compose.yml:')}\n\n` +
      `    ${COMPOSE_COMMAND}\n\n` +
      `${tr('Started with "docker run" instead? Run "{command}", then remove the old container and start it again with the same options.', { command: RUN_COMMAND })}\n\n` +
      tr('Your data stays in its data folder. To be safe, download a backup first (Settings → Data).') +
      notes(release),
    buttons,
    defaultId: 0,
    cancelId: manual ? buttons.length - 1 : 1,
  });
  const choice = buttons[response];
  const cfg = o.readConfig().serverUpdate || {};
  if (choice === COPY) {
    clipboard.writeText(COMPOSE_COMMAND);
    watchForUpdate(latest);
  } else if (choice === TOMORROW) {
    o.writeConfig({ serverUpdate: { ...cfg, remindAfter: Date.now() + REMIND_LATER_MS } });
  } else if (choice === SKIP) {
    o.writeConfig({ serverUpdate: { ...cfg, skipped: latest } });
  }
}

/** After "Copy command": wait for the server to come back with `latest`, then confirm. */
function watchForUpdate(latest) {
  clearInterval(watching);
  const until = Date.now() + WATCH_FOR_MS;
  watching = setInterval(async () => {
    if (Date.now() > until) return clearInterval(watching);
    let v;
    try {
      v = await serverVersion();
    } catch {
      return; // restarting
    }
    if (v && !isNewer(latest, v)) {
      clearInterval(watching);
      watching = null;
      status = { ...status, server: v, available: false, appNewer: isNewer(app.getVersion(), v) };
      o.notify('Daydeck', tr('Server updated to {version}', { version: v }));
      const { response } = await message({
        type: 'info',
        message: `${tr('Server updated to {version}', { version: v })} ✓`,
        detail: tr('Reload the window to use the new version.'),
        buttons: [tr('Reload'), tr('Later')],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) o.getWindow()?.webContents.reload();
    }
  }, WATCH_EVERY_MS);
  watching.unref?.();
}
