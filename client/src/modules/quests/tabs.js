// The tabs of the Quests section, in order: Home, Quests, Review. Removed: Plan
// (v1.18; its plans stay in the database), and in
// v1.30 Direction (merged into Quests), Focus (since v1.32 that's Home while you
// focus, components/quests/FocusView.svelte) and Calendar (now Review → Time log).
import { tr } from '../../i18n/index.js';
import HomeTab from '../../components/quests/HomeTab.svelte';
import QuestsTab from '../../components/quests/QuestsTab.svelte';
import ReviewTab from '../../components/quests/ReviewTab.svelte';

export const QUEST_TABS = [
  { id: 'home', label: tr('Home'), icon: 'sun', component: HomeTab },
  { id: 'quests', label: tr('Quests'), icon: 'quests', component: QuestsTab },
  { id: 'review', label: tr('Review'), icon: 'checklist', component: ReviewTab },
];

// Where links to a removed tab lead (bookmarks, older desktop apps, notifications).
export const MOVED_TABS = { direction: 'quests', plan: 'home', focus: 'home', calendar: 'review?view=log' };
