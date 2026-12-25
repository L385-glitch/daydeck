import { tr } from '../../i18n/index.js';
import Routines from '../../pages/Routines.svelte';
import RoutinesWidget from '../../components/widgets/RoutinesWidget.svelte';

export default {
  id: 'routines',
  core: true,
  description: tr('Daily and weekly habits you tick off.'),
  nav: { label: tr('Routines'), icon: 'routines' },
  page: Routines,
  widgets: {
    routines: {
      title: tr('Routines'),
      icon: 'routines',
      component: RoutinesWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/routines?manage=1', label: tr('Manage →') },
    },
  },
};
