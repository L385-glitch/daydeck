import { MODULES } from '../modules/index.js';

/**
 * One tab per module, in the default order. Disabled modules are filtered out
 * where the tabs are shown (Shell.svelte), so the saved order always covers
 * every module and a switched-off tab comes back in its old place.
 */
export const NAV = MODULES.map((m) => ({ id: m.id, ...m.nav }));

const ORDER_KEY = 'daydeck-nav-order';

/**
 * The user's tab order (array of ids), persisted in localStorage. Falls back to
 * the default NAV order. Tolerates a saved order with unknown ids (dropped) or
 * missing ones (inserted after their default predecessor), so adding a module
 * doesn't reset the order.
 */
export function loadNavOrder() {
  const ids = NAV.map((n) => n.id);
  let saved = null;
  try {
    const raw = JSON.parse(localStorage.getItem(ORDER_KEY) || 'null');
    if (Array.isArray(raw)) saved = raw.filter((id, i) => ids.includes(id) && raw.indexOf(id) === i);
  } catch {
    /* ignore malformed storage */
  }
  if (!saved || !saved.length) return ids;
  for (const [i, id] of ids.entries()) {
    if (saved.includes(id)) continue;
    const prev = ids.slice(0, i).reverse().find((p) => saved.includes(p));
    saved.splice(prev ? saved.indexOf(prev) + 1 : 0, 0, id);
  }
  return saved;
}

/**
 * Apply a new order of the *visible* tabs to the full order: the visible ids
 * take the positions visible ids had before, hidden ids stay where they are.
 */
export function applyVisibleOrder(fullOrder, visibleOrder) {
  const visible = new Set(visibleOrder);
  const next = [...visibleOrder];
  return fullOrder.map((id) => (visible.has(id) ? next.shift() : id));
}

export function saveNavOrder(ids) {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

/** NAV items arranged according to the given order (unknown ids are dropped). */
export function navItemsForOrder(ids) {
  const byId = new Map(NAV.map((n) => [n.id, n]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}
