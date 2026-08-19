import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensurePin, verifyToken } from './auth.js';
import { startPoller } from './ics.js';
import registerRoutes from './routes/index.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL || 'info' },
});
app.setErrorHandler((err, req, reply) => {
  req.log.error(err);
  reply.code(err.statusCode || 500).send({ error: err.message || 'Server error' });
});

await app.register(fastifyCookie);
await app.register(registerRoutes);

// Auth gate: every /api/* request (except health + login) needs a valid session
app.addHook('onRequest', async (req, reply) => {
  if (!req.url.split('?')[0].startsWith('/api/')) return;
  if (req.url.split('?')[0] === '/api/health') return;
  if (req.url.split('?')[0] === '/api/login' && req.method === 'POST') return;
  if (!verifyToken(req.cookies?.dash_session)) {
    await reply.code(401).send({ error: 'unauthorized' });
  }
});

ensurePin();

// Serve the built frontend if present (Docker / local prod); in dev Vite serves it
const PUBLIC_DIR = process.env.PUBLIC_DIR
  ? path.resolve(process.env.PUBLIC_DIR)
  : fileURLToPath(new URL('../../client/dist/', import.meta.url));

const hasClient = fs.existsSync(path.join(PUBLIC_DIR, 'index.html'));
if (hasClient) {
  await app.register(fastifyStatic, { root: PUBLIC_DIR, index: false });
  app.get('/', (req, reply) =>
    reply.type('text/html').send(fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'))),
  );
  app.setNotFoundHandler((req, reply) => {
    if (req.url.split('?')[0].startsWith('/api/')) {
      return reply.code(404).send({ error: 'not found' });
    }
    return reply.type('text/html').send(fs.readFileSync(path.join(PUBLIC_DIR, 'index.html')));
  });
} else {
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not found' }));
  console.log('[server] client build not found — serve it via Vite dev (npm run dev:client)');
}

startPoller();

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`[server] Daydeck running on http://${HOST}:${PORT}`);
} catch (e) {
  app.log.error(e);
  process.exit(1);
}
