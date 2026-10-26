import WeekWidget from '../components/widgets/WeekWidget.svelte';
import ScheduleWidget from '../components/widgets/ScheduleWidget.svelte';
import RoutinesWidget from '../components/widgets/RoutinesWidget.svelte';
import TasksWidget from '../components/widgets/TasksWidget.svelte';
import ShoppingWidget from '../components/widgets/ShoppingWidget.svelte';
import StudyWidget from '../components/widgets/StudyWidget.svelte';
import NotesWidget from '../components/widgets/NotesWidget.svelte';
import NoteChecklistWidget from '../components/widgets/NoteChecklistWidget.svelte';
import HealthWidget from '../components/widgets/HealthWidget.svelte';

/**
 * All widgets available on the Today page.
 * `default` is the size used when a widget is (re)added: w = grid columns (of 12), h = grid rows.
 */
export const WIDGETS = {
  week: {
    title: 'Week',
    icon: 'grid',
    component: WeekWidget,
    default: { w: 12, h: 4 },
  },
  schedule: {
    title: 'Schedule',
    icon: 'calendar',
    component: ScheduleWidget,
    default: { w: 4, h: 5 },
    action: { href: '#/calendar', label: 'View month →' },
  },
  routines: {
    title: 'Routines',
    icon: 'routines',
    component: RoutinesWidget,
    default: { w: 4, h: 5 },
    action: { href: '#/routines', label: 'Manage →' },
  },
  tasks: {
    title: 'Tasks',
    icon: 'tasks',
    component: TasksWidget,
    default: { w: 4, h: 5 },
    action: { href: '#/tasks', label: 'All tasks →' },
  },
  shopping: {
    title: 'Shopping',
    icon: 'shopping',
    component: ShoppingWidget,
    default: { w: 4, h: 4 },
    action: { href: '#/shopping', label: 'List →' },
  },
  study: {
    title: 'Study',
    icon: 'study',
    component: StudyWidget,
    default: { w: 4, h: 3 },
    action: { href: '#/study', label: 'Study →' },
  },
  notes: {
    title: 'Notes',
    icon: 'notes',
    component: NotesWidget,
    default: { w: 4, h: 5 },
    action: { href: '#/notes', label: 'Notes →' },
  },
  notewidget: {
    title: 'Note checklist',
    icon: 'checklist',
    component: NoteChecklistWidget,
    default: { w: 4, h: 5 },
    action: { href: '#/notes', label: 'Notes →' },
  },
  health: {
    title: 'Health',
    icon: 'heart',
    component: HealthWidget,
    default: { w: 4, h: 4 },
  },
};

// `notewidget` is added to the layout automatically when a note is flagged, not by default.
export const DEFAULT_LAYOUT = Object.keys(WIDGETS)
  .filter((id) => id !== 'notewidget')
  .map((id) => ({ id, ...WIDGETS[id].default }));

export const MIN_W = 3;
export const MAX_W = 12;
export const MIN_H = 2;
export const MAX_H = 8;
