import { modulesState, setEnabledModules } from '../modules/index.js';

// Which sections (modules) are switched on. Shell route: never gated.
export default async function (app) {
  app.get('/api/modules', () => modulesState());

  // Body: { enabled: [module ids], setup_done?: true }
  app.put('/api/modules', (req, reply) => {
    const body = req.body || {};
    if (!Array.isArray(body.enabled)) return reply.code(400).send({ error: '`enabled` must be a list of module ids' });
    return setEnabledModules(body.enabled, { markSetupDone: body.setup_done === true });
  });
}
