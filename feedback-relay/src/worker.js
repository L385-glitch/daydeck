// Daydeck feedback relay — a Cloudflare Worker between the Daydeck apps and
// the developer's Telegram (see README.md for the setup).
//
// Why a relay: every friend runs their own Daydeck with its own database, so
// feedback has to leave their computer. Talking to Telegram needs a bot
// token, and a token built into an app can be pulled out of it. The token
// lives here instead; apps only know this Worker's address.
//
//   App  → POST /v1/messages   a bug / idea / message / answer / reply → a Telegram message to the owner
//   App  → GET  /v1/inbox      the owner's replies to this install + the open questions to everyone
//   Telegram → POST /telegram  the owner's messages to the bot (webhook):
//                              a reply to a feedback message goes to that install's inbox,
//                              /ask asks every install, /questions lists, /close ends one.
//
// Storage: one KV namespace (binding FEEDBACK). Per install one inbox key,
// one key for all questions (kept in memory for 30 s): an app's check is
// about one KV read.
//
// Secrets: BOT_TOKEN, WEBHOOK_SECRET. Vars: OWNER_CHAT_ID, OWNER_NAME.

const MAX_BODY = 20_000; // bytes
const MAX_TEXT = 3000; // Telegram allows 4096 per message, leave room for the header
const INBOX_KEEP = 50; // newest replies kept per install
const INBOX_TTL = 120 * 86400; // an inbox nobody fetches expires
const MAP_TTL = 365 * 86400; // how long a Telegram message can still be replied to
const DEDUPE_TTL = 7 * 86400;
const QUESTIONS_KEEP = 30;
const LIMIT_PER_INSTALL = 20; // messages per hour
const LIMIT_PER_IP = 40;
// Every app checks its inbox every 20 seconds. The open questions are the
// same for everyone, so each Worker instance keeps them for this long instead
// of reading KV on every check: a check then costs one KV read, which keeps
// ~16 always-on installs under the free tier's 100,000 reads a day.
// (The Cache API isn't available on workers.dev, so it's kept in memory.)
const QUESTIONS_MEMO_MS = 30_000;

const KINDS = {
  bug: '🐞 Bug',
  idea: '💡 Idea',
  other: '💬 Message',
  answer: '❓ Answer',
  reply: '↩️ Reply',
};

const INSTALL_RE = /^[a-z0-9-]{16,64}$/i;
const CLIENT_ID_RE = /^[a-z0-9_-]{1,64}$/i;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === 'POST' && url.pathname === '/v1/messages') return await postMessage(request, env);
      if (request.method === 'GET' && url.pathname === '/v1/inbox') return await getInbox(url, env);
      if (request.method === 'POST' && url.pathname === '/telegram') return await telegramWebhook(request, env);
      if (request.method === 'GET' && url.pathname === '/') return json({ ok: true, name: 'daydeck-feedback-relay', ready: !!(env.BOT_TOKEN && env.OWNER_CHAT_ID) });
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'relay error' }, 500);
    }
  },
};

// ---------- app → owner ----------

async function postMessage(request, env) {
  if (!env.BOT_TOKEN || !env.OWNER_CHAT_ID) return json({ error: 'The feedback relay is not set up yet' }, 503);
  const b = await readJson(request);
  if (!b) return json({ error: 'invalid body' }, 400);

  const install = String(b.install || '');
  const kind = String(b.kind || '');
  const text = clip(b.text, MAX_TEXT);
  const clientId = String(b.clientId || '');
  if (!INSTALL_RE.test(install)) return json({ error: 'invalid install id' }, 400);
  if (!KINDS[kind]) return json({ error: 'invalid kind' }, 400);
  if (!text) return json({ error: 'text is empty' }, 400);
  if (!CLIENT_ID_RE.test(clientId)) return json({ error: 'invalid clientId' }, 400);

  // A retry of something already delivered (the app resends until it sees an id).
  const dedupeKey = `sent:${install}:${clientId}`;
  const already = await env.FEEDBACK.get(dedupeKey);
  if (already) return json({ id: already, duplicate: true });

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await allow(env, `i:${install}`, LIMIT_PER_INSTALL)) || !(await allow(env, `ip:${ip}`, LIMIT_PER_IP))) {
    return json({ error: 'Too many messages — try again in an hour' }, 429);
  }

  const name = clip(b.name, 60);
  const sent = await tg(env, 'sendMessage', {
    chat_id: env.OWNER_CHAT_ID,
    text: formatForOwner({ ...b, kind, text, name }, install),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
  if (!sent?.ok) return json({ error: 'Telegram did not take the message' }, 502);

  const id = crypto.randomUUID();
  await env.FEEDBACK.put(`tg:${sent.result.message_id}`, JSON.stringify({ install, id, name }), { expirationTtl: MAP_TTL });
  await env.FEEDBACK.put(dedupeKey, id, { expirationTtl: DEDUPE_TTL });
  return json({ id });
}

export function formatForOwner(b, install) {
  const who = b.name || `Someone (${install.slice(0, 6)})`;
  const lines = [`<b>${KINDS[b.kind]}</b> · ${esc(who)}`];
  if (b.kind === 'answer' && b.question) lines.push(`<i>Q: ${esc(clip(b.question, 300))}</i>`);
  if (b.kind === 'reply' && b.quote) lines.push(`<i>Re: ${esc(clip(b.quote, 200))}</i>`);
  lines.push('', esc(b.text));
  const diag = diagLines(b.diag);
  if (diag.length) lines.push('', `<pre>${esc(diag.join('\n'))}</pre>`);
  return lines.join('\n');
}

/** { version: 'v1.13.0', platform: 'macOS' } → ['version: v1.13.0', 'platform: macOS'] (at most 10 short lines). */
function diagLines(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return [];
  return Object.entries(d)
    .filter(([k, v]) => /^[a-z_ ]{1,30}$/i.test(k) && (typeof v === 'string' || typeof v === 'number'))
    .slice(0, 10)
    .map(([k, v]) => `${k}: ${clip(String(v), 200)}`);
}

// ---------- owner → app ----------

async function getInbox(url, env) {
  const install = url.searchParams.get('install') || '';
  if (!INSTALL_RE.test(install)) return json({ error: 'invalid install id' }, 400);
  const [messages, questions] = await Promise.all([env.FEEDBACK.get(`inbox:${install}`, 'json'), openQuestions(env)]);
  return json({ owner: env.OWNER_NAME || 'the developer', messages: messages || [], questions });
}

// One memo per KV namespace (so tests with separate fakes don't share it).
const questionsMemo = new WeakMap();
async function openQuestions(env) {
  const memo = questionsMemo.get(env.FEEDBACK);
  if (memo && Date.now() - memo.at < QUESTIONS_MEMO_MS) return memo.value;
  const value = ((await env.FEEDBACK.get('questions', 'json')) || []).filter((q) => q.open).map(({ id, text, at }) => ({ id, text, at }));
  questionsMemo.set(env.FEEDBACK, { at: Date.now(), value });
  return value;
}
/** After /ask or /close: this instance forgets its copy (others catch up within QUESTIONS_MEMO_MS). */
const forgetQuestions = (env) => questionsMemo.delete(env.FEEDBACK);

// ---------- Telegram webhook (the owner talking to the bot) ----------

async function telegramWebhook(request, env) {
  if (!env.WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) {
    return json({ error: 'forbidden' }, 403);
  }
  const update = await readJson(request);
  const msg = update?.message;
  // Always answer 200: Telegram retries anything else.
  if (!msg || typeof msg.text !== 'string') return json({ ok: true });

  const chat = String(msg.chat?.id ?? '');
  const owner = String(env.OWNER_CHAT_ID || '');
  if (!owner) {
    await say(env, chat, `Your chat id is <code>${esc(chat)}</code>.\nSet it as OWNER_CHAT_ID in the Worker (see README), then deploy again.`);
    return json({ ok: true });
  }
  if (chat !== owner) return json({ ok: true }); // strangers get nothing

  const text = msg.text.trim();
  const cmd = text.match(/^\/([a-z]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (cmd) {
    await command(env, chat, cmd[1].toLowerCase(), (cmd[2] || '').trim());
  } else if (msg.reply_to_message) {
    await replyToInstall(env, chat, msg.reply_to_message.message_id, text);
  } else {
    await say(env, chat, 'Reply to a feedback message to answer that person in their app, or send /ask followed by a question for everyone. /help shows all commands.');
  }
  return json({ ok: true });
}

async function replyToInstall(env, chat, repliedTo, text) {
  const target = await env.FEEDBACK.get(`tg:${repliedTo}`, 'json');
  if (!target) {
    await say(env, chat, 'I don’t know which app that message came from (only messages from the apps can be answered, for a year).');
    return;
  }
  const key = `inbox:${target.install}`;
  const list = (await env.FEEDBACK.get(key, 'json')) || [];
  list.push({ id: crypto.randomUUID(), kind: 'reply', text: clip(text, MAX_TEXT), replyTo: target.id, at: new Date().toISOString() });
  await env.FEEDBACK.put(key, JSON.stringify(list.slice(-INBOX_KEEP)), { expirationTtl: INBOX_TTL });
  await say(env, chat, `✓ ${esc(target.name || 'Their app')} gets this within about 20 seconds while Daydeck is open (otherwise the next time it opens).`);
}

async function command(env, chat, name, rest) {
  if (name === 'ask') {
    if (!rest) return say(env, chat, 'Usage: <code>/ask How do you use the Study section?</code>');
    const list = (await env.FEEDBACK.get('questions', 'json')) || [];
    let id;
    do id = `q${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).slice(0, 5)}`;
    while (list.some((q) => q.id === id));
    list.push({ id, text: clip(rest, 500), at: new Date().toISOString(), open: true });
    await env.FEEDBACK.put('questions', JSON.stringify(list.slice(-QUESTIONS_KEEP)));
    forgetQuestions(env);
    return say(env, chat, `✓ Asked everyone (id <code>${id}</code>). Answers arrive here. <code>/close ${id}</code> stops asking.`);
  }
  if (name === 'questions') {
    const open = ((await env.FEEDBACK.get('questions', 'json')) || []).filter((q) => q.open);
    if (!open.length) return say(env, chat, 'No open questions. <code>/ask …</code> asks one.');
    return say(env, chat, ['<b>Open questions</b>', ...open.map((q) => `<code>${q.id}</code> ${esc(q.text)}`)].join('\n'));
  }
  if (name === 'close') {
    const list = (await env.FEEDBACK.get('questions', 'json')) || [];
    const q = list.find((x) => x.id === rest && x.open);
    if (!q) return say(env, chat, 'No open question with that id. /questions lists them.');
    q.open = false;
    await env.FEEDBACK.put('questions', JSON.stringify(list));
    forgetQuestions(env);
    return say(env, chat, `✓ Closed: ${esc(q.text)}\nApps that haven’t answered stop showing it at their next check.`);
  }
  return say(
    env,
    chat,
    [
      '<b>Daydeck feedback</b>',
      'Feedback from the apps arrives here.',
      '• <b>Reply</b> to a message → that person sees it in their app.',
      '• <code>/ask question</code> → every app shows it on Today.',
      '• <code>/questions</code> → open questions.',
      '• <code>/close id</code> → stop asking one.',
    ].join('\n')
  );
}

// ---------- helpers ----------

async function allow(env, key, limit) {
  const k = `rl:${key}:${Math.floor(Date.now() / 3_600_000)}`;
  const n = Number(await env.FEEDBACK.get(k)) || 0;
  if (n >= limit) return false;
  await env.FEEDBACK.put(k, String(n + 1), { expirationTtl: 7200 });
  return true;
}

async function tg(env, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json().catch(() => null);
}

const say = (env, chat, text) => tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

function clip(v, max) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
