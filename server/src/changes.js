// "Something changed on another device": a counter of the writes that came in
// through the API, per client (each open Daydeck sends its own id along,
// client/src/lib/refresh.js). A page asks for the changes made by others and
// reloads its lists when that number moves. In memory only: after a restart
// the run id is new and every open page reloads once.
import crypto from 'node:crypto';

const run = crypto.randomBytes(4).toString('hex');
const MAX_CLIENTS = 200;
let total = 0;
const byClient = new Map();
const listeners = new Set();

/** fn(client) after every change; client = who made it, if known. */
export const onChange = (fn) => listeners.add(fn);

// How soon open pages should ask again, in ms. The phone link shortens it while a
// phone is connected, so what's ticked off there shows here right away.
let askAgain = () => undefined;
export const setAskAgain = (fn) => (askAgain = fn);

/** Data changed; client = who did it (its own page already shows it), if anyone. */
export function noteChange(client = '') {
  total++;
  for (const fn of listeners) fn(client);
  if (!client) return;
  const n = (byClient.get(client) || 0) + 1;
  byClient.delete(client); // keeps the map in "last seen" order
  byClient.set(client, n);
  if (byClient.size > MAX_CLIENTS) byClient.delete(byClient.keys().next().value);
}

/** Moves whenever someone other than `client` changed something. */
export const changesByOthers = (client = '') => `${run}:${total - (byClient.get(client) || 0)}`;

export const clientOf = (req) => String(req.headers['x-daydeck-client'] || '').slice(0, 40);

// Writes that change nothing another page shows (or that pages do on opening).
const QUIET = /^\/api\/(feedback|notifications|backup|phone|today\/layout)|\/(sync|refresh)(\/|$)/;

export function watchChanges(app) {
  app.addHook('onResponse', (req, reply, done) => {
    const path = req.url.split('?')[0];
    if (req.method !== 'GET' && req.method !== 'HEAD' && reply.statusCode < 300 && path.startsWith('/api/') && !QUIET.test(path)) {
      noteChange(clientOf(req));
    }
    done();
  });
  app.get('/api/changes', (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { changes: changesByOthers(clientOf(req)), again: askAgain(clientOf(req)) };
  });
}
