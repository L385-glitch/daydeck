import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startNotifyPoller } from './notify.js';
import registerRoutes from './routes/index.js';
import { startModuleJobs } from './modules/index.js';
import { startFeedbackPoller } from './feedback.js';
import { lastLetters, startPhoneLink, stopPhoneLink } from './phone/link.js';
import { db } from './db.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const app = Fastify({
  forceCloseConnections: true, // on shutdown: browsers keep connections open
  logger: { level: process.env.LOG_LEVEL || 'info' },
});
app.setErrorHandler((err, req, reply) => {
  req.log.error(err);
  reply.code(err.statusCode || 500).send({ error: err.message || 'Server error' });
});

await app.register(registerRoutes);

// Serve the built frontend if present (Docker / local prod); in dev Vite serves it
const PUBLIC_DIR = process.env.PUBLIC_DIR
  ? path.resolve(process.env.PUBLIC_DIR)
  : fileURLToPath(new URL('../../client/dist/', import.meta.url));

const hasClient = fs.existsSync(path.join(PUBLIC_DIR, 'index.html'));
if (hasClient) {
  // Hashed files (/assets/) are content-addressed → cache forever. The others
  // keep their name (icons, manifest, sw.js): the browser asks whether they
  // changed. index.html is served separately (below), also with no-cache.
  await app.register(fastifyStatic, {
    root: PUBLIC_DIR,
    index: false,
    cacheControl: false,
    setHeaders: (reply, file) => {
      const hashed = path.relative(PUBLIC_DIR, file).startsWith(`assets${path.sep}`);
      reply.header('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  const sendIndex = (reply) =>
    reply
      .type('text/html')
      .header('Cache-Control', 'no-cache')
      .send(fs.readFileSync(path.join(PUBLIC_DIR, 'index.html')));
  app.get('/', (req, reply) => sendIndex(reply));
  app.setNotFoundHandler((req, reply) => {
    if (req.url.split('?')[0].startsWith('/api/')) {
      return reply.code(404).send({ error: 'not found' });
    }
    return sendIndex(reply);
  });
} else {
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not found' }));
  console.log('[server] client build not found — serve it via Vite dev (npm run dev:client)');
}

startModuleJobs(); // e.g. calendar polling
startNotifyPoller();
startFeedbackPoller(); // only when a feedback relay is configured

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`[server] Daydeck running on http://${HOST}:${PORT}`);
  startPhoneLink(app); // test version, off unless DAYDECK_PHONE=1
} catch (e) {
  app.log.error(e);
  process.exit(1);
}

// `docker stop` sends SIGTERM: finish the requests that are running, close the
// database and go, instead of being killed after 10 seconds. (In the desktop
// app the server runs inside Electron, which handles quitting itself.)
if (!process.versions.electron) {
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      setTimeout(() => process.exit(0), 4000).unref();
      await lastLetters();
      stopPhoneLink();
      await app.close().catch(() => {});
      db.close();
      process.exit(0);
    });
  }
}
