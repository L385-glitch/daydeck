// Client module registry (ROADMAP.md, Phase 1). Ids match server/src/modules.
// A module contributes:
//   nav      { label, icon } — its tab
//   page     the page component (Today is rendered by the shell itself)
//   widgets  { id: def } — its Today widgets
//
// PR 1 is a pure refactor: every module is enabled. Toggles come in PR 2.
import today from './today/index.js';
import calendar from './calendar/index.js';
import tasks from './tasks/index.js';
import routines from './routines/index.js';
import work from './work/index.js';
import study from './study/index.js';
import health from './health/index.js';
import notes from './notes/index.js';

// Default tab order.
export const MODULES = [today, calendar, tasks, routines, work, study, health, notes];

/** Modules that are switched on. Everything, for now. */
export function enabledModules() {
  return MODULES;
}
