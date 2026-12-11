// Feedback relay tests: plain Node, with a fake KV namespace and a fake Telegram.
// Run: node feedback-relay/test.mjs
import assert from 'node:assert/strict';
import worker from './src/worker.js';

function fakeKv() {
  const m = new Map();
  return {
    m,
    async get(k, type) {
      const v = m.has(k) ? m.get(k) : null;
      return type === 'json' && v != null ? JSON.parse(v) : v;
    },
    async put(k, v) {
      m.set(k, String(v));
    },
  };
}

const sentToTelegram = [];
let tgMessageId = 100;
globalThis.fetch = async (url, opts) => {
  assert.match(String(url), /^https:\/\/api\.telegram\.org\/botTOKEN\/sendMessage$/);
  const body = JSON.parse(opts.body);
  sentToTelegram.push(body);
  return new Response(JSON.stringify({ ok: true, result: { message_id: ++tgMessageId } }));
};

const env = { BOT_TOKEN: 'TOKEN', WEBHOOK_SECRET: 'sekret', OWNER_CHAT_ID: '42', OWNER_NAME: 'Luca', FEEDBACK: fakeKv() };
const INSTALL = '6f1c2a9e-1111-4222-8333-944455556666';
const BASE = 'https://relay.example';

const call = (path, { method = 'GET', body, headers = {} } = {}, e = env) =>
  worker.fetch(new Request(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), e);
const post = (body, e) => call('/v1/messages', { method: 'POST', body }, e);
const hook = (message, secret = 'sekret') => call('/telegram', { method: 'POST', body: { update_id: 1, message }, headers: { 'X-Telegram-Bot-Api-Secret-Token': secret } });
const inbox = async (install = INSTALL) => (await call(`/v1/inbox?install=${install}`)).json();
const lastSaid = () => sentToTelegram.at(-1).text;

let passed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 3).join('\n    ')}`);
    process.exitCode = 1;
  }
}

console.log('feedback relay');

await t('feedback becomes a Telegram message to the owner', async () => {
  const res = await post({ install: INSTALL, clientId: 'c1', kind: 'bug', text: 'Tasks <b>vanish</b>', name: 'Anna', diag: { version: 'v1.14.0 (desktop)', platform: 'macOS', 'bad key!': 'x' } });
  assert.equal(res.status, 200);
  const { id } = await res.json();
  assert.ok(id);
  const m = sentToTelegram.at(-1);
  assert.equal(m.chat_id, '42');
  assert.equal(m.parse_mode, 'HTML');
  assert.match(m.text, /🐞 Bug<\/b> · Anna/);
  assert.match(m.text, /Tasks &lt;b&gt;vanish&lt;\/b&gt;/, 'user text is escaped');
  assert.match(m.text, /version: v1\.14\.0 \(desktop\)\nplatform: macOS/);
  assert.doesNotMatch(m.text, /bad key/);
});

await t('a retry with the same clientId is not posted twice', async () => {
  const before = sentToTelegram.length;
  const res = await post({ install: INSTALL, clientId: 'c1', kind: 'bug', text: 'Tasks vanish', name: 'Anna' });
  const body = await res.json();
  assert.equal(body.duplicate, true);
  assert.equal(sentToTelegram.length, before);
});

await t('bad input is refused', async () => {
  assert.equal((await post({ install: 'short', clientId: 'c', kind: 'bug', text: 'x' })).status, 400);
  assert.equal((await post({ install: INSTALL, clientId: 'c', kind: 'spam', text: 'x' })).status, 400);
  assert.equal((await post({ install: INSTALL, clientId: 'c', kind: 'idea', text: '   ' })).status, 400);
  assert.equal((await post({ install: INSTALL, clientId: 'no spaces', kind: 'idea', text: 'x' })).status, 400);
  assert.equal((await call('/v1/messages', { method: 'POST', body: 'x'.repeat(30000) })).status, 400);
});

await t('not set up yet → 503', async () => {
  const res = await post({ install: INSTALL, clientId: 'c9', kind: 'idea', text: 'x' }, { ...env, OWNER_CHAT_ID: '' });
  assert.equal(res.status, 503);
});

await t('the owner’s reply lands in that install’s inbox only', async () => {
  const before = await inbox();
  assert.equal(before.owner, 'Luca');
  assert.deepEqual(before.messages, []);
  const fromAnna = tgMessageId - 0; // message id of Anna's bug report
  const r = await hook({ chat: { id: 42 }, text: 'Thanks! Fixed in the next version.', reply_to_message: { message_id: fromAnna } });
  assert.equal(r.status, 200);
  assert.match(lastSaid(), /Anna gets this/);
  const after = await inbox();
  assert.equal(after.messages.length, 1);
  assert.equal(after.messages[0].text, 'Thanks! Fixed in the next version.');
  assert.ok(after.messages[0].replyTo);
  const other = await inbox('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
  assert.deepEqual(other.messages, []);
});

await t('a reply to an unknown message is explained, not stored', async () => {
  await hook({ chat: { id: 42 }, text: 'hello?', reply_to_message: { message_id: 1 } });
  assert.match(lastSaid(), /don’t know which app/);
});

await t('/ask, /questions and /close', async () => {
  await hook({ chat: { id: 42 }, text: '/ask How do you use the Study section?' });
  const id = lastSaid().match(/<code>(q\w+)<\/code>/)[1];
  let box = await inbox();
  assert.deepEqual(box.questions.map((q) => q.text), ['How do you use the Study section?']);
  await hook({ chat: { id: 42 }, text: '/questions' });
  assert.match(lastSaid(), /Study section/);
  await hook({ chat: { id: 42 }, text: `/close ${id}` });
  box = await inbox();
  assert.deepEqual(box.questions, []);
});

await t('the open questions come from memory between checks (one KV read a check)', async () => {
  let reads = 0;
  const kv = fakeKv();
  const e = { ...env, FEEDBACK: { ...kv, get: (k, ty) => (reads++, kv.get(k, ty)) } };
  const inboxOf = async () => (await worker.fetch(new Request(`${BASE}/v1/inbox?install=${INSTALL}`), e)).json();
  await inboxOf();
  reads = 0;
  for (let i = 0; i < 5; i++) await inboxOf();
  assert.equal(reads, 5, 'one read per check (the inbox), questions from memory');
  // /ask on this instance shows at once
  const ask = (text) => worker.fetch(new Request(`${BASE}/telegram`, { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'sekret' }, body: JSON.stringify({ message: { chat: { id: 42 }, text } }) }), e);
  await ask('/ask Fresh question?');
  assert.deepEqual((await inboxOf()).questions.map((q) => q.text), ['Fresh question?']);
});

await t('an answer carries its question', async () => {
  await post({ install: INSTALL, clientId: 'c2', kind: 'answer', text: 'Mostly for exams', question: 'How do you use Study?', name: 'Anna' });
  assert.match(lastSaid(), /❓ Answer<\/b> · Anna\n<i>Q: How do you use Study\?<\/i>/);
});

await t('strangers and a wrong webhook secret are ignored', async () => {
  const before = sentToTelegram.length;
  await hook({ chat: { id: 7 }, text: '/ask spam' });
  assert.equal(sentToTelegram.length, before);
  assert.equal((await hook({ chat: { id: 42 }, text: '/ask spam' }, 'wrong')).status, 403);
  assert.deepEqual((await inbox()).questions, []);
});

await t('without OWNER_CHAT_ID, /start tells you your chat id', async () => {
  const e = { ...env, OWNER_CHAT_ID: '' };
  await worker.fetch(new Request(BASE + '/telegram', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'sekret' }, body: JSON.stringify({ message: { chat: { id: 555 }, text: '/start' } }) }), e);
  assert.match(lastSaid(), /Your chat id is <code>555<\/code>/);
});

await t('rate limit per install', async () => {
  const install = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  for (let i = 0; i < 20; i++) assert.equal((await post({ install, clientId: `r${i}`, kind: 'idea', text: 'x' })).status, 200);
  assert.equal((await post({ install, clientId: 'r20', kind: 'idea', text: 'x' })).status, 429);
});

console.log(`\n${passed} passed`);
