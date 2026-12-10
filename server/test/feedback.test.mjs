// Feedback end to end: this server ↔ the real relay code (feedback-relay/src/worker.js,
// with a fake KV and a fake Telegram). Run from server/: npm run test:feedback
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.DAYDECK_FEEDBACK_URL = 'https://relay.test';
const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const worker = (await import(new URL('../../feedback-relay/src/worker.js', import.meta.url).href)).default;

// ---------- fake relay world ----------
const kv = new Map();
const env = {
  BOT_TOKEN: 'T',
  WEBHOOK_SECRET: 's',
  OWNER_CHAT_ID: '42',
  OWNER_NAME: 'Luca',
  FEEDBACK: {
    get: async (k, type) => (kv.has(k) ? (type === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null),
    put: async (k, v) => void kv.set(k, String(v)),
  },
};
const telegram = []; // messages the bot sent
let tgId = 1000;
let relayDown = false;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.telegram.org/')) {
    telegram.push(JSON.parse(opts.body));
    return new Response(JSON.stringify({ ok: true, result: { message_id: ++tgId } }));
  }
  if (u.startsWith('https://relay.test/')) {
    if (relayDown) throw new TypeError('fetch failed');
    const { signal, ...rest } = opts; // eslint-disable-line no-unused-vars
    return worker.fetch(new Request(u, rest), env);
  }
  throw new Error(`unexpected fetch ${u}`);
};
const ownerSays = (text, replyToTelegramId) =>
  worker.fetch(
    new Request('https://relay.test/telegram', {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': 's' },
      body: JSON.stringify({ message: { chat: { id: 42 }, text, ...(replyToTelegramId ? { reply_to_message: { message_id: replyToTelegramId } } : {}) } }),
    }),
    env
  );

// ---------- the server ----------
const { db } = await imp('db.js');
const fb = await imp('feedback.js');
const { collectDue } = await imp('notify.js');

const routes = {};
const app = new Proxy({}, { get: (t, m) => (url, fn) => (routes[`${m.toUpperCase()} ${url}`] = fn) });
await (await imp('routes/feedback.js')).default(app);
const reply = () => {
  const r = { status: 200, body: undefined };
  r.code = (c) => ((r.status = c), r);
  r.send = (b) => ((r.body = b), r);
  return r;
};
const call = async (key, { body, query, params } = {}) => {
  const r = reply();
  const out = await routes[key]({ body, query: query || {}, params: params || {}, log: { warn() {} } }, r);
  return out === r ? { status: r.status, body: r.body } : { status: 200, body: out };
};

let passed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 4).join('\n    ')}`);
    process.exitCode = 1;
  }
}

console.log('feedback');

await t('off without a relay address: hidden, routes 404, no reminders', async () => {
  process.env.DAYDECK_FEEDBACK_URL = 'off';
  assert.deepEqual((await call('GET /api/feedback')).body, { enabled: false });
  assert.equal((await call('POST /api/feedback', { body: { kind: 'bug', text: 'x' } })).status, 404);
  process.env.DAYDECK_FEEDBACK_URL = 'https://relay.test';
});

await t('sending a bug with app info reaches Telegram', async () => {
  const { body } = await call('POST /api/feedback', {
    body: { kind: 'bug', text: 'The week view jumps', name: 'Anna', include_diag: true, client_diag: { device: 'desktop', evil: 'no' } },
  });
  assert.equal(body.delivered, true);
  assert.equal(body.message.status, 'sent');
  assert.equal(body.name, 'Anna', 'name is remembered');
  const m = telegram.at(-1);
  assert.match(m.text, /🐞 Bug<\/b> · Anna/);
  assert.match(m.text, /The week view jumps/);
  assert.match(m.text, /version: v[\d.]+-dev/);
  assert.match(m.text, /device: desktop/);
  assert.doesNotMatch(m.text, /evil/);
});

await t('relay unreachable: kept as pending, delivered once later', async () => {
  relayDown = true;
  const { body } = await call('POST /api/feedback', { body: { kind: 'idea', text: 'Dark calendar' } });
  assert.equal(body.delivered, false);
  assert.equal(body.message.status, 'pending');
  relayDown = false;
  const before = telegram.length;
  await fb.deliverPending();
  await fb.deliverPending();
  assert.equal(telegram.length, before + 1);
  assert.equal(db.prepare('SELECT status FROM feedback_messages WHERE id = ?').get(body.message.id).status, 'sent');
});

await t('invalid input is a 400 error', async () => {
  await assert.rejects(fb.sendFeedback({ kind: 'nope', text: 'x' }), (e) => e.statusCode === 400);
  await assert.rejects(fb.sendFeedback({ kind: 'idea', text: '  ' }), (e) => e.statusCode === 400);
  await assert.rejects(fb.sendFeedback({ kind: 'answer', text: 'x', replyTo: 'missing' }), (e) => e.statusCode === 400);
});

let replyItem;
await t('the owner’s reply shows on Today with what it answers, and as a reminder', async () => {
  const anna = telegram.findIndex((m) => /week view jumps/.test(m.text));
  await ownerSays('Thanks, fixed in 1.15!', 1001 + anna);
  const { body } = await call('GET /api/feedback', { query: { check: '1' } });
  assert.equal(body.owner, 'Luca');
  assert.equal(body.inbox.length, 1);
  replyItem = body.inbox[0];
  assert.equal(replyItem.kind, 'reply');
  assert.equal(replyItem.text, 'Thanks, fixed in 1.15!');
  assert.equal(replyItem.quote, 'The week view jumps');
  const due = collectDue().filter((n) => n.key.startsWith('feedback:'));
  assert.deepEqual(due.map((n) => n.title), ['Luca replied']);
});

await t('checking again doesn’t duplicate', async () => {
  await fb.checkInbox();
  await fb.checkInbox();
  assert.equal(fb.inboxItems().length, 1);
});

await t('replying to a reply goes back to Telegram and clears it from Today', async () => {
  const { body } = await call('POST /api/feedback', { body: { kind: 'reply', text: 'Works now 👍', reply_to: replyItem.remote_id } });
  assert.equal(body.delivered, true);
  assert.match(telegram.at(-1).text, /↩️ Reply<\/b> · Anna\n<i>Re: Thanks, fixed in 1\.15!<\/i>/);
  assert.equal(body.inbox.length, 0);
});

await t('/ask shows a question; answering sends it with the question', async () => {
  await ownerSays('/ask How do you use the Study section?');
  await fb.checkInbox();
  const [q] = fb.inboxItems();
  assert.equal(q.kind, 'question');
  assert.equal(collectDue().find((n) => n.key === `feedback:${q.remote_id}`).title, 'Luca asks');
  const { body } = await call('POST /api/feedback', { body: { kind: 'answer', text: 'For exams mostly', reply_to: q.remote_id } });
  assert.match(telegram.at(-1).text, /❓ Answer<\/b> · Anna\n<i>Q: How do you use the Study section\?<\/i>/);
  assert.equal(body.inbox.length, 0);
  await fb.checkInbox(); // still open on the relay, but answered here
  assert.equal(fb.inboxItems().length, 0);
});

await t('"Not now" hides a question; a closed question disappears', async () => {
  await ownerSays('/ask Question A?');
  await ownerSays('/ask Question B?');
  const idB = telegram.at(-1).text.match(/<code>(q\w+)<\/code>/)[1];
  await fb.checkInbox();
  let items = fb.inboxItems();
  assert.deepEqual(items.map((i) => i.text), ['Question A?', 'Question B?']);
  const { body } = await call('POST /api/feedback/:id/dismiss', { params: { id: String(items[0].id) } });
  assert.deepEqual(body.inbox.map((i) => i.text), ['Question B?']);
  await ownerSays(`/close ${idB}`);
  await fb.checkInbox();
  assert.deepEqual(fb.inboxItems(), []);
  assert.ok(!fb.history().some((h) => h.text === 'Question B?'), 'an unanswered closed question leaves the history too');
});

await t('dismissing something that isn’t an incoming message is a 404', async () => {
  const out = db.prepare("SELECT id FROM feedback_messages WHERE direction = 'out' LIMIT 1").get();
  assert.equal((await call('POST /api/feedback/:id/dismiss', { params: { id: String(out.id) } })).status, 404);
});

await t('the intro moves forward only: new → shown → opened', async () => {
  assert.equal((await call('GET /api/feedback')).body.intro, 'new');
  assert.equal((await call('POST /api/feedback/intro', { body: { step: 'opened' } })).body.intro, 'opened');
  assert.equal((await call('POST /api/feedback/intro', { body: { step: 'shown' } })).body.intro, 'opened', 'never goes back');
  assert.equal((await call('POST /api/feedback/intro', { body: { step: 'nope' } })).status, 400);
  assert.equal((await call('GET /api/feedback')).body.intro, 'opened');
});

console.log(`\n${passed} passed`);
