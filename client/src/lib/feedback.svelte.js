// Feedback to the developer (server/src/feedback.js): the shared state for
// the dialog (components/FeedbackDialog.svelte), the cards on Today
// (components/FeedbackInbox.svelte) and Settings → Feedback.
//
//   openFeedback()                          → the dialog, "Bug" picked
//   openFeedback({ kind: 'idea' })
//   openFeedback({ replyTo: inboxItem })    → answer a reply / a question
//
// Feedback is hidden everywhere while the server has no relay address
// (feedback.enabled stays false).
import { loc, tr } from '../i18n/index.js';
import { api } from './api.js';
import { desktop } from './desktop.js';

export const feedback = $state({
  loaded: false,
  enabled: false,
  owner: '',
  name: '',
  diag: {},
  inbox: [],
  history: [],
  checked_at: null,
  intro: 'opened', // until loaded: no dot, no notice
});

export const feedbackUi = $state({ open: false, kind: 'bug', replyTo: null });

function apply(s) {
  if (!s || s.queued) return;
  feedback.loaded = true;
  if (s.enabled === false) {
    feedback.enabled = false;
    return;
  }
  feedback.enabled = true;
  feedback.owner = s.owner || '';
  feedback.name = s.name || '';
  feedback.diag = s.diag || {};
  feedback.inbox = s.inbox || [];
  feedback.history = s.history || [];
  feedback.checked_at = s.checked_at || null;
  if (s.intro) feedback.intro = s.intro;
}

/** check: ask the server to fetch new replies/questions first (it does that at most every 2 minutes). */
export async function loadFeedback({ check = false } = {}) {
  try {
    apply(await api.get(check ? '/api/feedback?check=1' : '/api/feedback'));
  } catch {
    /* offline or an older server: leave it hidden */
  }
}

/** { kind, text, name?, include_diag?, reply_to? } → { delivered } (false = goes out when the relay is reachable). */
export async function sendFeedback(body) {
  const res = await api.post('/api/feedback', { ...body, client_diag: body.include_diag ? clientDiag() : undefined });
  if (res?.queued) return { delivered: false };
  apply(res);
  return { delivered: !!res?.delivered };
}

export async function dismissFeedback(item) {
  feedback.inbox = feedback.inbox.filter((i) => i.id !== item.id);
  apply(await api.post(`/api/feedback/${item.id}/dismiss`));
}

// ---- introducing the feature: one notice, and a blue dot until first opened ----
const INTRO = ['new', 'shown', 'opened'];

/** The blue "new" dot on the Feedback button(s). */
export const feedbackDot = () => feedback.enabled && feedback.intro !== 'opened';

export function markIntro(step) {
  if (INTRO.indexOf(step) <= INTRO.indexOf(feedback.intro)) return;
  feedback.intro = step;
  api.post('/api/feedback/intro', { step }).catch(() => {});
}

export function openFeedback({ kind = 'bug', replyTo = null } = {}) {
  markIntro('opened');
  feedbackUi.kind = replyTo ? (replyTo.kind === 'question' ? 'answer' : 'reply') : kind;
  feedbackUi.replyTo = replyTo;
  feedbackUi.open = true;
}

/** "Luca", or "the developer" when the relay doesn't say. */
export const ownerName = () => feedback.owner || tr('the developer');
export const OwnerName = () => feedback.owner || tr('The developer');

// The last save that failed without the page handling it (components/ToastHost.svelte
// notes it): often exactly what a bug report is about.
let lastError = '';
export function noteError(text) {
  lastError = `${text} (${new Date().toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })})`;
}

/** What this window adds to "app info" (the server adds version, platform and sections). */
export function clientDiag() {
  const ua = navigator.userAgent || '';
  const where = desktop ? 'Desktop app' : /iPhone|iPad/.test(ua) ? 'Browser on iPhone/iPad' : /Android/.test(ua) ? 'Browser on Android' : 'Browser';
  const d = { device: where, screen: `${window.innerWidth}×${window.innerHeight}` };
  if (lastError) d.last_error = lastError;
  return d;
}
