// Routines: things you do again and again, ticked off per day. When one is due
// is in rules.js. They have no time and aren't in the calendar; since v1.32 a
// repeating task is a routine too (moveTasks.js brings the old ones over).
import { db } from '../../db.js';
import { userDay } from '../../routes/helpers.js';
import { questIdOrNull } from '../quests/lib.js';
import { moveRepeatingTasks } from './moveTasks.js';
import { addDays, appliesOn, cleanRule, daysOf, mondayOf, nextDue, periodStart, FREQS, RULE_FIELDS } from './rules.js';

/** Due days in a row that were done, up to today (today itself may still be open). */
function computeStreak(routine, doneDates, today) {
  let count = 0;
  for (let i = 0; i < 400; i++) {
    const iso = addDays(today, -i);
    if (!appliesOn(routine, iso)) continue;
    if (doneDates.has(iso)) count++;
    else if (iso !== today) break;
  }
  return count;
}

/**
 * Routines with what the lists show on `today`: due, done, streak, the week
 * (Mon–Sun: 'done', 'open' = due and not done, 'na' = not due), the next due
 * day, and for "x times" routines how often in this week or month.
 */
function withState(routines, today) {
  const byRoutine = new Map();
  for (const l of db.prepare('SELECT routine_id, date FROM routine_logs WHERE done = 1 AND date >= ?').all(addDays(today, -400))) {
    if (!byRoutine.has(l.routine_id)) byRoutine.set(l.routine_id, new Set());
    byRoutine.get(l.routine_id).add(l.date);
  }
  const monday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  return routines.map((r) => {
    const doneDates = byRoutine.get(r.id) || new Set();
    const custom = r.frequency === 'custom';
    const row = {
      ...r,
      days: ['weekly', 'every'].includes(r.frequency) ? daysOf(r) : null,
      due: appliesOn(r, today),
      done: doneDates.has(today),
      streak: custom ? null : computeStreak(r, doneDates, today),
      // Days before it was added weren't missed.
      week: week.map((iso) => (doneDates.has(iso) ? 'done' : custom || iso < String(r.created_at || '').slice(0, 10) || !appliesOn(r, iso) ? 'na' : 'open')),
      week_today: week.indexOf(today),
      next: nextDue(r, doneDates.has(today) ? addDays(today, 1) : today),
    };
    if (custom) {
      const from = periodStart(r, today);
      row.period_target = Number(r.repeat_count) || 0;
      row.period_count = [...doneDates].filter((d) => d >= from).length;
      row.period_satisfied = row.period_target > 0 && row.period_count >= row.period_target;
    }
    return row;
  });
}
const dayParam = (req) => (/^\d{4}-\d{2}-\d{2}/.test(req.query?.date || '') ? req.query.date.slice(0, 10) : userDay());
// In the order they're done; `time_of_day` can't be chosen any more since v1.32, but keeps its order.
const ORDER = "CASE time_of_day WHEN 'morning' THEN 0 WHEN 'afternoon' THEN 1 ELSE 2 END, sort ASC, id ASC";
const get = (id) => db.prepare('SELECT * FROM routines WHERE id = ?').get(id);
const one = (id) => withState([get(id)], userDay())[0];

export default async function (app) {
  try {
    moveRepeatingTasks();
  } catch (e) {
    console.error('[routines] could not move repeating tasks', e);
  }

  // All routines, also paused ones, with their state on ?date (today).
  app.get('/api/routines', (req) => withState(db.prepare(`SELECT * FROM routines ORDER BY ${ORDER}`).all(), dayParam(req)));

  // Those due on ?date (also "x times a week" ones, on any day).
  app.get('/api/routines/due', (req) => withState(db.prepare(`SELECT * FROM routines WHERE active = 1 ORDER BY ${ORDER}`).all(), dayParam(req)).filter((r) => r.due));

  app.post('/api/routines', (req, reply) => {
    const body = req.body || {};
    const name = String(body.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: 'name is required' });
    const fields = { name, description: String(body.description ?? '').trim(), quest_id: questIdOrNull(body.quest_id), ...cleanRule(body, userDay()) };
    if (['morning', 'afternoon', 'evening'].includes(body.time_of_day)) fields.time_of_day = body.time_of_day;
    const cols = Object.keys(fields);
    const res = db.prepare(`INSERT INTO routines (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(fields));
    return one(Number(res.lastInsertRowid));
  });

  app.patch('/api/routines/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('name' in body) {
      const n = String(body.name || '').trim();
      if (!n) return reply.code(400).send({ error: 'name cannot be empty' });
      fields.name = n;
    }
    if ('description' in body) fields.description = String(body.description ?? '').trim();
    if (['morning', 'afternoon', 'evening'].includes(body.time_of_day)) fields.time_of_day = body.time_of_day;
    if ('sort' in body) fields.sort = Number(body.sort) || 0;
    if ('active' in body) fields.active = body.active ? 1 : 0;
    if ('quest_id' in body) fields.quest_id = questIdOrNull(body.quest_id);
    if (RULE_FIELDS.some((k) => k in body) && (!('frequency' in body) || FREQS.has(body.frequency))) {
      const rule = { ...cur, ...body };
      if ('weekday' in body && !('days' in body)) rule.days = null; // from a version before v1.32
      Object.assign(fields, cleanRule(rule, userDay()));
    }
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    db.prepare(`UPDATE routines SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(fields), id);
    return one(id);
  });

  app.delete('/api/routines/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM routines WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  // Toggle completion for a date. { date: 'YYYY-MM-DD', done: true|false }
  app.post('/api/routines/:id/log', (req, reply) => {
    const id = Number(req.params.id);
    if (!get(id)) return reply.code(404).send({ error: 'not found' });
    const date = String(req.body?.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return reply.code(400).send({ error: 'date must be YYYY-MM-DD' });
    const done = !!req.body?.done;
    if (done) {
      db.prepare(
        'INSERT INTO routine_logs (routine_id, date, done) VALUES (?, ?, 1) ON CONFLICT(routine_id, date) DO UPDATE SET done = 1, logged_at = strftime(\'%Y-%m-%dT%H:%M:%SZ\', \'now\')'
      ).run(id, date);
    } else {
      db.prepare('DELETE FROM routine_logs WHERE routine_id = ? AND date = ?').run(id, date);
    }
    return db.prepare('SELECT routine_id, date, done FROM routine_logs WHERE routine_id = ? AND date = ?').get(id, date)
      ?? { routine_id: id, date, done };
  });
}
