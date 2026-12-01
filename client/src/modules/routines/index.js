import Routines from '../../pages/Routines.svelte';
import RoutinesWidget from '../../components/widgets/RoutinesWidget.svelte';

export default {
  id: 'routines',
  core: true,
  description: 'Daily and weekly habits you tick off.',
  nav: { label: 'Routines', icon: 'routines' },
  page: Routines,
  widgets: {
    routines: {
      title: 'Routines',
      icon: 'routines',
      component: RoutinesWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/routines?manage=1', label: 'Manage →' },
    },
  },
};
