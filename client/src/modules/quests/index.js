import Quests from '../../pages/Quests.svelte';
import QuestsWidget from '../../components/widgets/QuestsWidget.svelte';
import NextUpWidget from '../../components/widgets/NextUpWidget.svelte';

// Quests (ROADMAP.md, Phase 4). Opt-in: see OPT_IN in ../state.svelte.js.
export default {
  id: 'quests',
  core: false,
  description: 'Goals that group your tasks, with a timer, a week plan, a time log and a weekly review.',
  nav: { label: 'Quests', icon: 'quests' },
  page: Quests,
  widgets: {
    quests: {
      title: 'Quests',
      icon: 'quests',
      component: QuestsWidget,
      default: { w: 4, h: 4 },
      action: { href: '#/quests', label: 'Quests →' },
    },
    nextup: {
      title: 'Next up',
      icon: 'target',
      component: NextUpWidget,
      default: { w: 4, h: 4 },
      action: { href: '#/quests/direction', label: 'Direction →' },
    },
  },
};
