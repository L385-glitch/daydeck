import Health from '../../pages/Health.svelte';
import HealthWidget from '../../components/widgets/HealthWidget.svelte';

// Settings panel: the KalTrack section still lives in pages/Settings.svelte.
export default {
  id: 'health',
  core: false,
  description: 'Protein and energy from your KalTrack instance.',
  nav: { label: 'Health', icon: 'heart' },
  page: Health,
  widgets: {
    health: {
      title: 'Health',
      icon: 'heart',
      component: HealthWidget,
      default: { w: 4, h: 4 },
    },
  },
};
