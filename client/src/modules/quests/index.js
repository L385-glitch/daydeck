import Quests from '../../pages/Quests.svelte';

// Quests (ROADMAP.md, Phase 4). Opt-in: see OPT_IN in ../state.svelte.js.
export default {
  id: 'quests',
  core: false,
  description: 'Goals that group your tasks, with a timer, a week plan, a time log and a weekly review.',
  nav: { label: 'Quests', icon: 'quests' },
  page: Quests,
  widgets: {},
};
