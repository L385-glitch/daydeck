import { tr } from '../i18n/index.js';
import { cacheGet, saveCache, queueMutation, queueSize, replayQueue, resolvePath, resolveBody } from './offline.js';
import { overlay } from './offlineView.js';
import { CLIENT_HEADER } from './client.js';
import { isLocal, keepAnswer, send, requestId, requestHeader } from './net.js';

// Sync-trigger endpoints (server-side ICS/course fetches) make no sense
// queued offline — the server itself needs internet for those.
const NO_QUEUE = /\/sync(\/|$)|\/quests\/pomodoro$/;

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
  const at = Date.now();
  const canQueue = method !== 'GET' && !NO_QUEUE.test(path);
  const rid = canQueue ? requestId() : undefined;
  // Queue a write; replayed when the connection returns. queued_id stands in
  // for the id of something new until then.
  const queue = () => {
    const id = queueMutation(method, path, hasBody ? opts.body : undefined, at, rid);
    if (!id) throw writeError(method, new Error(tr('Offline')));
    return { queued: true, queued_id: id };
  };
  // Changes made offline go first, so the order stays right.
  if (canQueue && !isLocal(path, method) && queueSize() && (await replayQueue()).blocked) return queue();
  path = resolvePath(path);
  let res;
  try {
    res = await send(path, {
      method,
      headers: { ...CLIENT_HEADER, ...requestHeader(rid), ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
      body: hasBody ? JSON.stringify(resolveBody(opts.body)) : undefined,
    });
  } catch {
    // No connection to the server (network failure, not an HTTP error).
    if (method === 'GET') {
      const cached = cacheGet(path);
      if (cached) return overlay(path, cached.data); // last-known data while offline
      throw new Error(tr('Offline'));
    }
    if (canQueue) return queue();
    throw writeError(method, new Error(tr('Offline')));
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw writeError(method, new Error(data.error || tr('HTTP {status}', { status: res.status })));
  }
  if (method !== 'GET') changed(method, path);
  if (res.status === 204) return null;
  const data = await res.json();
  if (method !== 'GET') return data;
  if (keepAnswer(path)) saveCache(path, data);
  return overlay(path, data);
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
