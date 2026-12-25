// Today is the shell: Shell.svelte renders pages/Today.svelte itself. (Today
// reads the widget registry, which is built from these modules, so referencing
// the page here would be a circular import.)
import { tr } from '../../i18n/index.js';
export default {
  id: 'today',
  core: true,
  description: tr('Your day at a glance: schedule, tasks, routines and more as widgets.'),
  nav: { label: tr('Today'), icon: 'today' },
};
