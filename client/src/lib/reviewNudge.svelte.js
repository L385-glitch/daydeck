// The Sunday review nudge, in the app (server: quests/review.js). Sunday
// 16:00 brings a native notification (desktop app, phone); if the Review tab
// wasn't opened that Sunday, the app asks the next time it's opened — "Take
// me there" / "Ignore" — until Review is opened or the nudge is ignored.
import { api } from './api.js';

export const reviewNudge = $state({ pending: false, sunday: null });

export async function checkReviewNudge() {
  try {
    const r = await api.get('/api/quests/review/nudge');
    reviewNudge.pending = !!r?.pending;
    reviewNudge.sunday = r?.sunday || null;
  } catch {
    /* offline or Quests switched off: no nudge */
  }
}

/** The Review tab was opened: the nudge is done for this week. */
export function reviewOpened() {
  reviewNudge.pending = false;
  api.post('/api/quests/review/opened', {}).catch(() => {});
}

export function ignoreReviewNudge() {
  reviewNudge.pending = false;
  api.post('/api/quests/review/nudge/ignore', {}).catch(() => {});
}
