import Study from '../../pages/Study.svelte';
import StudyWidget from '../../components/widgets/StudyWidget.svelte';

export default {
  id: 'study',
  core: true,
  nav: { label: 'Study', icon: 'study' },
  page: Study,
  widgets: {
    study: {
      title: 'Study',
      icon: 'study',
      component: StudyWidget,
      default: { w: 4, h: 4 },
      action: { href: '#/study', label: 'Study →' },
    },
  },
};
