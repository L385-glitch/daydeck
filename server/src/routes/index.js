async function registerRoutes(app) {
  const [settings, tasks, shopping, routines, notes, study, projects, health] = await Promise.all([
    import('./settings.js'),
    import('./tasks.js'),
    import('./shopping.js'),
    import('./routines.js'),
    import('./notes.js'),
    import('./study.js'),
    import('./projects.js'),
    import('./health.js'),
  ]);
  await app.register(settings.default);
  await app.register(tasks.default);
  await app.register(shopping.default);
  await app.register(routines.default);
  await app.register(notes.default);
  await app.register(study.default);
  await app.register(projects.default);
  await app.register(health.default);
}

export default registerRoutes;
