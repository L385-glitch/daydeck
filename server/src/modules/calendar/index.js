import { startPoller } from '../../ics.js';

export default {
  id: 'calendar',
  core: true,
  // calendars.js was split out of routes/settings.js; routes.js is the old routes/events.js.
  routes: [() => import('./calendars.js'), () => import('./routes.js')],
  jobs: [startPoller], // ICS feed + CalDAV polling
};
