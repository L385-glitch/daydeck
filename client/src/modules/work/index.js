import { tr } from '../../i18n/index.js';
import Work from '../../pages/Work.svelte';
import WorkWidget from '../../components/widgets/WorkWidget.svelte';

export default {
  id: 'work',
  core: false,
  description: tr('Time tracking against a weekly hours target.'),
  nav: { label: tr('Work'), icon: 'work' },
  page: Work,
  widgets: {
    work: {
      title: tr('Work'),
      icon: 'work',
      component: WorkWidget,
      default: { w: 4, h: 3 },
      action: { href: '#/work', label: tr('Work →') },
    },
  },
};
