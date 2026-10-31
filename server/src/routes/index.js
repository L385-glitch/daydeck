async function registerRoutes(app) {
  // Cheap reachability probe for the client's online/offline dot.
  app.get('/api/ping', (req, reply) => reply.send({ ok: true, ts: Date.now() }));

  const [settings, tasks, routines, notes, study, health, weather, notifications, work] =
    await Promise.all([
      import('./settings.js'),
      import('./tasks.js'),
      import('./routines.js'),
      import('./notes.js'),
      import('./study.js'),
      import('./health.js'),
      import('./weather.js'),
      import('./notifications.js'),
      import('./work.js'),
    ]);
  await app.register(settings.default);
  await app.register(tasks.default);
  await app.register(routines.default);
  await app.register(notes.default);
  await app.register(study.default);
  await app.register(health.default);
  await app.register(weather.default);
  await app.register(notifications.default);
  await app.register(work.default);
}

export default registerRoutes;
