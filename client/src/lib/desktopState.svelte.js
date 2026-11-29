// The desktop app's state (desktop/main.mjs → desktopState()), as reactive
// state shared by Settings, the "This computer" card and the first-launch
// screen. In a browser there is no desktop bridge and nothing is loaded.
//
// backend.mode: 'local'  = Standalone — the app's own built-in server and data
//               'server' = Server display — the window shows a Daydeck server
//                          (e.g. the Docker install on a NAS)
import { desktop } from './desktop.js';

export const desktopInfo = $state({
  state: null,
  loaded: !desktop, // in a browser there is nothing to wait for
  error: '',
});

export async function loadDesktop() {
  if (!desktop) return;
  try {
    desktopInfo.state = await desktop.getState();
    desktopInfo.error = '';
  } catch (e) {
    desktopInfo.error = e.message;
  } finally {
    desktopInfo.loaded = true;
  }
}

/** Is this the desktop app showing a Daydeck server (not its own data)? */
export function isServerDisplay() {
  return desktopInfo.state?.backend?.mode === 'server';
}

if (desktop) loadDesktop();
