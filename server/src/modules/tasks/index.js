import { dueTaskReminders } from './notifications.js';

export default {
  id: 'tasks',
  core: true,
  // Also serves /api/study/calendar (which calendar study entries mirror to).
  routes: [() => import('./routes.js')],
  notifications: dueTaskReminders,
};
