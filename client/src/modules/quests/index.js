import Quests from '../../pages/Quests.svelte';

// Quests (ROADMAP.md, Phase 4). Core (always on) since 2026-12-09.
export default {
  id: 'quests',
  core: true,
  description: 'From your 5-year vision down to today: areas, goals and quests, with a focus timer, planned focus time, a time log and a weekly review.',
  nav: { label: 'Quests', icon: 'quests' },
  page: Quests,
};
