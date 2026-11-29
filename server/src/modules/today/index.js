export default {
  id: 'today',
  core: true, // the shell
  routes: [() => import('./weather.js')],
};
