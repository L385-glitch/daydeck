// The short getting-started tour (Tour.svelte): how to arrange the Today page
// and the sidebar. Shown once after the first-launch screen, and again from
// Settings → Quick tour. "Pending" survives the reload after setup.
const KEY = 'daydeck-tour';

export const tour = $state({ open: false });

/** Ask for the tour to appear (now if the app is up, else on the next start). */
export function queueTour() {
  try {
    localStorage.setItem(KEY, 'pending');
  } catch {
    /* ignore */
  }
}

/** Is the tour queued but not shown yet (a brand-new install)? */
export function tourPending() {
  try {
    return localStorage.getItem(KEY) === 'pending';
  } catch {
    return false;
  }
}

/** Called by the Shell when Today opens: opens the tour if one was queued. */
export function openQueuedTour() {
  if (tourPending()) tour.open = true;
}

export function startTour() {
  tour.open = true;
}

/** Go to Today, then start the tour — once the page has switched, so the card
 *  doesn't appear in the middle of the old page being swapped out. */
export function startTourOnToday() {
  if (/^#\/today(?:[/?]|$)/.test(window.location.hash)) return startTour();
  window.addEventListener('hashchange', startTour, { once: true });
  window.location.hash = '#/today';
}

export function endTour() {
  tour.open = false;
  try {
    localStorage.setItem(KEY, 'done');
  } catch {
    /* ignore */
  }
}
