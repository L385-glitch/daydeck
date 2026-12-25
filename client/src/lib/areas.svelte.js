// Areas: optional labels that group quests ("Study", "Side project"), each
// with one line about what you're aiming for. Shared by the Quests tab, the
// quest form and Next up.
import { api } from './api.js';

export const areas = $state({ list: [], loaded: false });

export async function loadAreas() {
  try {
    areas.list = (await api.get('/api/quests/direction')).areas; // the endpoint's old name
  } catch {
    /* offline: keep what we have */
  } finally {
    areas.loaded = true;
  }
  return areas.list;
}

export const areaById = (id) => (id ? areas.list.find((a) => a.id === id) || null : null);

/** The area a quest is in (server: in_area_id = its own, or the study area for course and exam quests). */
export const areaOfQuest = (q) => (q ? areaById(q.in_area_id ?? q.area_id) : null);

/** The area exams and courses belong to: the first area of kind 'study' (same rule as the server). */
export const studyArea = () => areas.list.find((a) => a.kind === 'study') || null;
