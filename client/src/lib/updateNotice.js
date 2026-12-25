// "Daydeck updated to 1.16.1 ✓" — a notice the first time Daydeck opens on a
// newer version, with a link to what's new. Remembers the last version seen
// per browser/app (localStorage), so it shows once; the very first visit
// only remembers. Covers both:
//   - the server/backend (GET /api/version): web, the phone, a desktop app
//     showing a server, and the desktop app's own built-in backend;
//   - the desktop app itself (desktop.getState().version), which updates on
//     its own even when it shows a server.
import { tr } from '../i18n/index.js';
import { api } from './api.js';
import { desktop } from './desktop.js';
import { toast } from './toast.svelte.js';

const SERVER_KEY = 'daydeck-seen-version';
const APP_KEY = 'daydeck-seen-desktop-version';
const RELEASES = 'https://github.com/L385-glitch/daydeck/releases/tag/v';

const SEMVER = /^\d+\.\d+\.\d+$/;
function newer(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** Remembers `version` under `key`; true if it's newer than the one seen before. */
function isNewSince(key, version) {
  if (!SEMVER.test(version || '')) return false; // main builds and dev have no version
  let prev = null;
  try {
    prev = localStorage.getItem(key);
    localStorage.setItem(key, version);
  } catch {
    return false;
  }
  return !!prev && SEMVER.test(prev) && newer(version, prev);
}

function announce(text, version) {
  toast({
    text,
    timeout: 12000,
    action: { label: tr('What’s new'), run: () => window.open(`${RELEASES}${version}`, '_blank', 'noopener') },
  });
}

export async function announceUpdates() {
  let server = null;
  try {
    server = (await api.get('/api/version'))?.version || null;
  } catch {
    /* offline */
  }
  const serverNew = isNewSince(SERVER_KEY, server);

  let appVersion = null;
  if (desktop) {
    try {
      appVersion = (await desktop.getState())?.version || null;
    } catch {
      /* ignore */
    }
  }
  const appNew = isNewSince(APP_KEY, appVersion);

  // The desktop app with its own backend: both are the same version — say it once.
  if (appNew && serverNew && appVersion === server) return announce(tr('Daydeck updated to {appVersion} ✓', { appVersion }), appVersion);
  if (appNew) announce(tr('Daydeck app updated to {appVersion} ✓', { appVersion }), appVersion);
  if (serverNew) announce(desktop ? tr('Your Daydeck server was updated to {server} ✓', { server }) : tr('Daydeck updated to {server} ✓', { server }), server);
}
