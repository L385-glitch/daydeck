// The phone app's connection to the person's computer. Used by lib/net.js in
// place of fetch, by the pairing screen and by Settings. Most requests are
// answered on the phone itself (copy.js); the rest goes to the computer.
import { CLIENT_ID } from '../client.js';
import { connect, mailbox, toBytes } from './channel.js';
import { clearCopy, copyAlone, copyConnected, copyMessage, copyMode, copyStatus, localFetch, mail, post, startCopy } from './copy.js';

const KEY = 'daydeck.phone.v1'; // { relay, secret, computer, paired_at }
const SENDING = 'daydeck.phone.sending.v1'; // writes on their way right now
const ANSWER_MS = 20_000;
const GONE_MS = 1500; // the computer isn't there: how long a request still waits for it
const CONNECT_MS = 6000;

let link = null;
let inOrder = Promise.resolve(); // sync messages, one after the other
let state = 'connecting';
let nextId = 1;
const open = new Map(); // request id → { resolve, reject, timer }
const speeds = []; // the last answers, in ms

export function pairing() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY));
    return p?.secret && p.relay ? p : null;
  } catch {
    return null;
  }
}
const tell = () => window.dispatchEvent(new CustomEvent('daydeck:phone'));
export const phoneStatus = () => ({ ...copyStatus(), state, computer: pairing()?.computer || '', ms: speeds.length ? [...speeds].sort((a, b) => a - b)[Math.floor(speeds.length / 2)] : null });

/** Connect to the paired computer and stay connected while the app is open. */
export function startPhone() {
  const p = pairing();
  if (!p || link) return;
  startCopy((m) => link.send(m), mailbox({ relay: p.relay, secret: p.secret, role: 'phone' }), forget);
  link = connect({
    relay: p.relay,
    secret: p.secret,
    role: 'phone',
    onState: (s) => {
      const was = state;
      state = s;
      if ((s === 'ready') !== (was === 'ready')) copyConnected(s === 'ready');
      if (s === 'waiting') copyAlone();
      if (s === 'ready') window.dispatchEvent(new Event('online')); // sends what's waiting (Shell)
      else if (was === 'ready') {
        for (const r of open.values()) r.reject(new TypeError('connection lost'));
        // Most drops are over in a moment; say "offline" only when it lasts.
        setTimeout(() => state !== 'ready' && window.dispatchEvent(new Event('offline')), 2500);
      }
      tell();
    },
    onMail: () => void (inOrder = inOrder.then(mail)),
    onMessage: (m) => {
      if (m?.t === 'removed') return forget();
      if (m?.t === 'sync') return void (inOrder = inOrder.then(() => copyMessage(m)));
      if (m?.t === 'changed') return m.by === CLIENT_ID || window.dispatchEvent(new CustomEvent('daydeck:remote-change'));
      open.get(m?.id)?.resolve(m);
    },
  });
  // Leaving the app: the system may stop it in a moment, so what's waiting goes into the mailbox now.
  document.addEventListener('visibilitychange', () => (document.hidden ? post(true) : link?.wake()));
  window.addEventListener('focus', () => link?.wake());
}

/** Resolves once the computer is connected; rejects when it isn't (soon). */
function ready() {
  if (state === 'ready') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const start = Date.now();
    let waitingSince = 0;
    const t = setInterval(() => {
      waitingSince = state === 'waiting' ? waitingSince || Date.now() : 0;
      const over = Date.now() - start > CONNECT_MS || (waitingSince && Date.now() - waitingSince > GONE_MS);
      if (state !== 'ready' && !over) return;
      clearInterval(t);
      if (state === 'ready') resolve();
      else reject(new TypeError('not connected'));
    }, 40);
  });
}

async function ask(path, init) {
  await ready();
  const id = nextId++;
  const start = performance.now();
  const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const { 'x-daydeck-request': rid, ...rest } = headers;
  const m = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new TypeError('no answer')), ANSWER_MS);
    open.set(id, { resolve, reject, timer });
    if (!link.send({ id, rid, method: init.method || 'GET', path, headers: rest, body: init.body })) reject(new TypeError('not connected'));
  }).finally(() => {
    clearTimeout(open.get(id)?.timer);
    open.delete(id);
  });
  speeds.push(Math.round(performance.now() - start));
  if (speeds.length > 20) speeds.shift();
  return new Response(m.body, { status: m.status, headers: { 'content-type': m.type || '' } });
}

// A phone can close the app at any moment, also while a change is on its way.
// So a write is noted first and crossed out once it's answered (or given back to
// lib/api.js, which queues it). What's left over at the next start goes into the
// queue; its request id keeps the computer from doing it twice.
function noted(change) {
  try {
    const list = JSON.parse(localStorage.getItem(SENDING) || '[]');
    localStorage.setItem(SENDING, JSON.stringify(change(list)));
  } catch {
    /* storage full: like a normal request */
  }
}
/** The writes the last run of the app didn't finish: [{ rid, method, url, body, ts }]. */
export function takeUnfinished() {
  let list = [];
  noted((l) => ((list = l), []));
  return list;
}

// What only the computer can do: it has the accounts, fetches the calendars and
// the weather, and talks to other services. Everything else the phone has itself.
const COMPUTER = /^\/api\/(caldav|reminders|feedback|notifications|backup|phone|calendar\/(sync|status)|weather(?!\/location)|study\/(setup|courses\/sync))(\/|\?|$)/;
const COMPUTER_WRITES = /^\/api\/(calendars|events|weather|study\/calendar)(\/|\?|$)/;
export const needsComputer = (path, method = 'GET') => copyMode() !== 'local' || COMPUTER.test(path) || (method !== 'GET' && COMPUTER_WRITES.test(path));

/** fetch() for the phone app: '/api/…' only, text bodies only. Throws like fetch when there's no connection. */
export async function phoneFetch(path, init = {}) {
  if (path === '/api/ping') {
    // "Online" means: connected to the computer.
    await ready();
    return new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } });
  }
  if (!needsComputer(path, init.method)) return localFetch(path, init);
  const rid = init.headers?.['X-Daydeck-Request'];
  if (rid) noted((l) => [...l, { rid, method: init.method, url: path, body: init.body, ts: Date.now() - Number(init.headers['X-Daydeck-Queued-Ms'] || 0) }]);
  try {
    return await ask(path, init);
  } catch (e) {
    // Reading again is harmless, so a short drop doesn't show. Writes are
    // queued by lib/api.js instead.
    if ((init.method || 'GET') !== 'GET') throw e;
    return ask(path, init);
  } finally {
    if (rid) setTimeout(() => noted((l) => l.filter((x) => x.rid !== rid))); // after lib/api.js has queued it
  }
}

// ---------- pairing ----------

/** The link from the QR code → { relay, secret } or null. */
export function readCode(text) {
  try {
    const u = new URL(String(text).trim());
    const secret = new URLSearchParams(u.hash.slice(1)).get('k');
    if (!/^https?:$/.test(u.protocol) || toBytes(secret).length !== 32) return null;
    return { relay: u.origin, secret };
  } catch {
    return null;
  }
}

function deviceName() {
  const ua = navigator.userAgent;
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  return 'Browser';
}

/**
 * Trade the one-time code for this phone's own key. Rejects after `ms` without the
 * computer; error.message: 'relay' (not reached) or 'computer' (doesn't answer).
 */
export function pair({ relay, secret }, ms = 30_000) {
  return new Promise((resolve, reject) => {
    const done = (fn, x) => {
      clearTimeout(timer);
      clearInterval(asking);
      once.close();
      fn(x);
    };
    let asking = null;
    const ask = () => once.send({ t: 'pair', name: deviceName() }); // more than once does no harm: the answer is the same
    const timer = setTimeout(() => done(reject, new Error(once.state === 'connecting' ? 'relay' : 'computer')), ms);
    const once = connect({
      relay,
      secret,
      role: 'phone',
      onState: (s) => {
        clearInterval(asking);
        if (s !== 'ready') return;
        setTimeout(ask);
        asking = setInterval(ask, 3000);
      },
      onMessage: (m) => {
        if (m?.t !== 'paired') return;
        try {
          localStorage.clear(); // saved data of an earlier connection
          localStorage.setItem(KEY, JSON.stringify({ relay, secret: m.secret, computer: m.computer, paired_at: new Date().toISOString() }));
          done(resolve);
        } catch (e) {
          done(reject, e);
        }
      },
    });
  });
}

/** Disconnect this phone: the computer forgets it, and everything saved here is deleted. */
export async function leave() {
  const p = pairing();
  if (link?.send({ t: 'leave' })) await new Promise((r) => setTimeout(r, 400));
  else if (p) await Promise.race([mailbox({ relay: p.relay, secret: p.secret, role: 'phone' }).put({ leave: true }).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  await forget();
}
async function forget() {
  link?.close();
  await clearCopy();
  try {
    localStorage.clear(); // this address only ever holds the phone app
  } catch {
    /* ignore */
  }
  window.location.replace('/');
}
