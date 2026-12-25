import { tr } from '../../i18n/index.js';
import Study from '../../pages/Study.svelte';
import StudyWidget from '../../components/widgets/StudyWidget.svelte';
import StudyAddWidget from '../../components/widgets/StudyAddWidget.svelte';

export default {
  id: 'study',
  core: true,
  description: tr('Courses, exams, grades and your study plan.'),
  nav: { label: tr('Study'), icon: 'study' },
  page: Study,
  widgets: {
    study: {
      title: tr('Study'),
      icon: 'study',
      component: StudyWidget,
      default: { w: 4, h: 4 },
      action: { href: '#/study', label: tr('Study →') },
    },
    // Quick add for study tasks, deadlines and exams (took Next up's place).
    studyadd: {
      title: tr('Add to Study'),
      icon: 'plus',
      component: StudyAddWidget,
      default: { w: 4, h: 4 },
    },
  },
};
