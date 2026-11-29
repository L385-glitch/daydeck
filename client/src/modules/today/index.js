// Today is the shell: Shell.svelte renders pages/Today.svelte itself. (Today
// reads the widget registry, which is built from these modules, so referencing
// the page here would be a circular import.)
export default {
  id: 'today',
  core: true,
  nav: { label: 'Today', icon: 'today' },
};
