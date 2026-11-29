// Offline resilience: last-known GET responses + a queue of mutations that
// failed because the server was unreachable. localStorage-backed so reloads and
// tab restarts keep the queue. Replay is ordered (last-write-wins); mutations
// are personal-app operations where an ordered replay is good enough.

const CACHE_KEY = 'dayde…ache.v1';
const QUEUE_KEY = 'daydeck.queue.v1';
const MAX_CACHE_BYTES = 250_000; // per entry; larger payloads are not cached
const MAX_QUEUE = 500;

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

// ---------- mutation queue ----------

export function loadQueue() {
  return read(QUEUE_KEY, []);
}

export function queueMutation(method, url, body) {
  const queue = loadQueue();
  if (queue.length >= MAX_QUEUE) return false;
  queue.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, method, url, body, ts: Date.now() });
  write(QUEUE_KEY, queue);
  window.dispatchEvent(new CustomEvent('daydeck:queue'));
  return true;
}

function removeQueued(id) {
  const queue = loadQueue().filter((m) => m.id !== id);
  write(QUEUE_KEY, queue);
}

let replaying = false;

/**
 * Replay queued mutations in order. Stops on the first network failure
 * (still offline). Server errors (4xx/5xx) drop the entry — a fixable
 * response means the request reached the server. Returns { synced, failed }.
 */
export async function replayQueue() {
  if (replaying) return { synced: 0, failed: 0 };
  replaying = true;
  let synced = 0;
  let failed = 0;
  try {
    for (const m of loadQueue()) {
      let res;
      try {
        res = await fetch(m.url, {
          method: m.method,
          headers: m.body !== undefined ? { 'Content-Type': 'application/json' } : {},
          body: m.body !== undefined ? JSON.stringify(m.body) : undefined,
        });
      } catch {
        break; // still offline — keep the rest of the queue
      }
      removeQueued(m.id);
      if (res.ok) synced++;
      else failed++;
      window.dispatchEvent(new CustomEvent('daydeck:queue'));
    }
  } finally {
    replaying = false;
  }
  return { synced, failed };
}

export function queueSize() {
  return loadQueue().length;
}

/** Forget cached answers and queued writes (e.g. after a backup was restored: they belong to the old data). */
export function clearOfflineData() {
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(QUEUE_KEY);
  } catch {
    /* ignore */
  }
}
