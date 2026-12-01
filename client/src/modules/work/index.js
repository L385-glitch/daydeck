import Work from '../../pages/Work.svelte';
import WorkWidget from '../../components/widgets/WorkWidget.svelte';

export default {
  id: 'work',
  core: false,
  description: 'Time tracking against a weekly hours target.',
  nav: { label: 'Work', icon: 'work' },
  page: Work,
  widgets: {
    work: {
      title: 'Work',
      icon: 'work',
      component: WorkWidget,
      default: { w: 4, h: 3 },
      action: { href: '#/work', label: 'Work →' },
    },
  },
};
