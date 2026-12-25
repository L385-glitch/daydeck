import { modulesState, setEnabledModules } from '../modules/index.js';
import { setLanguage } from '../i18n.js';

// Which sections (modules) are switched on. Shell route: never gated.
export default async function (app) {
  app.get('/api/modules', () => modulesState());

  // Body: { enabled: [module ids], setup_done?: true }
  app.put('/api/modules', (req, reply) => {
    const body = req.body || {};
    if (!Array.isArray(body.enabled)) return reply.code(400).send({ error: '`enabled` must be a list of module ids' });
    return setEnabledModules(body.enabled, { markSetupDone: body.setup_done === true });
  });

  // Body: { language: 'en' | 'de' }
  app.put('/api/language', (req, reply) => {
    if (!setLanguage(req.body?.language)) return reply.code(400).send({ error: 'unknown language' });
    return modulesState();
  });
}
