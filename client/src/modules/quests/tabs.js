// The tabs of the Quests section, in order. Each later PR of Phase 4 adds its
// tab here (Home, Plan, Calendar, Focus, Quests, Review).
import QuestsTab from '../../components/quests/QuestsTab.svelte';

export const QUEST_TABS = [{ id: 'quests', label: 'Quests', icon: 'quests', component: QuestsTab }];
