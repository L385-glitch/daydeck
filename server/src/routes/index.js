import { initModules, registerModuleRoutes } from '../modules/index.js';

async function registerRoutes(app) {
  // Decide which modules are on before anything else touches the settings
  // table (the "existing install?" check looks at it).
  initModules();

  // Cheap reachability probe for the client's online/offline dot.
  app.get('/api/ping', (req, reply) => reply.send({ ok: true, ts: Date.now() }));

  // Shell routes (not part of any module): app info, modules, notification settings.
  const [settings, modules, notifications, backup] = await Promise.all([
    import('./settings.js'),
    import('./modules.js'),
    import('./notifications.js'),
    import('./backup.js'),
  ]);
  await app.register(settings.default);
  await app.register(modules.default);
  await app.register(notifications.default);
  await app.register(backup.default);

  await registerModuleRoutes(app);
}

export default registerRoutes;
