// Module registry (ROADMAP.md, Phase 1).
//
// Every module is always installed and all its migrations always run (they
// still live in db.js). "Enabled" only controls the module's tab, Today
// widgets, API routes and background jobs/notifications — it never creates or
// deletes data, so switching a module off and on again restores everything.
//
// A module contributes:
//   id             stable id, shared with the client registry
//   core           true = always on, can't be switched off
//   routes         [() => import(plugin)] Fastify plugins; answer 404 while disabled
//   jobs           [fn] background pollers, started once when the module is first
//                  enabled (jobs of optional modules must check isModuleEnabled()
//                  on every tick, since a started interval keeps running)
//   notifications  fn(ctx) → due reminder items, collected by notify.js
//   optIn          true = only ever switched on by the user (Settings or the
//                  first-launch screen), never by the "existing install" rule or
//                  the "no setting = everything on" fallback. For modules added
//                  after installs already exist, so an update doesn't show a new tab.
import { db, setting, setSetting } from '../db.js';
import { language } from '../i18n.js';
import today from './today/index.js';
import calendar from './calendar/index.js';
import tasks from './tasks/index.js';
import routines from './routines/index.js';
import notes from './notes/index.js';
import study from './study/index.js';
import work from './work/index.js';
import quests from './quests/index.js';

// Registration order matches the old routes/index.js.
export const MODULES = [calendar, tasks, routines, notes, study, today, work, quests];
const BY_ID = new Map(MODULES.map((m) => [m.id, m]));
const CORE_IDS = MODULES.filter((m) => m.core).map((m) => m.id);
// Modules that "everything on" means: all but the opt-in ones.
const LEGACY_IDS = MODULES.filter((m) => !m.optIn).map((m) => m.id);

const ENABLED_KEY = 'enabled_modules'; // JSON array of module ids
const SETUP_KEY = 'setup_done'; // '1' once the first-launch screen was completed (or skipped)

const AUTO_SETTINGS = ['study_program', 'work_ledger_start', 'calendar_version'];

/**
 * True when the DB already holds the user's own data or configuration, i.e.
 * this is an existing install being updated rather than a brand-new one.
 * (Roadmap courses are seeded by db.js on every start, so they don't count.)
 */
export function hasExistingData() {
  const tables = ['tasks', 'routines', 'notes', 'calendars', 'events', 'study_items', 'work_blocks'];
  for (const t of tables) {
    if (db.prepare(`SELECT 1 AS x FROM ${t} LIMIT 1`).get()) return true;
  }
  if (db.prepare("SELECT 1 AS x FROM courses WHERE source != 'roadmap' LIMIT 1").get()) return true;
  // Settings Daydeck writes by itself on first start don't count as user data.
  const own = AUTO_SETTINGS.map(() => '?').join(', ');
  if (db.prepare(`SELECT 1 AS x FROM settings WHERE key NOT IN (${own}) LIMIT 1`).get(...AUTO_SETTINGS)) return true;
  return false;
}

/**
 * Modules a brand-new install starts with: core only. Optional modules (Work,
 * Notes, Quests, …) are picked on the first-launch screen or in Settings.
 */
export function defaultModulesForNewInstall() {
  return CORE_IDS;
}

/**
 * One-time migration, run at boot before anything writes settings:
 *  - existing install (has data, no setting yet) → every module on, no setup screen,
 *    so an update looks exactly like before;
 *  - fresh install → the new-install defaults, and the first-launch screen is shown.
 * Idempotent: does nothing once `enabled_modules` exists.
 */
export function initModules() {
  if (setting(ENABLED_KEY) !== null) return;
  if (hasExistingData()) {
    setSetting(ENABLED_KEY, JSON.stringify(LEGACY_IDS));
    setSetting(SETUP_KEY, '1');
    console.log('[modules] existing install: all modules enabled (opt-in ones stay off)');
  } else {
    setSetting(ENABLED_KEY, JSON.stringify(defaultModulesForNewInstall()));
    console.log('[modules] new install: first-launch setup pending');
  }
}

function storedIds() {
  try {
    const ids = JSON.parse(setting(ENABLED_KEY) || 'null');
    if (Array.isArray(ids)) return ids;
  } catch {
    /* malformed → treat as "everything on" below */
  }
  return null;
}

export function isModuleEnabled(id) {
  const m = BY_ID.get(id);
  if (!m) return false;
  if (m.core) return true;
  const ids = storedIds();
  if (ids === null) return !m.optIn; // no/malformed setting = everything on (old behaviour)
  return ids.includes(id);
}

/** Modules that are switched on, in registry order. */
export function enabledModules() {
  return MODULES.filter((m) => isModuleEnabled(m.id));
}

export function setupDone() {
  return setting(SETUP_KEY) === '1';
}

/** State for the client: every module with its enabled flag, plus the setup flag and the language. */
export function modulesState() {
  return {
    modules: MODULES.map((m) => ({ id: m.id, core: !!m.core, enabled: isModuleEnabled(m.id) })),
    setup_done: setupDone(),
    language: language(),
  };
}

/**
 * Save which modules are on. Unknown ids are ignored, core modules are always
 * kept.
 */
export function setEnabledModules(ids, { markSetupDone = false } = {}) {
  const wanted = new Set((Array.isArray(ids) ? ids : []).map(String).filter((id) => BY_ID.has(id)));
  for (const id of CORE_IDS) wanted.add(id);
  const list = MODULES.map((m) => m.id).filter((id) => wanted.has(id));
  setSetting(ENABLED_KEY, JSON.stringify(list));
  if (markSetupDone) setSetting(SETUP_KEY, '1');
  modulesChanged();
  return modulesState();
}
/** The setting changed, here or on a phone (phone/sync.js): newly enabled modules get their jobs started. */
export function modulesChanged() {
  if (jobsStarted) startModuleJobs();
}

/** Fastify onRequest hook: a disabled module's routes answer 404. */
export function moduleGate(id) {
  return async (req, reply) => {
    if (!isModuleEnabled(id)) return reply.code(404).send({ error: 'not found' });
  };
}

/**
 * Register every module's routes. All routes are always registered (so a
 * module can be switched on without a restart); each module sits in its own
 * Fastify scope whose gate hook 404s while the module is disabled.
 */
export async function registerModuleRoutes(app) {
  for (const m of MODULES) {
    const plugins = [];
    for (const load of m.routes || []) plugins.push((await load()).default);
    await app.register(async (scope) => {
      scope.addHook('onRequest', moduleGate(m.id));
      for (const plugin of plugins) await scope.register(plugin);
    });
  }
}

// ---------- background jobs ----------
const started = new Set();
let jobsStarted = false;

/** Start the jobs of every enabled module that isn't running yet. */
export function startModuleJobs() {
  jobsStarted = true;
  for (const m of enabledModules()) {
    if (started.has(m.id)) continue;
    started.add(m.id);
    for (const job of m.jobs || []) job();
  }
}

/** Due reminders from every enabled module (notification hook). */
export function collectModuleNotifications(ctx) {
  return enabledModules().flatMap((m) => (m.notifications ? m.notifications(ctx) : []));
}
