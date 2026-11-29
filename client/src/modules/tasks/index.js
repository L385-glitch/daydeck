import Tasks from '../../pages/Tasks.svelte';
import TasksWidget from '../../components/widgets/TasksWidget.svelte';

export default {
  id: 'tasks',
  core: true,
  description: 'To-dos, deadlines and exams, with due dates and repeats.',
  nav: { label: 'Tasks', icon: 'tasks' },
  page: Tasks,
  widgets: {
    tasks: {
      title: 'Tasks',
      icon: 'tasks',
      component: TasksWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/tasks', label: 'All tasks →' },
    },
  },
};
