import { cacheGet, saveCache, queueMutation } from './offline.js';

// Sync-trigger endpoints (server-side ICS/course fetches) make no sense
// queued offline — the server itself needs internet for those.
const NO_QUEUE = /\/sync(\/|$)/;

// After a successful write: lets parts of the app that show a summary (the
// sidebar/tab badges) refresh without knowing which page made the change.
function changed(method, path) {
  try {
    window.dispatchEvent(new CustomEvent('daydeck:changed', { detail: { method, path } }));
  } catch {
    /* ignore */
  }
}

async function req(path, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase();
  const hasBody = opts.body !== undefined;
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: hasBody ? { 'Content-Type': 'application/json', ...(opts.headers || {}) } : opts.headers || {},
      body: hasBody ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    // No connection to the server (network failure, not an HTTP error).
    if (method === 'GET') {
      const cached = cacheGet(path);
      if (cached) return cached.data; // serve last-known data while offline
      throw new Error('Offline');
    }
    // Queue writes and replay them when the connection returns.
    if (!NO_QUEUE.test(path) && queueMutation(method, path, hasBody ? opts.body : undefined))
      return { queued: true };
    throw writeError(method, new Error('Offline'));
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw writeError(method, new Error(data.error || `HTTP ${res.status}`));
  }
  if (method !== 'GET') changed(method, path);
  if (res.status === 204) return null;
  const data = await res.json();
  if (method === 'GET') saveCache(path, data);
  return data;
}

export const api = {
  get: (p) => req(p),
  post: (p, body) => req(p, { method: 'POST', body: body ?? {} }),
  put: (p, body) => req(p, { method: 'PUT', body: body ?? {} }),
  patch: (p, body) => req(p, { method: 'PATCH', body: body ?? {} }),
  del: (p) => req(p, { method: 'DELETE' }),
};

// A failed write that no page handles is shown as a notice by
// components/ToastHost.svelte (it looks for this flag).
function writeError(method, err) {
  if (method !== 'GET') err.apiWrite = true;
  return err;
}
