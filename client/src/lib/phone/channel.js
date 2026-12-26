// The encrypted connection between a phone and its computer, through the relay
// (phone-relay/). Plain browser features only (WebSocket, Web Crypto), so the
// same file runs in the phone's browser, in Electron and in Node 22+.
//
// There are two identical copies: server/src/phone/ and client/src/lib/phone/
// (server and client are packaged separately; server/test/phone.test.mjs
// checks that they match).
//
// TEST VERSION: not reviewed by a cryptographer. Example data only.
//
//   secret      32 random bytes, from the QR code. Never sent to the relay.
//   room id     HKDF(secret, "room"): where the two meet. Doesn't reveal the secret.
//   hello       each side sends a random number (16 bytes) for this connection.
//   keys        HKDF(secret, salt = computer's number + phone's number), one per direction.
//               New for every connection, so recorded messages can't be played back.
//   frame       8-byte counter + AES-256-GCM(1 byte "more follows" + a piece of the JSON).
//               The counter is the nonce and must go up by exactly one: nothing can be
//               repeated, left out or reordered.
//   letter      for the relay's mailbox, when the other side isn't connected: a random
//               salt (32 bytes) + AES-256-GCM(gzip of the JSON), with a key only for this
//               letter: HKDF(secret, salt, direction). The relay could hold a letter back or
//               deliver an old one again. Neither does harm: what isn't confirmed is sent
//               again, and merging the same changes twice changes nothing (server/src/sync/).

const enc = new TextEncoder();
const dec = new TextDecoder();
const PING_MS = 20_000;
const PONG_MS = 8_000;
const OPEN_MS = 8_000; // to reach the relay
const AGREE_MS = 4_000; // both are there: to exchange keys
const MAX_WAIT_MS = 15_000;
const PIECE = 400_000; // bytes per frame (the relay takes up to 1 MB)
const MAX_MESSAGE = 24_000_000;
const MAX_LETTER = 8_000_000; // like the relay
const LETTER_MS = 20_000;

export const newSecret = () => toText(crypto.getRandomValues(new Uint8Array(32)));

export function toText(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function toBytes(text) {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

async function derive(secret, salt, info, bytes) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(`daydeck-phone/1 ${info}`) }, base, bytes * 8));
}
export async function roomId(secretText) {
  const id = await derive(toBytes(secretText), new Uint8Array(0), 'room', 16);
  return [...id].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function sessionKeys(secret, computer, phone) {
  const salt = new Uint8Array([...computer, ...phone]);
  const key = async (info) => crypto.subtle.importKey('raw', await derive(secret, salt, info, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { computer: await key('from computer'), phone: await key('from phone') };
}

// ---------- letters ----------

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const letterKey = async (secretText, salt, from, use) => crypto.subtle.importKey('raw', await derive(toBytes(secretText), salt, `letter from ${from}`, 32), 'AES-GCM', false, [use]);

export async function sealLetter(secretText, from, value) {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const packed = await through(enc.encode(JSON.stringify(value)), new CompressionStream('gzip'));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, await letterKey(secretText, salt, from, 'encrypt'), packed);
  return join([salt, new Uint8Array(sealed)]);
}
/** Throws when it isn't from the other device, or was changed on the way. */
export async function openLetter(secretText, from, bytes) {
  const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, await letterKey(secretText, bytes.subarray(0, 32), from, 'decrypt'), bytes.subarray(32));
  return JSON.parse(dec.decode(await through(new Uint8Array(packed), new DecompressionStream('gzip'))));
}

/**
 * The relay's mailbox: one letter per direction, a new one replaces the old one.
 * All of these throw or return false/null when it can't be reached.
 */
export function mailbox({ relay, secret, role }) {
  const other = role === 'phone' ? 'computer' : 'phone';
  const ask = async (init, more = '') =>
    fetch(`${relay.replace(/\/+$/, '')}/v1/room/${await roomId(secret)}/letter?role=${role}${more}`, { ...init, signal: AbortSignal.timeout(LETTER_MS) });
  return {
    async put(value) {
      const body = await sealLetter(secret, role, value);
      if (body.length > MAX_LETTER) return false;
      // keepalive: also when the phone app goes to the background right after (only for small ones).
      return (await ask({ method: 'POST', body, keepalive: body.length < 60_000 })).ok;
    },
    /** → { id, value } or null. value null: not from the other device. */
    async take() {
      const res = await ask({ method: 'GET' });
      if (res.status !== 200) return null;
      const id = res.headers.get('X-Letter') || '';
      const value = await openLetter(secret, other, new Uint8Array(await res.arrayBuffer())).catch(() => null);
      return { id, value };
    },
    async drop(id) {
      await ask({ method: 'POST' }, `&got=${encodeURIComponent(id)}`);
    },
  };
}

/** Does this device have the encryption it needs? Throws if not. */
export async function selfTest() {
  const secret = newSecret();
  if ((await roomId(secret)).length !== 32 || typeof WebSocket !== 'function') throw new TypeError('no WebSocket');
  const a = await sessionKeys(toBytes(secret), new Uint8Array(16), new Uint8Array(16).fill(1));
  const iv = counterBytes(0, 12);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, a.phone, enc.encode('ok'));
  if (dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, a.phone, sealed)) !== 'ok') throw new TypeError('encryption failed');
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
function counterBytes(n, size) {
  const out = new Uint8Array(size);
  new DataView(out.buffer).setBigUint64(size - 8, BigInt(n));
  return out;
}

/**
 * connect({ relay: 'https://…', secret, role: 'computer' | 'phone', onMessage, onState, onMail })
 * onMail: there's a letter in the mailbox.
 * States: 'connecting' (to the relay), 'waiting' (for the other device), 'ready',
 * 'replaced' (this side was opened somewhere else; stops), 'closed'.
 * Reconnects by itself. Returns { send(value), wake(), close(), state }.
 */
export function connect({ relay, secret, role, onMessage = () => {}, onState = () => {}, onMail = () => {} }) {
  const key = toBytes(secret);
  if (key.length !== 32) throw new TypeError('invalid pairing code');
  const other = role === 'phone' ? 'computer' : 'phone';
  let state = '';
  let current = null; // the connection in use
  let stopped = false;
  let tries = 0;
  let disagreed = 0; // how often both were there, but it came to nothing
  let timer = null;

  function setState(s) {
    if (s === state) return;
    state = s;
    onState(s);
  }

  function retry() {
    if (stopped) return;
    setState('connecting');
    clearTimeout(timer);
    timer = setTimeout(open, Math.min(MAX_WAIT_MS, 400 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
  }

  async function open() {
    clearTimeout(timer);
    setState('connecting');
    const room = await roomId(secret);
    if (stopped || current) return;
    const ws = new WebSocket(`${relay.replace(/^http/, 'ws').replace(/\/+$/, '')}/v1/room/${room}?role=${role}`);
    ws.binaryType = 'arraybuffer';
    const nonce = crypto.getRandomValues(new Uint8Array(16));
    const conn = { ws, session: null, dead: null, ping: null, agree: null };
    const seen = new Set(); // the other side's numbers used with ours: each only once
    current = conn;
    let work = Promise.resolve(); // one thing at a time, in order

    const drop = () => {
      if (current !== conn) return;
      current = null;
      clearInterval(conn.ping);
      clearTimeout(conn.dead);
      clearTimeout(conn.agree);
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      retry();
    };
    conn.drop = drop;
    // A sleeping computer or a lost network doesn't close the connection, it just goes quiet.
    conn.check = (ms = PONG_MS) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send('ping');
      clearTimeout(conn.dead);
      conn.dead = setTimeout(drop, ms);
    };
    conn.ping = setInterval(() => conn.check(), PING_MS);
    conn.dead = setTimeout(drop, OPEN_MS); // never got through

    ws.onopen = () => {
      clearTimeout(conn.dead);
      tries = 0;
      if (current === conn) setState('waiting');
    };
    ws.onclose = (e) => {
      if (current !== conn) return;
      if (e.code === 4001) {
        stop('replaced');
        return;
      }
      drop();
    };
    ws.onmessage = ({ data }) => {
      if (data === 'pong') return clearTimeout(conn.dead);
      work = work.then(() => current === conn && receive(data)).catch((e) => {
        console.warn('[phone link]', e.message);
        drop(); // a new connection makes new keys
      });
    };

    async function receive(data) {
      if (typeof data === 'string') {
        const m = JSON.parse(data);
        if (m.t === 'peer') {
          clearTimeout(conn.agree);
          if (m.on) {
            ws.send(JSON.stringify({ t: 'hello', n: toText(nonce) }));
            const before = conn.session; // of the other side's last connection, if it was replaced
            // If one of the first messages gets lost, both would wait for each other forever.
            conn.agree = setTimeout(() => {
              if (current !== conn || (conn.session !== before && conn.session?.ready)) return;
              disagreed++;
              drop();
            }, AGREE_MS * Math.min(16, 2 ** disagreed) * (0.8 + Math.random() * 0.4));
          } else {
            conn.session = null;
            setState('waiting');
          }
        } else if (m.t === 'mail') onMail();
        else if (m.t === 'hello' && !seen.has(m.n)) {
          const theirs = toBytes(m.n);
          if (theirs.length !== 16) throw new TypeError('invalid hello');
          seen.add(m.n);
          const keys = role === 'phone' ? await sessionKeys(key, theirs, nonce) : await sessionKeys(key, nonce, theirs);
          conn.session = { out: keys[role], in: keys[other], sent: 0, received: 0, ready: false, parts: [], size: 0, queue: Promise.resolve() };
          setState('waiting');
          send({ hi: 1 }, conn); // proves that this side has the secret
        }
        return;
      }
      const s = conn.session;
      if (!s) return;
      const frame = new Uint8Array(data);
      const count = Number(new DataView(data).getBigUint64(0));
      if (count !== s.received) throw new TypeError('message out of order');
      let plain;
      try {
        plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: counterBytes(count, 12) }, s.in, frame.subarray(8)));
      } catch {
        throw new TypeError('message could not be decrypted');
      }
      s.received++;
      s.size += plain.length;
      if (s.size > MAX_MESSAGE) throw new TypeError('message too large');
      s.parts.push(plain.subarray(1));
      if (plain[0] === 1) return;
      const value = JSON.parse(dec.decode(join(s.parts)));
      s.parts = [];
      s.size = 0;
      if (!s.ready) {
        s.ready = true;
        disagreed = 0;
        clearTimeout(conn.agree);
        setState('ready');
        return;
      }
      onMessage(value);
    }
  }

  function send(value, conn) {
    const s = conn.session;
    const bytes = enc.encode(JSON.stringify(value));
    s.queue = s.queue.then(async () => {
      for (let at = 0; at === 0 || at < bytes.length; at += PIECE) {
        const more = at + PIECE < bytes.length ? 1 : 0;
        const n = s.sent++;
        const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: counterBytes(n, 12) }, s.out, join([Uint8Array.of(more), bytes.subarray(at, at + PIECE)])));
        if (conn.session !== s || conn.ws.readyState !== WebSocket.OPEN) return;
        conn.ws.send(join([counterBytes(n, 8), sealed]));
      }
    });
  }

  function stop(why) {
    stopped = true;
    clearTimeout(timer);
    const conn = current;
    current = null;
    clearInterval(conn?.ping);
    clearTimeout(conn?.dead);
    clearTimeout(conn?.agree);
    conn?.ws.close();
    setState(why);
  }

  open();
  return {
    get state() {
      return state;
    },
    /** false when the other device isn't connected (nothing is kept for later). */
    send(value) {
      if (state !== 'ready' || !current?.session?.ready) return false;
      send(value, current);
      return true;
    },
    /** The device woke up or got its network back: check now instead of at the next ping. */
    wake() {
      if (stopped) return;
      if (current) current.check(3000);
      else {
        tries = 0;
        open();
      }
    },
    close: () => stop('closed'),
  };
}
