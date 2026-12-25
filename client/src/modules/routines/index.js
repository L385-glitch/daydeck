import { tr } from '../../i18n/index.js';
import Routines from '../../pages/Routines.svelte';
import RoutinesWidget from '../../components/widgets/RoutinesWidget.svelte';

export default {
  id: 'routines',
  core: true,
  description: tr('Things you do again and again, ticked off per day.'),
  nav: { label: tr('Routines'), icon: 'routines' },
  page: Routines,
  widgets: {
    routines: {
      title: tr('Routines'),
      icon: 'routines',
      component: RoutinesWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/routines', label: tr('Manage →') },
    },
  },
};
