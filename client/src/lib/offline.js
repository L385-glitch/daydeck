// Offline resilience: last-known GET responses + a queue of mutations that
// failed because the server was unreachable. localStorage-backed so reloads and
// tab restarts keep the queue. Replay is ordered (last-write-wins); mutations
// are personal-app operations where an ordered replay is good enough.
//
// A change only leaves the queue once Daydeck accepted it, or refused it for
// good (then the user is told). Until then overlay() (offlineView.js) lays the
// waiting changes over what the server or the cache says.

import { CLIENT_HEADER } from './client.js';
import { isLocal, send, requestHeader } from './net.js';

const CACHE_KEY = 'dayde…ache.v1';
const QUEUE_KEY = 'daydeck.queue.v1';
const IDS_KEY = 'daydeck.queue.ids.v1';
const MAX_CACHE_BYTES = 250_000; // per entry; larger payloads are not cached
const MAX_QUEUE = 500;
const GIVE_UP_MS = 3600_000; // a change Daydeck itself keeps failing on is dropped (and reported) after an hour

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // quota exceeded
  }
}

// ---------- GET cache ----------

export function cacheGet(url) {
  const cache = read(CACHE_KEY, {});
  return cache[url] || null;
}

export function saveCache(url, data) {
  let serialized;
  try {
    serialized = JSON.stringify(data);
  } catch {
    return;
  }
  if (serialized.length > MAX_CACHE_BYTES) return;
  const cache = read(CACHE_KEY, {});
  cache[url] = { ts: Date.now(), data };
  // Drop stale entries so the cache cannot grow unbounded.
  const weekAgo = Date.now() - 7 * 864e5;
  for (const k of Object.keys(cache)) if (cache[k].ts < weekAgo) delete cache[k];
  write(CACHE_KEY, cache);
}

/** All cached answers whose URL starts with `prefix` (newest first). */
export function cachedAnswers(prefix) {
  return Object.entries(read(CACHE_KEY, {}))
    .filter(([url]) => url.startsWith(prefix))
    .sort((a, b) => b[1].ts - a[1].ts)
    .map(([, v]) => v.data);
}

// ---------- mutation queue ----------

export function loadQueue() {
  return read(QUEUE_KEY, []);
}

/** Store the queue; when the browser's storage is full, old cached answers make room. */
function writeQueue(queue) {
  while (!write(QUEUE_KEY, queue)) {
    const cache = read(CACHE_KEY, {});
    const oldest = Object.keys(cache).sort((a, b) => cache[a].ts - cache[b].ts)[0];
    if (!oldest) return false;
    delete cache[oldest];
    write(CACHE_KEY, cache);
  }
  return true;
}

const NOTE_URL = /^\/api\/notes\/[^/?]+$/;
let sending = null; // id of the entry on its way to the server right now

/**
 * Keep a change for later. `at` = when the user made it (a request can hang
 * for a while before it fails). Returns the entry's id, or null when it could
 * not be stored. For something new that id stands in for the real one until
 * the change is sent (see resolvePath). `rid`: phone app only (lib/net.js).
 */
export function queueMutation(method, url, body, at = Date.now(), rid) {
  const queue = loadQueue();
  const last = queue.at(-1);
  let id;
  if (method === 'PATCH' && last?.method === 'PATCH' && last.url === url && NOTE_URL.test(url) && last.id !== sending) {
    // Typing in a note saves every moment: one entry with the latest text.
    last.body = { ...last.body, ...body };
    last.ts = at;
    delete last.rid; // no longer the request that was sent before
    id = last.id;
  } else {
    if (queue.length >= MAX_QUEUE) return null;
    id = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    queue.push({ id, method, url, body, ts: at, rid });
  }
  if (!writeQueue(queue)) return null;
  window.dispatchEvent(new CustomEvent('daydeck:queue'));
  return id;
}

function updateQueue(fn) {
  writeQueue(fn(loadQueue()));
  window.dispatchEvent(new CustomEvent('daydeck:queue'));
}

// ---------- stand-in ids ----------
// A note created offline is used (opened, edited, deleted) under its queue id;
// once it is sent, that id is translated to the one the server gave it.

/** The server's id for a stand-in id, or the same id when there is none (yet). */
export function resolveId(id) {
  return read(IDS_KEY, {})[id] ?? id;
}
export function resolvePath(url) {
  if (!url.includes('/tmp-')) return url;
  return url.replace(/\/(tmp-[\w-]+)/g, (_, id) => `/${resolveId(id)}`);
}
/** A timer started on a task that was itself added offline. */
export function resolveBody(body) {
  const id = body?.task_id;
  return typeof id === 'string' && id.startsWith('tmp-') ? { ...body, task_id: resolveId(id) } : body;
}
function rememberId(tmp, id) {
  const ids = Object.entries({ ...read(IDS_KEY, {}), [tmp]: id }).slice(-100);
  write(IDS_KEY, Object.fromEntries(ids));
}

// ---------- replay ----------

/**
 * What an answer says about a change: 'done', 'refused' (Daydeck said no),
 * 'error' (Daydeck failed on this one) or 'later' (not Daydeck answering: a
 * proxy while the server restarts, a login page).
 */
function verdict(method, res, isJson) {
  if (res.ok) return /text\/html/i.test(res.headers.get('content-type') || '') ? 'later' : 'done';
  if (res.status === 413) return 'refused'; // too large, also when a proxy says so
  if (!isJson) return 'later';
  if (res.status === 404 && method === 'DELETE') return 'done'; // already gone
  if (res.status === 500) return 'error';
  return res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429 ? 'refused' : 'later';
}

let replay = null;

/**
 * Send the queued changes in order. Everything stays queued while the server
 * can't be reached. Returns { synced, refused: [{ method, url, body, error }],
 * ids: { stand-in: real }, blocked } — blocked: still offline — and announces
 * the same as a daydeck:synced event when something was sent or refused.
 */
export function replayQueue() {
  replay ??= (async () => {
    // One tab at a time, so two open tabs don't both send the queue
    // (navigator.locks needs https or localhost).
    const out = navigator.locks ? await navigator.locks.request('daydeck-queue', sendQueue) : await sendQueue();
    if (out.synced || out.refused.length) window.dispatchEvent(new CustomEvent('daydeck:synced', { detail: out }));
    return out;
  })().finally(() => (replay = null));
  return replay;
}

async function sendQueue() {
  const out = { synced: 0, refused: [], ids: {}, blocked: false };
  const skipped = new Set(); // failed on the server: tried again next time
  try {
    // Read again every time: changes can be added while this runs.
    for (let m; (m = loadQueue().find((x) => !skipped.has(x.id))); ) {
      if ([...skipped].some((id) => m.url.includes(id) || m.body?.task_id === id)) {
        skipped.add(m.id); // about something that isn't created yet
        continue;
      }
      // Phone app: what the phone does itself needn't wait for the computer.
      if (out.blocked && !isLocal(m.url, m.method)) {
        skipped.add(m.id);
        continue;
      }
      sending = m.id;
      let res;
      try {
        res = await send(resolvePath(m.url), {
          method: m.method,
          headers: {
            ...CLIENT_HEADER,
            ...requestHeader(m.rid),
            // How long ago it was made: the server records start/stop times by it.
            'X-Daydeck-Queued-Ms': String(Math.max(0, Date.now() - m.ts)),
            ...(m.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: m.body !== undefined ? JSON.stringify(resolveBody(m.body)) : undefined,
        });
      } catch {
        out.blocked = true; // still offline — keep the rest of the queue
        if (!isLocal('/api/tasks')) break;
        skipped.add(m.id);
        continue;
      }
      const isJson = /json/i.test(res.headers.get('content-type') || '');
      const data = isJson ? await res.json().catch(() => null) : null;
      let result = verdict(m.method, res, isJson);
      if (result === 'later') {
        out.blocked = true;
        break;
      }
      if (result === 'error') {
        const since = m.failing_since ?? Date.now();
        if (Date.now() - since < GIVE_UP_MS) {
          skipped.add(m.id);
          updateQueue((q) => q.map((x) => (x.id === m.id ? { ...x, failing_since: since } : x)));
          continue;
        }
        result = 'refused';
      }
      if (result === 'done') {
        out.synced++;
        const id = data?.id ?? data?.running?.id; // something new, or a timer that was started
        if (m.method === 'POST' && id != null) {
          rememberId(m.id, id);
          out.ids[m.id] = id;
        }
      } else {
        out.refused.push({ method: m.method, url: m.url, body: m.body, error: data?.error || `HTTP ${res.status}` });
      }
      updateQueue((q) => q.filter((x) => x.id !== m.id));
    }
  } finally {
    sending = null;
  }
  return out;
}

export function queueSize() {
  return loadQueue().length;
}

/** Forget cached answers and queued writes (e.g. after a backup was restored: they belong to the old data). */
export function clearOfflineData() {
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(QUEUE_KEY);
    localStorage.removeItem(IDS_KEY);
  } catch {
    /* ignore */
  }
}
