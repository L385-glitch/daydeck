// Small self-updater (ROADMAP.md, Phase 2).
//
// Electron's built-in autoUpdater needs a properly signed Mac app, which we
// don't have, so this does the job by hand:
//   1. Ask GitHub for the latest release (30 s after start, then every 6 h,
//      or from the menu).
//   2. If it is newer, download this platform's asset in the background
//      (size + SHA-256 checked against the release).
//   3. "Restart to update?" → Restart now, or Later = install when you quit.
//
// macOS: the asset is Daydeck-mac-<arch>.zip (the ad-hoc signed .app). A tiny
//   shell script waits for Daydeck to exit, swaps the .app bundle in place and
//   reopens it. Files written by the app itself don't get the quarantine flag,
//   so there is no Gatekeeper prompt after the first install.
// Windows: the asset is Daydeck-Setup.exe (per-user NSIS installer), run
//   silently (/S). Files written by the app don't get Mark-of-the-Web, so no
//   SmartScreen prompt either.
//
// Data is never touched: it lives in the app-data folder, not in the app.
// Set DAYDECK_NO_UPDATE=1 to switch the updater off.
import { app, dialog, net, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { serverNoteFor } from './serverUpdate.mjs';
import { tr } from './i18n.mjs';

const REPO = 'L385-glitch/daydeck';
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const run = promisify(execFile);

let getWindow = () => null;
let busy = false;
/** { version, file } once an update is downloaded and ready to install. */
let ready = null;
let installing = false;
let promptedFor = null; // the version "Restart to update?" was asked for

const supported = () =>
  app.isPackaged && ['darwin', 'win32'].includes(process.platform) && process.env.DAYDECK_NO_UPDATE !== '1';

export function initUpdater(opts = {}) {
  if (opts.getWindow) getWindow = opts.getWindow;
  if (!supported()) return;
  setTimeout(() => checkForUpdates().catch(() => {}), FIRST_CHECK_MS);
  setInterval(() => checkForUpdates().catch(() => {}), CHECK_EVERY_MS).unref?.();

  // "Later" → install on quit (without reopening).
  app.on('will-quit', (event) => {
    if (!ready || installing) return;
    event.preventDefault();
    install({ relaunch: false })
      .catch((e) => console.error('[updater] install on quit failed', e))
      .finally(() => app.exit(0));
  });
}

// ── helpers ──────────────────────────────────────────────────────────────────
function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? m.slice(1).map(Number) : null;
}
export function isNewer(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function assetName() {
  if (process.platform === 'darwin') return `Daydeck-mac-${process.arch}.zip`;
  if (process.platform === 'win32') return 'Daydeck-Setup.exe';
  return null;
}

function message(opts) {
  const win = getWindow();
  return win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts);
}

/** macOS: the running .app bundle, or a reason it can't be replaced. */
function macBundle() {
  const bundle = path.resolve(process.execPath, '..', '..', '..');
  if (!bundle.endsWith('.app')) return { error: tr('Daydeck is not running from an app bundle.') };
  if (bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) {
    return { error: tr('Move Daydeck to the Applications folder first (drag it from the disk image), then open it from there.') };
  }
  try {
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK);
  } catch {
    return { error: tr("Daydeck can't write to {folder}.", { folder: path.dirname(bundle) }) };
  }
  return { bundle };
}

export async function fetchLatestRelease() {
  const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Daydeck/${app.getVersion()}` },
  });
  if (!res.ok) throw new Error(tr('GitHub answered HTTP {status}', { status: res.status }));
  return res.json();
}

async function download(asset, version) {
  const dir = path.join(os.tmpdir(), 'daydeck-update', version);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, asset.name);

  const res = await net.fetch(asset.browser_download_url, { headers: { 'User-Agent': `Daydeck/${app.getVersion()}` } });
  if (!res.ok || !res.body) throw new Error(tr('Download failed (HTTP {status})', { status: res.status }));
  const hash = crypto.createHash('sha256');
  const body = Readable.fromWeb(res.body);
  body.on('data', (chunk) => hash.update(chunk));
  await pipeline(body, fs.createWriteStream(file));

  const size = fs.statSync(file).size;
  if (asset.size && size !== asset.size) throw new Error(tr('Download incomplete ({size} of {total} bytes)', { size, total: asset.size }));
  const digest = String(asset.digest || '');
  if (digest.startsWith('sha256:') && digest.slice(7).toLowerCase() !== hash.digest('hex')) {
    throw new Error(tr('Downloaded file does not match the release checksum'));
  }

  if (process.platform === 'darwin') {
    const out = path.join(dir, 'app');
    await run('/usr/bin/ditto', ['-x', '-k', file, out]);
    const appDir = fs.readdirSync(out).find((n) => n.endsWith('.app'));
    if (!appDir) throw new Error('Update zip contains no .app');
    const newApp = path.join(out, appDir);
    await run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', newApp]).catch(() => {});
    await run('/usr/bin/codesign', ['--verify', '--deep', newApp]);
    return newApp;
  }
  return file;
}

// ── check / prompt / install ─────────────────────────────────────────────────
export async function checkForUpdates({ manual = false } = {}) {
  if (!supported()) {
    if (manual) await message({ type: 'info', message: tr('Updates are only available in the installed app.') });
    return;
  }
  if (busy) {
    if (manual) await message({ type: 'info', message: tr('Already checking for updates…') });
    return;
  }
  busy = true;
  try {
    if (process.platform === 'darwin') {
      const { error } = macBundle();
      if (error) {
        if (manual) await message({ type: 'warning', message: tr("Daydeck can't update itself here"), detail: error });
        return;
      }
    }
    const release = await fetchLatestRelease();
    const version = String(release.tag_name || '').replace(/^v/, '');
    // One is waiting already. Nothing newer: ask again only from the menu.
    // A newer one replaces it, so quitting doesn't install the older version.
    if (ready && !isNewer(version, ready.version)) return await prompt(ready.version, { force: manual });
    if (!isNewer(version, app.getVersion())) {
      if (manual) await message({ type: 'info', message: tr("You're up to date"), detail: tr('Daydeck {version} is the newest version.', { version: app.getVersion() }) });
      return;
    }
    const asset = (release.assets || []).find((a) => a.name === assetName());
    if (!asset) {
      if (manual) {
        const { response } = await message({
          type: 'info',
          message: tr('Daydeck {version} is out', { version }),
          detail: tr('There is no automatic download for this computer. Open the release page?'),
          buttons: [tr('Open'), tr('Cancel')],
        });
        if (response === 0) shell.openExternal(RELEASES_PAGE);
      }
      return;
    }
    const file = await download(asset, version);
    ready = { version, file };
    await prompt(version, { force: manual });
  } catch (e) {
    console.error('[updater]', e);
    if (manual && ready) return await prompt(ready.version); // offline, but one is here
    if (manual) {
      await message({
        type: 'warning',
        message: tr("Couldn't check for updates"),
        detail: `${e?.message || e}\n\n${tr('You can always download the newest version from {page}', { page: RELEASES_PAGE })}`,
      });
    }
  } finally {
    busy = false;
  }
}

async function prompt(version, { force = true } = {}) {
  if (!force && promptedFor === version) return; // asked once already; installs on quit
  promptedFor = version;
  // In server mode the app and its server should match: say so if the server
  // is behind (it's updated with a Docker command, see serverUpdate.mjs).
  const serverNote = await serverNoteFor(version).catch(() => null);
  const { response } = await message({
    type: 'info',
    message: tr('Daydeck {version} is ready', { version }),
    detail: `${serverNote ? `${serverNote}\n\n` : ''}${tr('Restart to update? Your data stays where it is. If you choose Later, the update is installed when you quit Daydeck.')}`,
    buttons: [tr('Restart now'), tr('Later')],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) {
    try {
      await install({ relaunch: true });
      app.exit(0);
    } catch (e) {
      installing = false;
      await message({ type: 'error', message: tr('Update failed'), detail: String(e?.message || e) });
    }
  }
}

async function install({ relaunch }) {
  if (!ready || installing) return;
  installing = true;

  if (process.platform === 'darwin') {
    const { bundle, error } = macBundle();
    if (error) throw new Error(error);
    const script = path.join(path.dirname(ready.file), '..', 'swap.sh');
    fs.writeFileSync(
      script,
      [
        '#!/bin/sh',
        '# Waits for Daydeck to quit, swaps the app bundle, optionally reopens it.',
        'pid="$1"; cur="$2"; new="$3"; relaunch="$4"',
        'i=0; while kill -0 "$pid" 2>/dev/null && [ $i -lt 300 ]; do sleep 0.2; i=$((i+1)); done',
        'old="$cur.old-$$"',
        'if mv "$cur" "$old"; then',
        '  if mv "$new" "$cur"; then rm -rf "$old"; else mv "$old" "$cur"; fi',
        'fi',
        '[ "$relaunch" = 1 ] && open "$cur"',
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 }
    );
    spawn('/bin/sh', [script, String(process.pid), bundle, ready.file, relaunch ? '1' : '0'], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    return;
  }

  if (process.platform === 'win32') {
    // electron-builder NSIS: /S = silent, --updated = update run,
    // --force-run = start Daydeck again when done.
    const args = ['/S', '--updated', ...(relaunch ? ['--force-run'] : [])];
    spawn(ready.file, args, { detached: true, stdio: 'ignore' }).unref();
  }
}
