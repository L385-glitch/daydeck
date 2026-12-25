import { tr } from '../../i18n/index.js';
import Quests from '../../pages/Quests.svelte';

// Quests (ROADMAP.md, Phase 4). Core (always on) since 2026-12-09.
export default {
  id: 'quests',
  core: true,
  description: tr('What you work towards for a few weeks, with its tasks, a timer and a weekly review.'),
  nav: { label: tr('Quests'), icon: 'quests' },
  page: Quests,
};
