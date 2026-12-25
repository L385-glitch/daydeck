import { tr } from '../../i18n/index.js';
import Tasks from '../../pages/Tasks.svelte';
import TasksWidget from '../../components/widgets/TasksWidget.svelte';

export default {
  id: 'tasks',
  core: true,
  description: tr('To-dos, deadlines and exams with their dates.'),
  nav: { label: tr('Tasks'), icon: 'tasks' },
  page: Tasks,
  widgets: {
    tasks: {
      title: tr('Tasks'),
      icon: 'tasks',
      component: TasksWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/tasks', label: tr('All tasks →') },
    },
  },
};
