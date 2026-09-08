export const NAV = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar' },
  { id: 'tasks', label: 'Tasks', icon: 'tasks' },
  { id: 'routines', label: 'Routines', icon: 'routines' },
  { id: 'work', label: 'Work', icon: 'work' },
  { id: 'shopping', label: 'Shopping', icon: 'shopping' },
  { id: 'cookbook', label: 'Cookbook', icon: 'book' },
  { id: 'study', label: 'Study', icon: 'study' },
  { id: 'health', label: 'Health', icon: 'heart' },
  { id: 'notes', label: 'Notes', icon: 'notes' },
];

const ORDER_KEY = 'daydeck-nav-order';

/** The user's tab order (array of ids), persisted in localStorage. Falls back to the default NAV order. */
export function loadNavOrder() {
  const ids = NAV.map((n) => n.id);
  try {
    const raw = JSON.parse(localStorage.getItem(ORDER_KEY) || 'null');
    if (Array.isArray(raw) && raw.length === ids.length && ids.every((id) => raw.includes(id))) {
      return raw; // a valid permutation of the known tabs
    }
  } catch {
    /* ignore malformed storage */
  }
  return ids;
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
