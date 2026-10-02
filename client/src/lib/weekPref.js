const KEY = 'daydeck-week-weeks';
const KEY_KW = 'daydeck-week-kw';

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

/** Whether the "This week" widget shows the ISO calendar week number (KW). */
export function loadShowKw() {
  return localStorage.getItem(KEY_KW) === '1';
}

export function saveShowKw(on) {
  try {
    localStorage.setItem(KEY_KW, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}
