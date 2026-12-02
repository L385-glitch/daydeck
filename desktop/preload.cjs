// Bridge between the Daydeck page and the desktop app (sandboxed preload).
// The page sees window.daydeckDesktop only inside the desktop app; it's how
// Settings shows the "This computer" card. The main process only answers
// requests from the page it loaded (see ipc handlers in main.mjs).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('daydeckDesktop', {
  getState: () => ipcRenderer.invoke('desktop:get-state'),
  setNotifications: (on) => ipcRenderer.invoke('desktop:set-notifications', !!on),
  testNotification: () => ipcRenderer.invoke('desktop:test-notification'),
  testServer: (url) => ipcRenderer.invoke('desktop:test-server', String(url || '')),
  useServer: (url) => ipcRenderer.invoke('desktop:use-server', url ? String(url) : null),
  // Opens the "update your server" dialog (Docker command); resolves to the new state.
  serverUpdate: () => ipcRenderer.invoke('desktop:server-update'),
  // Checks GitHub for a newer app now (dialogs tell the result); resolves to the state.
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-updates'),
});
