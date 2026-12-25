// How a week of routines went, for Quests → Review. Counted fairly: days still
// ahead don't count, today counts only once it's ticked off, and days before a
// routine was added weren't missed. "3 times a week" counts its full number,
// "x times a month" only what was done. A paused routine counts what was done.
import { db } from '../../db.js';
import { userDay } from '../../routes/helpers.js';
import { addDays, appliesOn } from './rules.js';

/** One week of one routine: { week: ['done' | 'open' | 'na' × 7], due, done }. */
function weekOf(r, monday, today, doneOn, since) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const times = r.frequency === 'custom';
  const week = days.map((d) => (doneOn.has(d) ? 'done' : times || !r.active || d < since || !appliesOn(r, d) ? 'na' : 'open'));
  const done = week.filter((s) => s === 'done').length;
  let due = done;
  if (times && r.active && r.repeat_period !== 'month') due = monday > today ? 0 : Math.max(done, Math.min(r.repeat_count || 1, days.filter((d) => d >= since).length));
  if (!times) due += week.filter((s, i) => s === 'open' && days[i] < today).length;
  return { week, due, done };
}

/** The week from `monday`, and the totals of the `weeks` weeks up to it: { due, done, rows, trend }. */
export function routineReview(monday, today, weeks) {
  const first = addDays(monday, -7 * (weeks - 1));
  const doneBy = new Map();
  for (const l of db.prepare('SELECT routine_id, date FROM routine_logs WHERE done = 1 AND date >= ? AND date <= ?').all(first, addDays(monday, 6))) {
    if (!doneBy.has(l.routine_id)) doneBy.set(l.routine_id, new Set());
    doneBy.get(l.routine_id).add(l.date);
  }
  const trend = Array.from({ length: weeks }, () => ({ due: 0, done: 0 }));
  const rows = [];
  for (const r of db.prepare('SELECT * FROM routines ORDER BY sort, id').all()) {
    const doneOn = doneBy.get(r.id) || new Set();
    const since = r.created_at ? userDay(new Date(r.created_at)) : '';
    for (let w = 0; w < weeks; w++) {
      const x = weekOf(r, addDays(first, 7 * w), today, doneOn, since);
      trend[w].due += x.due;
      trend[w].done += x.done;
      if (w === weeks - 1 && (x.due || x.week.some((s) => s !== 'na'))) rows.push({ id: r.id, name: r.name, quest_id: r.quest_id ?? null, ...x });
    }
  }
  return { ...trend.at(-1), rows, trend };
}
