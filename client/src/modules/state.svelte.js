// Which modules are switched on (server: GET/PUT /api/modules), as reactive
// state. Seeded from the last known answer (api.js caches GETs), so the app
// starts with the right tabs and also works offline. Without any answer yet
// everything counts as on, which is how Daydeck behaved before modules.
//
// Deliberately imports nothing from ./index.js (which pulls in every page), so
// any component can use it without a circular import.
import { api } from '../lib/api.js';
import { cacheGet, saveCache } from '../lib/offline.js';
import { browserLanguage, lang, useLanguage } from '../i18n/index.js';

const cached = cacheGet('/api/modules')?.data || null;

export const moduleState = $state({
  list: cached?.modules || null, // [{ id, core, enabled }] or null = unknown
  setupDone: cached ? !!cached.setup_done : true,
  loaded: false, // true once the server answered (or the request failed)
});

function apply(s) {
  if (!s || !Array.isArray(s.modules)) return;
  moduleState.list = s.modules;
  moduleState.setupDone = !!s.setup_done;
}

// Modules only the user switches on (server: `optIn`). Without an answer that
// lists them — first start, or a cached answer from before they existed — they
// count as off, so an update never flashes a new tab. (None right now: Quests
// was the only one and became core.)
const OPT_IN = new Set([]);

/** Is the module switched on? Unknown ids and "no answer yet" count as on (opt-in modules: off). */
export function isEnabled(id) {
  const m = moduleState.list?.find((x) => x.id === id);
  return m ? m.enabled : !OPT_IN.has(id);
}

export async function loadModules({ language = true } = {}) {
  try {
    const s = await api.get('/api/modules');
    apply(s);
    if (language) useLanguage(s?.language);
    // A new install starts in the computer's language (the first screen can change it).
    if (s && !s.setup_done && s.language === null && browserLanguage && browserLanguage !== lang) await saveLanguage(browserLanguage);
  } catch {
    /* offline and nothing cached: keep everything on */
  } finally {
    moduleState.loaded = true;
  }
}

/** Change the language, for every device. Not while offline: the server has to know it. */
export async function saveLanguage(id) {
  const res = await api.put('/api/language', { language: id });
  if (!res || res.queued) return;
  saveCache('/api/modules', res);
  useLanguage(id);
}

/** Save the set of enabled module ids (core modules are kept by the server). */
export async function saveModules(enabledIds, { setupDone = false } = {}) {
  const body = { enabled: enabledIds, ...(setupDone ? { setup_done: true } : {}) };
  const res = await api.put('/api/modules', body);
  if (res?.queued) {
    // Offline: the write is queued; show the choice right away.
    moduleState.list = (moduleState.list || []).map((m) => ({ ...m, enabled: m.core || enabledIds.includes(m.id) }));
    if (setupDone) moduleState.setupDone = true;
  } else {
    apply(res);
    saveCache('/api/modules', res); // so the next (possibly offline) start knows too
  }
}
