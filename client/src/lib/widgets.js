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

// The default Today page (new installs, "Reset layout"), one per device type.
// Desktop is a 12-column grid filled left to right without gaps being
// back-filled, so each row's widths add up to 12 and its heights match:
//   Schedule 8 | Tasks 4                       (6 rows)
//   Quests 4   | Study 4      | Routines 4     (4 rows)
//   Add to Study 4 | Work 4   | Notes 4        (4 rows; Work/Notes only when on)
// Phone is one column: the order is what counts, the height is a maximum
// (list widgets shrink to their content). Today's tasks first.
// Widgets of switched-off sections stay in the layout but aren't shown, and a
// widget that isn't listed here (a newer one) goes last with its own default.
const CURATED = {
  desktop: [
    { id: 'schedule', w: 8, h: 6 },
    { id: 'tasks', w: 4, h: 6 },
    { id: 'quests', w: 4, h: 4 },
    { id: 'study', w: 4, h: 4 },
    { id: 'routines', w: 4, h: 4 },
    { id: 'studyadd', w: 4, h: 4 },
    { id: 'work', w: 4, h: 4 },
    { id: 'notes', w: 4, h: 4 },
  ],
  phone: [
    { id: 'tasks', w: 12, h: 6 },
    { id: 'schedule', w: 12, h: 6 },
    { id: 'quests', w: 12, h: 5 },
    { id: 'routines', w: 12, h: 5 },
    { id: 'study', w: 12, h: 4 },
    { id: 'studyadd', w: 12, h: 4 },
    { id: 'work', w: 12, h: 3 },
    { id: 'notes', w: 12, h: 4 },
  ],
};

/** A fresh copy of the default layout for 'desktop' or 'phone'. */
export function defaultLayoutFor(device = 'desktop') {
  const curated = (CURATED[device] || CURATED.desktop).filter((l) => WIDGETS[l.id]);
  const listed = new Set(curated.map((l) => l.id));
  const rest = Object.keys(WIDGETS)
    .filter((id) => !listed.has(id) && !WIDGETS[id].autoOnly)
    .map((id) => ({ id, ...WIDGETS[id].default }));
  return [...curated, ...rest].map((l) => ({ ...l }));
}

/** @deprecated the desktop default; use defaultLayoutFor(device). */
export const DEFAULT_LAYOUT = defaultLayoutFor('desktop');

export const MIN_W = 3;
export const MAX_W = 12;
export const MIN_H = 2;
export const MAX_H = 8;
