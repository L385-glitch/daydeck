import { enabledModules } from '../modules/index.js';

// Order of the Today widgets (picker list + default layout). Kept explicit so
// it doesn't depend on the tab order; ids from modules not listed here go last.
const WIDGET_ORDER = ['schedule', 'routines', 'tasks', 'study', 'notes', 'notewidget', 'health'];

const rank = (id) => {
  const i = WIDGET_ORDER.indexOf(id);
  return i < 0 ? WIDGET_ORDER.length : i;
};

/**
 * All widgets available on the Today page, collected from the enabled modules
 * (modules/<id>/index.js `widgets`).
 * `default` is the size used when a widget is (re)added: w = grid columns (of 12), h = grid rows.
 * `autoOnly` widgets are added automatically (e.g. when a note is flagged), not by default.
 */
export const WIDGETS = Object.fromEntries(
  enabledModules()
    .flatMap((m) => Object.entries(m.widgets || {}))
    .sort(([a], [b]) => rank(a) - rank(b))
);

export const DEFAULT_LAYOUT = Object.keys(WIDGETS)
  .filter((id) => !WIDGETS[id].autoOnly)
  .map((id) => ({ id, ...WIDGETS[id].default }));

export const MIN_W = 3;
export const MAX_W = 12;
export const MIN_H = 2;
export const MAX_H = 8;
