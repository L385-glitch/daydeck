import { tr } from '../../i18n/index.js';
import Calendar from '../../pages/Calendar.svelte';
import ScheduleWidget from '../../components/widgets/ScheduleWidget.svelte';

export default {
  id: 'calendar',
  core: true,
  description: tr('Your calendars (ICS feeds and CalDAV) in day, week and month views.'),
  nav: { label: tr('Calendar'), icon: 'calendar' },
  page: Calendar,
  widgets: {
    schedule: {
      title: tr('Schedule'),
      icon: 'calendar',
      component: ScheduleWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/calendar', label: tr('View month →') },
    },
  },
};
