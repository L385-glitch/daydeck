// Shared state of the Quests section (ROADMAP.md, Phase 4): the quest list
// and small helpers used by its tabs and by the quest chips on tasks.
import { api } from './api.js';
import { addDays } from './util.js';

// Daydeck's own palette for quests (same family as the calendar colours).
export const QUEST_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7', '#ec4899', '#84cc16', '#f97316', '#14b8a6'];

export const quests = $state({ list: [], loaded: false });

/** Monday 00:00 (local) of the week containing `ref`, and the week after it. */
export function weekRange(ref = new Date()) {
  const monday = addDays(ref, -((ref.getDay() + 6) % 7));
  const next = addDays(monday, 7);
  return { monday, next, from: monday.toISOString(), to: next.toISOString() };
}

/** Load all quests, with the time tracked in the current week (range_seconds). */
export async function loadQuests() {
  const { from, to } = weekRange();
  try {
    quests.list = await api.get(`/api/quests?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  } catch {
    /* offline without cache, or the section is off */
  } finally {
    quests.loaded = true;
  }
  return quests.list;
}

export const questById = (id) => (id ? quests.list.find((q) => q.id === Number(id)) : null) || null;
export const activeQuests = () => quests.list.filter((q) => q.status === 'active');

/** Seconds as hours for quest stats: 0 → "0 h", 2700 → "45 m", 16200 → "4.5 h". */
export function fmtHours(seconds) {
  const s = Number(seconds) || 0;
  if (s > 0 && s < 3600) return `${Math.round(s / 60)} m`;
  const h = Math.round((s / 3600) * 10) / 10;
  return `${h % 1 === 0 ? h.toFixed(0) : h.toFixed(1)} h`;
}

/** Days from today until an ISO date (negative = past). */
export function daysUntil(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const today = new Date();
  const a = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(y, m - 1, d) - a) / 86400000);
}
