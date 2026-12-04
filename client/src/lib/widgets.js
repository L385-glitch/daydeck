import { MODULES } from '../modules/index.js';
import { isEnabled } from '../modules/state.svelte.js';

// Order of the Today widgets (picker list + default layout). Kept explicit so
// it doesn't depend on the tab order; ids from modules not listed here go last.
const WIDGET_ORDER = ['schedule', 'routines', 'tasks', 'study', 'studyadd', 'work', 'quests', 'notes', 'notewidget'];

const rank = (id) => {
  const i = WIDGET_ORDER.indexOf(id);
  return i < 0 ? WIDGET_ORDER.length : i;
};

/**
 * All Today widgets, collected from every module (modules/<id>/index.js
 * `widgets`); `module` is the owning module's id. Widgets of disabled modules
 * stay in the saved layout but aren't shown (see widgetEnabled).
 * `default` is the size used when a widget is (re)added: w = grid columns (of 12), h = grid rows.
 * `autoOnly` widgets are added automatically (e.g. when a note is flagged), not by default.
 */
export const WIDGETS = Object.fromEntries(
  MODULES.flatMap((m) => Object.entries(m.widgets || {}).map(([id, def]) => [id, { ...def, module: m.id }]))
    .sort(([a], [b]) => rank(a) - rank(b))
);

/** Is the widget's module switched on? (reactive inside $derived/markup) */
export function widgetEnabled(id) {
  const w = WIDGETS[id];
  return !!w && isEnabled(w.module);
}

export const DEFAULT_LAYOUT = Object.keys(WIDGETS)
  .filter((id) => !WIDGETS[id].autoOnly)
  .map((id) => ({ id, ...WIDGETS[id].default }));

export const MIN_W = 3;
export const MAX_W = 12;
export const MIN_H = 2;
export const MAX_H = 8;
