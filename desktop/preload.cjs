// Bridge between the Daydeck page and the desktop app (sandboxed preload).
// The page sees window.daydeckDesktop only inside the desktop app; it's how
// Settings shows the "This computer" card. The main process only answers
// requests from the page it loaded (see ipc handlers in main.mjs).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('daydeckDesktop', {
  getState: () => ipcRenderer.invoke('desktop:get-state'),
  setNotifications: (on) => ipcRenderer.invoke('desktop:set-notifications', !!on),
  testNotification: () => ipcRenderer.invoke('desktop:test-notification'),
  // The end of a Pomodoro round or break, as a native notification.
  notify: (title, body) => ipcRenderer.invoke('desktop:notify', String(title || ''), String(body || '')),
  testServer: (url) => ipcRenderer.invoke('desktop:test-server', String(url || '')),
  useServer: (url) => ipcRenderer.invoke('desktop:use-server', url ? String(url) : null),
  // Opens the "update your server" dialog (Docker command); resolves to the new state.
  serverUpdate: () => ipcRenderer.invoke('desktop:server-update'),
  // Checks GitHub for a newer app now (dialogs tell the result); resolves to the state.
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-updates'),
  // Menu-bar panel (#/panel): open the main window at a page; tell the menu
  // bar the timer changed; be told when the panel is shown again.
  openMain: (hash) => ipcRenderer.invoke('desktop:open-main', hash ? String(hash) : ''),
  // The page's language ('en', 'de'): the app's menus and dialogs follow it.
  setLanguage: (lang) => ipcRenderer.invoke('desktop:set-language', String(lang || '')),
  timerChanged: () => ipcRenderer.invoke('desktop:timer-changed'),
  onPanelShown: (fn) => {
    const h = () => fn();
    ipcRenderer.on('desktop:panel-shown', h);
    return () => ipcRenderer.removeListener('desktop:panel-shown', h);
  },
});
