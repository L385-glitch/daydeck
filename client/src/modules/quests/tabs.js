// The tabs of the Quests section, in order: Home, Plan, Calendar, Focus,
// Quests, Direction (areas → goals → quests), Review.
import HomeTab from '../../components/quests/HomeTab.svelte';
import PlanTab from '../../components/quests/PlanTab.svelte';
import LogTab from '../../components/quests/LogTab.svelte';
import FocusTab from '../../components/quests/FocusTab.svelte';
import QuestsTab from '../../components/quests/QuestsTab.svelte';
import ReviewTab from '../../components/quests/ReviewTab.svelte';
import DirectionTab from '../../components/quests/DirectionTab.svelte';

export const QUEST_TABS = [
  { id: 'home', label: 'Home', icon: 'sun', component: HomeTab },
  { id: 'plan', label: 'Plan', icon: 'grid', component: PlanTab },
  // The time log (separate from Daydeck's Calendar for now; ROADMAP "Later").
  { id: 'calendar', label: 'Calendar', icon: 'calendar', component: LogTab },
  { id: 'focus', label: 'Focus', icon: 'target', component: FocusTab },
  { id: 'quests', label: 'Quests', icon: 'quests', component: QuestsTab },
  { id: 'direction', label: 'Direction', icon: 'compass', component: DirectionTab },
  { id: 'review', label: 'Review', icon: 'checklist', component: ReviewTab },
];
