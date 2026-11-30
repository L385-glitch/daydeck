// The tabs of the Quests section, in order. Each later PR of Phase 4 adds its
// tab here (Home, Plan, Calendar, Focus, Quests, Review).
import HomeTab from '../../components/quests/HomeTab.svelte';
import FocusTab from '../../components/quests/FocusTab.svelte';
import QuestsTab from '../../components/quests/QuestsTab.svelte';

export const QUEST_TABS = [
  { id: 'home', label: 'Home', icon: 'sun', component: HomeTab },
  { id: 'focus', label: 'Focus', icon: 'target', component: FocusTab },
  { id: 'quests', label: 'Quests', icon: 'quests', component: QuestsTab },
];
