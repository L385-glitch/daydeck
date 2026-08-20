import WeekModule from '../components/modules/WeekModule.svelte';
import ScheduleModule from '../components/modules/ScheduleModule.svelte';
import RoutinesModule from '../components/modules/RoutinesModule.svelte';
import TasksModule from '../components/modules/TasksModule.svelte';
import ShoppingModule from '../components/modules/ShoppingModule.svelte';

/**
 * All modules available on the Today page.
 * `default` is the size used when a module is (re)added: w = grid columns (of 12), h = grid rows.
 */
export const MODULES = {
  week: {
    title: 'Week',
    icon: 'grid',
    component: WeekModule,
    default: { w: 12, h: 4 },
  },
  schedule: {
    title: 'Schedule',
    icon: 'calendar',
    component: ScheduleModule,
    default: { w: 4, h: 5 },
    action: { href: '#/calendar', label: 'View month →' },
  },
  routines: {
    title: 'Routines',
    icon: 'routines',
    component: RoutinesModule,
    default: { w: 4, h: 5 },
    action: { href: '#/routines', label: 'Manage →' },
  },
  tasks: {
    title: 'Due & open',
    icon: 'tasks',
    component: TasksModule,
    default: { w: 4, h: 5 },
    action: { href: '#/tasks', label: 'All tasks →' },
  },
  shopping: {
    title: 'Shopping',
    icon: 'shopping',
    component: ShoppingModule,
    default: { w: 4, h: 4 },
    action: { href: '#/shopping', label: '→' },
  },
};

export const DEFAULT_LAYOUT = Object.keys(MODULES).map((id) => ({ id, ...MODULES[id].default }));

export const MIN_W = 3;
export const MAX_W = 12;
export const MIN_H = 2;
export const MAX_H = 8;
