// Today: a task is shown in one widget only. The Tasks, Quests and Next up
// widgets each list tasks; the first of them in the Today layout keeps a task
// and the later ones skip it (Next up fills up with the next ones instead, the
// Quests widget shows a quest's next task that isn't shown yet).
//
// Today.svelte sets the layout order; each widget claims the task ids it
// shows and filters out what widgets before it have claimed. Widgets only
// read claims of widgets *before* them, so there are no cycles. Outside Today
// (no order set) nothing is filtered.
export const todayClaims = $state({ order: [], titles: {}, by: {} });

/** The Today layout, top to bottom: [{ id, title }]. */
export function setTodayOrder(items) {
  const ids = items.map((x) => x.id);
  if (ids.join() !== todayClaims.order.join()) todayClaims.order = ids;
  for (const x of items) if (todayClaims.titles[x.id] !== x.title) todayClaims.titles[x.id] = x.title;
}

/** This widget shows these task ids. Writes only when they changed. */
export function claimTasks(widgetId, ids) {
  const next = [...ids].map(Number).sort((a, b) => a - b);
  const cur = todayClaims.by[widgetId] || [];
  if (next.join() !== cur.join()) todayClaims.by[widgetId] = next;
}

export function releaseTasks(widgetId) {
  if (todayClaims.by[widgetId]) delete todayClaims.by[widgetId];
}

/** Task id → the widget before `widgetId` that shows it. Empty outside Today. */
export function claimedBefore(widgetId) {
  const out = new Map();
  const i = todayClaims.order.indexOf(widgetId);
  if (i <= 0) return out;
  for (const id of todayClaims.order.slice(0, i)) for (const t of todayClaims.by[id] || []) if (!out.has(t)) out.set(t, id);
  return out;
}

/** "Tasks", "Next up"… — a widget's title, for "shown in Tasks". */
export const widgetTitle = (id) => todayClaims.titles[id] || id;
