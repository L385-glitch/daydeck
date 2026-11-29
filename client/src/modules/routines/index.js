import Routines from '../../pages/Routines.svelte';
import RoutinesWidget from '../../components/widgets/RoutinesWidget.svelte';

export default {
  id: 'routines',
  core: true,
  nav: { label: 'Routines', icon: 'routines' },
  page: Routines,
  widgets: {
    routines: {
      title: 'Routines',
      icon: 'routines',
      component: RoutinesWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/routines', label: 'Manage →' },
    },
  },
};
