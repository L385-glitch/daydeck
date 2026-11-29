// Module registry (ROADMAP.md, Phase 1).
//
// Every module is always installed and all its migrations always run (they
// still live in db.js). A module contributes:
//   id             stable id, shared with the client registry
//   core           true = can't be switched off
//   routes         [() => import(plugin)] Fastify plugins, registered in order
//   jobs           [fn] background pollers, started once at boot
//   notifications  fn(ctx) → due reminder items, collected by notify.js
//
// PR 1 of Phase 1 is a pure refactor: every module is enabled. The
// `enabled_modules` setting and toggles come in PR 2.
import today from './today/index.js';
import calendar from './calendar/index.js';
import tasks from './tasks/index.js';
import routines from './routines/index.js';
import notes from './notes/index.js';
import study from './study/index.js';
import health from './health/index.js';
import work from './work/index.js';

// Registration order matches the old routes/index.js.
export const MODULES = [calendar, tasks, routines, notes, study, health, today, work];

/** Modules that are switched on. Everything, for now. */
export function enabledModules() {
  return MODULES;
}

/** Register every enabled module's routes. */
export async function registerModuleRoutes(app) {
  for (const m of enabledModules()) {
    for (const load of m.routes || []) {
      const plugin = await load();
      await app.register(plugin.default);
    }
  }
}

/** Start every enabled module's background jobs. */
export function startModuleJobs() {
  for (const m of enabledModules()) for (const job of m.jobs || []) job();
}

/** Due reminders from every enabled module (notification hook). */
export function collectModuleNotifications(ctx) {
  return enabledModules().flatMap((m) => (m.notifications ? m.notifications(ctx) : []));
}
