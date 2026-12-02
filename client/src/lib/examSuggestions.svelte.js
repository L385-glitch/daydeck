// Exams that could be quests (GET /api/quests/suggestions), shared by the
// Quests tab (dropdown + Study area group) and the Direction tab (Study area
// card). Dismissing one hides it everywhere on this browser.
import { api } from './api.js';
import { direction } from './direction.svelte.js';

const DISMISS_KEY = 'daydeck-exam-suggestions-dismissed';

function readDismissed() {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

export const examSuggestions = $state({ exams: [], add_tasks: [], dismissed: readDismissed(), loaded: false });

export async function loadExamSuggestions() {
  try {
    const r = await api.get('/api/quests/suggestions');
    examSuggestions.exams = r.exams || [];
    examSuggestions.add_tasks = r.add_tasks || [];
  } catch {
    /* offline: keep what we have */
  } finally {
    examSuggestions.loaded = true;
  }
  return examSuggestions;
}

/** Suggested exams minus the dismissed ones. */
export const visibleExams = () => examSuggestions.exams.filter((e) => !examSuggestions.dismissed.has(e.id));

export function dismissExam(id) {
  examSuggestions.dismissed = new Set([...examSuggestions.dismissed, id]);
  try {
    localStorage.setItem(DISMISS_KEY, JSON.stringify([...examSuggestions.dismissed]));
  } catch {
    /* ignore */
  }
}

/** The area exams belong to: the first area of kind 'study' (same rule as the server). */
export const studyArea = () => direction.areas.find((a) => a.kind === 'study') || null;
