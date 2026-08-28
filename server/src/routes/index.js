async function registerRoutes(app) {
  const [settings, tasks, shopping, routines, notes, study, health, weather, cookbook, notifications] =
    await Promise.all([
      import('./settings.js'),
      import('./tasks.js'),
      import('./shopping.js'),
      import('./routines.js'),
      import('./notes.js'),
      import('./study.js'),
      import('./health.js'),
      import('./weather.js'),
      import('./cookbook.js'),
      import('./notifications.js'),
    ]);
  await app.register(settings.default);
  await app.register(tasks.default);
  await app.register(shopping.default);
  await app.register(routines.default);
  await app.register(notes.default);
  await app.register(study.default);
  await app.register(health.default);
  await app.register(weather.default);
  await app.register(cookbook.default);
  await app.register(notifications.default);
}

export default registerRoutes;
