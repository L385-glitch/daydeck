// Feedback to the developer (see ../feedback.js). All routes 404 while no
// feedback relay is configured, except GET /api/feedback, which then says
// { enabled: false } so the client hides Feedback.
import { setting } from '../db.js';
import {
  feedbackEnabled,
  ownerName,
  serverDiag,
  sendFeedback,
  checkSoon,
  inboxItems,
  history,
  dismiss,
  introStep,
  advanceIntro,
} from '../feedback.js';

const CLIENT_DIAG_KEYS = ['device', 'screen', 'last_error'];

function state() {
  return {
    enabled: true,
    owner: ownerName(),
    name: setting('feedback_name') || '',
    diag: serverDiag(),
    checked_at: setting('feedback_checked_at') || null,
    intro: introStep(),
    inbox: inboxItems(),
    history: history(),
  };
}

export default async function (app) {
  const gate = (reply) => (feedbackEnabled() ? null : reply.code(404).send({ error: 'Feedback is not set up' }));

  // ?check=1: fetch new replies/questions first (at most every 2 minutes;
  // waits up to the relay's timeout, then answers with what's here).
  app.get('/api/feedback', async (req) => {
    if (!feedbackEnabled()) return { enabled: false };
    if (req.query?.check) {
      try {
        await checkSoon();
      } catch (e) {
        req.log.warn(`[feedback] check failed: ${e.message}`);
      }
    }
    return state();
  });

  // { kind, text, name?, include_diag?, client_diag?, reply_to? } → { message, delivered, …state }
  // delivered: false = saved here and sent as soon as the relay is reachable.
  app.post('/api/feedback', async (req, reply) => {
    if (gate(reply)) return reply;
    const b = req.body || {};
    let diag = null;
    if (b.include_diag) {
      diag = serverDiag();
      const c = b.client_diag && typeof b.client_diag === 'object' ? b.client_diag : {};
      for (const k of CLIENT_DIAG_KEYS) if (typeof c[k] === 'string' && c[k].trim()) diag[k] = c[k].trim().slice(0, 200);
    }
    const res = await sendFeedback({ kind: b.kind, text: b.text, name: b.name, diag, replyTo: b.reply_to });
    return { ...res, ...state() };
  });

  // { step: 'shown' | 'opened' }: the "you can give feedback now" notice was
  // shown / Feedback was opened (clears the dot). Only moves forward.
  app.post('/api/feedback/intro', (req, reply) => {
    if (gate(reply)) return reply;
    if (!advanceIntro(req.body?.step)) return reply.code(400).send({ error: 'step must be shown or opened' });
    return { intro: introStep() };
  });

  app.post('/api/feedback/:id/dismiss', (req, reply) => {
    if (gate(reply)) return reply;
    if (!dismiss(Number(req.params.id))) return reply.code(404).send({ error: 'not found' });
    return state();
  });
}
