import { watchChanges } from '../changes.js';
import { initModules, registerModuleRoutes } from '../modules/index.js';
import { translateErrors } from '../i18n.js';

async function registerRoutes(app) {
  // Decide which modules are on before anything else touches the settings
  // table (the "existing install?" check looks at it).
  initModules();

  // Cheap reachability probe for the client's online/offline dot.
  app.get('/api/ping', (req, reply) => reply.send({ ok: true, ts: Date.now() }));

  // Which changes came from other devices (before the routes: it watches them).
  watchChanges(app);

  // Error messages in the chosen language.
  app.addHook?.('preSerialization', translateErrors);

  // Shell routes (not part of any module): app info, modules, notification settings, feedback.
  const [settings, modules, notifications, backup, feedback] = await Promise.all([
    import('./settings.js'),
    import('./modules.js'),
    import('./notifications.js'),
    import('./backup.js'),
    import('./feedback.js'),
  ]);
  await app.register(settings.default);
  await app.register(modules.default);
  await app.register(notifications.default);
  await app.register(backup.default);
  await app.register(feedback.default);

  await registerModuleRoutes(app);
}

export default registerRoutes;
