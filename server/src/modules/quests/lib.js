// Shared helpers of the Quests module (ROADMAP.md, Phase 4).
import { db } from '../../db.js';

export const STATUSES = ['active', 'completed', 'archived'];

// Daydeck's own palette for quests (the same family of colours as calendars).
export const QUEST_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7', '#ec4899', '#84cc16', '#f97316', '#14b8a6'];

export const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const castDay = (v) => (isDay(v) ? String(v) : null);
const castColor = (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toLowerCase() : QUEST_COLORS[0]);
const castIcon = (v) => {
  const s = String(v ?? '').trim();
  return s ? [...s].slice(0, 2).join('') : null; // an emoji (or two letters)
};

/** Writable quest columns and how each is cleaned. (quests.weekly_hours exists but isn't used since v1.30.) */
export const QUEST_SCHEMA = [
  { col: 'title', cast: (v) => String(v ?? '').trim().slice(0, 120) || null },
  { col: 'description', cast: (v) => String(v ?? '').slice(0, 2000) },
  { col: 'color', cast: castColor },
  { col: 'icon', cast: castIcon },
  { col: 'starts_on', cast: castDay },
  { col: 'ends_on', cast: castDay },
  { col: 'area_id', cast: (v) => rowIdOrNull('quest_areas', v) },
  { col: 'track_time', cast: (v) => (v === false || v === 0 || v === '0' ? 0 : 1) },
];

/** An id that exists in `table` (one of ours), or null. */
export function rowIdOrNull(table, v) {
  if (v === null || v === undefined || v === '') return null;
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) return null;
  return db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id) ? id : null;
}

/**
 * The area a quest is in: its own, else — for a quest linked to a course or
 * made from an exam — the first area of kind 'study'. null when it's in none.
 */
export function effectiveAreaSql(q = 'q') {
  return `COALESCE(${q}.area_id,
    CASE WHEN ${q}.course_id IS NOT NULL OR ${q}.exam_task_id IS NOT NULL THEN (SELECT a.id FROM quest_areas a WHERE a.kind = 'study' ORDER BY a.sort_order, a.id LIMIT 1) END)`;
}

/**
 * Is time tracked on a new quest? As on the last quest made in the same area
 * (null: in no area), so you rarely have to say it. The first one: yes.
 */
export function defaultTrackTime(areaId) {
  const last = db.prepare(`SELECT q.track_time FROM quests q WHERE ${effectiveAreaSql('q')} IS ? ORDER BY q.id DESC LIMIT 1`).get(areaId ?? null);
  return last && areaId ? last.track_time : 1;
}

/** A valid quest id (number) or null. */
export function questIdOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) return null;
  return db.prepare('SELECT id FROM quests WHERE id = ?').get(id) ? id : null;
}

/** An ISO instant (string) or null. */
export function instantOrNull(v) {
  if (!v) return null;
  const ms = Date.parse(String(v));
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z') : null;
}

const ms = (iso) => Date.parse(iso);

/**
 * Seconds of the given time entries that fall inside [from, to) (ISO instants).
 * A running entry counts up to now.
 */
export function overlapSeconds(entry, fromMs, toMs, nowMs = Date.now()) {
  const s = ms(entry.started_at);
  const e = entry.ended_at ? ms(entry.ended_at) : nowMs;
  const a = Math.max(s, fromMs);
  const b = Math.min(e, toMs);
  return b > a ? Math.round((b - a) / 1000) : 0;
}

/** Time entries overlapping [from, to), without focus on quests whose time isn't tracked. */
export function entriesBetween(fromIso, toIso) {
  return db
    .prepare("SELECT * FROM time_entries WHERE source != 'quiet' AND started_at < ? AND (ended_at IS NULL OR ended_at > ?) ORDER BY started_at ASC")
    .all(toIso, fromIso);
}

/**
 * Quests with their task counts and tracked time: all time, and (when a range
 * is given) inside [from, to) — the client sends its local week.
 */
// weeks: with from/to (one week), also `weekly_seconds` — that week and the
// `weeks - 1` before it, oldest first (the Quests tab's small trend lines).
export function questsWithStats({ from = null, to = null, weeks = 0 } = {}) {
  const quests = db
    .prepare(
      `SELECT q.*, c.name AS course_name, ${effectiveAreaSql('q')} AS in_area_id
         FROM quests q LEFT JOIN courses c ON c.id = q.course_id
        ORDER BY (q.status != 'active') ASC, q.sort_order ASC, q.id ASC`
    )
    .all();
  const counts = db
    .prepare('SELECT quest_id, SUM(done = 0) AS open, SUM(done = 1) AS done FROM tasks WHERE quest_id IS NOT NULL GROUP BY quest_id')
    .all();
  const byQuest = new Map(counts.map((c) => [c.quest_id, c]));
  const now = Date.now();
  const total = new Map();
  for (const e of db.prepare("SELECT quest_id, started_at, ended_at FROM time_entries WHERE quest_id IS NOT NULL AND source != 'quiet'").all()) {
    total.set(e.quest_id, (total.get(e.quest_id) || 0) + overlapSeconds(e, -Infinity, Infinity, now));
  }
  const inRange = new Map();
  if (from && to) {
    for (const e of entriesBetween(from, to)) {
      if (e.quest_id) inRange.set(e.quest_id, (inRange.get(e.quest_id) || 0) + overlapSeconds(e, ms(from), ms(to), now));
    }
  }
  const weekly = new Map();
  const n = from && to ? Math.max(0, Math.min(26, Math.floor(Number(weeks) || 0))) : 0;
  if (n) {
    const WEEK = 7 * 86400000;
    const start = ms(from) - (n - 1) * WEEK;
    for (const e of entriesBetween(new Date(start).toISOString(), to)) {
      if (!e.quest_id) continue;
      const row = weekly.get(e.quest_id) || Array.from({ length: n }, () => 0);
      for (let i = 0; i < n; i++) row[i] += overlapSeconds(e, start + i * WEEK, start + (i + 1) * WEEK, now);
      weekly.set(e.quest_id, row);
    }
  }
  return quests.map((q) => ({
    ...q,
    open_tasks: byQuest.get(q.id)?.open || 0,
    done_tasks: byQuest.get(q.id)?.done || 0,
    total_seconds: total.get(q.id) || 0,
    range_seconds: from && to ? inRange.get(q.id) || 0 : null,
    ...(n ? { weekly_seconds: weekly.get(q.id) || Array.from({ length: n }, () => 0) } : {}),
  }));
}
