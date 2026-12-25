// The tabs of the Quests section, in order: Home, Calendar, Focus, Quests,
// Review. Removed: Plan (v1.18; its plans stay in the database and Home still
// shows today's) and Direction (v1.30, merged into Quests).
import HomeTab from '../../components/quests/HomeTab.svelte';
import LogTab from '../../components/quests/LogTab.svelte';
import FocusTab from '../../components/quests/FocusTab.svelte';
import QuestsTab from '../../components/quests/QuestsTab.svelte';
import ReviewTab from '../../components/quests/ReviewTab.svelte';

export const QUEST_TABS = [
  { id: 'home', label: 'Home', icon: 'sun', component: HomeTab },
  // The time log (separate from Daydeck's Calendar for now; ROADMAP "Later").
  { id: 'calendar', label: 'Calendar', icon: 'calendar', component: LogTab },
  { id: 'focus', label: 'Focus', icon: 'target', component: FocusTab },
  { id: 'quests', label: 'Quests', icon: 'quests', component: QuestsTab },
  { id: 'review', label: 'Review', icon: 'checklist', component: ReviewTab },
];

// Where links to a removed tab lead (bookmarks, older desktop apps, notifications).
export const MOVED_TABS = { direction: 'quests', plan: 'home' };
