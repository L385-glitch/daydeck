import { registerModuleRoutes } from '../modules/index.js';

async function registerRoutes(app) {
  // Cheap reachability probe for the client's online/offline dot.
  app.get('/api/ping', (req, reply) => reply.send({ ok: true, ts: Date.now() }));

  // Shell routes (not part of any module): app info, notification settings.
  const [settings, notifications] = await Promise.all([import('./settings.js'), import('./notifications.js')]);
  await app.register(settings.default);
  await app.register(notifications.default);

  await registerModuleRoutes(app);
}

export default registerRoutes;
