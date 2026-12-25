// The desktop app's own texts (menus, menu-bar timer, dialogs) in the language of
// the page. The page tells it (preload.cjs → setLanguage) and it's kept in
// desktop.json, so it's known at the next start, before any page has loaded.
// Texts are English in the code; ./i18n/de.mjs maps them.
import de from './i18n/de.mjs';

const TEXTS = { de };
let lang = 'en';

export const language = () => lang;
/** → true when it changed. */
export function setLanguage(id) {
  const next = id in TEXTS ? id : 'en';
  if (next === lang) return false;
  lang = next;
  return true;
}

/** A text in the chosen language, with {names} filled in. */
export function tr(key, vars) {
  const s = TEXTS[lang]?.[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name] ?? '') : all)) : s;
}

// Electron names the standard menu items itself, always in English.
const ROLES = {
  about: 'About Daydeck', services: 'Services', hide: 'Hide Daydeck', hideOthers: 'Hide Others', unhide: 'Show All', quit: 'Quit Daydeck',
  undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', pasteAndMatchStyle: 'Paste and Match Style', delete: 'Delete', selectAll: 'Select All',
  reload: 'Reload', resetZoom: 'Actual Size', zoomIn: 'Zoom In', zoomOut: 'Zoom Out', togglefullscreen: 'Toggle Full Screen', toggleDevTools: 'Toggle Developer Tools',
  minimize: 'Minimize', zoom: 'Zoom', front: 'Bring All to Front', close: 'Close Window',
};
/** A standard menu item: Electron's own in English, else with our label. */
export const role = (id) => (lang === 'en' ? { role: id } : { role: id, label: tr(ROLES[id]) });
const items = (ids) => ids.map((id) => (id === '-' ? { type: 'separator' } : role(id)));
export const editMenu = (isMac) =>
  lang === 'en' ? { role: 'editMenu' } : { label: tr('Edit'), submenu: items(['undo', 'redo', '-', 'cut', 'copy', 'paste', ...(isMac ? ['pasteAndMatchStyle'] : []), 'delete', '-', 'selectAll']) };
export const windowMenu = (isMac) =>
  lang === 'en' ? { role: 'windowMenu' } : { role: 'window', label: tr('Window'), submenu: items(isMac ? ['minimize', 'zoom', '-', 'front'] : ['minimize', 'close']) };
