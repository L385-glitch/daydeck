const KEY = 'daydeck-week-weeks';

/** Number of weeks the "This week" widget shows: 1 or 2 (default 1). */
export function loadWeekCount() {
  const v = Number(localStorage.getItem(KEY));
  return v === 2 ? 2 : 1;
}

export function saveWeekCount(n) {
  try {
    localStorage.setItem(KEY, String(n === 2 ? 2 : 1));
  } catch {
    /* ignore */
  }
}

