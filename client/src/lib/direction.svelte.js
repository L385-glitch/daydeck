// Direction (vertical coherence): areas of life with a 5-year vision, goals
// inside them, quests under goals, tasks in quests. Shared state for the
// Direction tab, the quest dialog and the "why" breadcrumbs.
import { api } from './api.js';
import { quests, questById } from './quests.svelte.js';

export const direction = $state({ areas: [], goals: [], loaded: false });

export async function loadDirection() {
  try {
    const d = await api.get('/api/quests/direction');
    direction.areas = d.areas;
    direction.goals = d.goals;
  } catch {
    /* offline: keep what we have */
  } finally {
    direction.loaded = true;
  }
  return direction;
}

export const areaById = (id) => (id ? direction.areas.find((a) => a.id === id) || null : null);
export const goalById = (id) => (id ? direction.goals.find((g) => g.id === id) || null : null);

/** The area a quest is in (server: in_area_id = own, goal's, or the study area for course quests). */
export const areaOfQuest = (q) => (q ? areaById(q.in_area_id ?? q.area_id ?? goalById(q.goal_id)?.area_id) : null);

/**
 * A task's "why", from the bottom up: [quest, goal, area] — only the levels
 * it has. Empty for a task without a quest.
 */
export function whyChain(questId) {
  const q = questById(questId);
  if (!q) return [];
  const g = goalById(q.goal_id);
  const a = areaOfQuest(q);
  return [
    { kind: 'quest', id: q.id, title: q.title, color: q.color },
    ...(g ? [{ kind: 'goal', id: g.id, title: g.title }] : []),
    ...(a ? [{ kind: 'area', id: a.id, title: a.title, color: a.color }] : []),
  ];
}

/** Active quests that aren't in any area (no goal, no area, no study link). */
export const unlinkedQuests = () => quests.list.filter((q) => q.status === 'active' && !areaOfQuest(q) && !q.goal_id);

export const AREA_KINDS = [
  { id: '', label: 'Other' },
  { id: 'study', label: 'Study — quests from courses land here' },
  { id: 'work', label: 'Work' },
];
