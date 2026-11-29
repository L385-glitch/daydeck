// Hooks the process hosting the server can provide. The desktop app (Electron)
// sets them after importing the server; in Docker / plain Node they stay null
// and the defaults below apply.
//   restart()        restart the whole app (Electron: relaunch)
//   notify(item)     show a native notification { title, message } — returns true if shown
export const host = { restart: null, notify: null };

export function setHost(patch) {
  Object.assign(host, patch);
}

/**
 * Restart the server process. Desktop: the app relaunches itself. Docker: exit
 * and let the restart policy (`restart: unless-stopped`) start it again.
 */
export function restartProcess() {
  setTimeout(() => {
    if (host.restart) host.restart();
    else process.exit(0);
  }, 300);
}
