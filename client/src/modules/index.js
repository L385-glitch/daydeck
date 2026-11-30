// Client module registry (ROADMAP.md, Phase 1). Ids match server/src/modules.
// A module contributes:
//   nav      { label, icon } — its tab
//   page     the page component (Today is rendered by the shell itself)
//   widgets  { id: def } — its Today widgets
//
//   core     true = always on
//   description  one line for Settings and the first-launch screen
//
// Which modules are on lives in ./state.svelte.js (from the server).
import today from './today/index.js';
import calendar from './calendar/index.js';
import tasks from './tasks/index.js';
import routines from './routines/index.js';
import work from './work/index.js';
import study from './study/index.js';
import health from './health/index.js';
import notes from './notes/index.js';
import quests from './quests/index.js';
import { isEnabled } from './state.svelte.js';

// Default tab order.
export const MODULES = [today, calendar, tasks, routines, work, study, health, notes, quests];

/** Modules that are switched on (reactive when read inside $derived/markup). */
export function enabledModules() {
  return MODULES.filter((m) => isEnabled(m.id));
}

export const OPTIONAL_MODULES = MODULES.filter((m) => !m.core);
export const CORE_MODULES = MODULES.filter((m) => m.core);
