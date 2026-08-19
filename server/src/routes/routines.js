import { db } from '../db.js';

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

export function appliesOn(routine, isoDate) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const wd = d.getUTCDay();
  switch (routine.frequency) {
    case 'daily': return true;
    case 'weekdays': return wd >= 1 && wd <= 5;
    case 'weekend': return wd === 0 || wd === 6;
    case 'weekly': return Number(routine.weekday) === wd;
    default: return true;
  }
}

function computeStreak(routine, loggedDates, todayIso) {
  let count = 0;
  let d = new Date(`${todayIso}T12:00:00Z`);
  for (let i = 0; i < 400; i++) {
    const iso = isoOf(d);
    d = addDays(d, -1);
    if (!appliesOn(routine, iso)) continue;
    if (loggedDates.has(iso)) count++;
    else if (iso === todayIso) continue; // not done yet today — streak survives until day ends
    else break;
  }
  return count;
}

const FREQS = new Set(['daily', 'weekdays', 'weekend', 'weekly']);
const TODS = new Set(['morning', 'afternoon', 'evening']);

function sanitize(body) {
  return {
    name: String(body?.name ?? '').trim() || null,
    description: String(body?.description ?? '').trim(),
    frequency: FREQS.has(body?.frequency) ? body.frequency : 'daily',
    time_of_day: TODS.has(body?.time_of_day) ? body.time_of_day : 'morning',
    weekday: Number.isInteger(Number(body?.weekday)) && body.weekday !== undefined ? Math.min(6, Math.max(0, Number(body.weekday))) : null,
    sort: Number.isInteger(Number(body?.sort)) ? Number(body.sort) : 0,
  };
}

export default async function (app) {
  app.get('/api/routines', () =>
    db.prepare('SELECT * FROM routines ORDER BY sort ASC, id ASC').all()
  );

  // Routines due on a given date (YYYY-MM-DD), with done flag + streak
  app.get('/api/routines/due', (req) => {
    const todayIso = String(req.query.date || '').slice(0, 10) || isoOf(new Date());
    const routines = db.prepare('SELECT * FROM routines WHERE active = 1 ORDER BY time_of_day, sort ASC, id ASC').all();
    const from = isoOf(addDays(new Date(`${todayIso}T12:00:00Z`), -400));
    const logs = db.prepare('SELECT routine_id, date FROM routine_logs WHERE done = 1 AND date >= ?').all(from);
    const byRoutine = new Map();
    for (const l of logs) {
      if (!byRoutine.has(l.routine_id)) byRoutine.set(l.routine_id, new Set());
      byRoutine.get(l.routine_id).add(l.date);
    }
    const dueRows = db.prepare('SELECT routine_id FROM routine_logs WHERE date = ? AND done = 1').all(todayIso);
    const doneIds = new Set(dueRows.map((r) => r.routine_id));

    return routines
      .filter((r) => appliesOn(r, todayIso))
      .map((r) => ({
        ...r,
        done: doneIds.has(r.id),
        streak: computeStreak(r, byRoutine.get(r.id) || new Set(), todayIso),
      }));
  });

  app.post('/api/routines', (req, reply) => {
    const r = sanitize(req.body);
    if (!r.name) return reply.code(400).send({ error: 'name is required' });
    const res = db
      .prepare('INSERT INTO routines (name, description, frequency, time_of_day, weekday, sort) VALUES (?, ?, ?, ?, ?, ?)')
      .run(r.name, r.description, r.frequency, r.time_of_day, r.weekday, r.sort);
    return db.prepare('SELECT * FROM routines WHERE id = ?').get(res.lastInsertRowid);
  });

  app.patch('/api/routines/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM routines WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('name' in body) {
      const n = String(body.name || '').trim();
      if (!n) return reply.code(400).send({ error: 'name cannot be empty' });
      fields.name = n;
    }
    if ('description' in body) fields.description = String(body.description ?? '').trim();
    if ('frequency' in body && FREQS.has(body.frequency)) fields.frequency = body.frequency;
    if ('time_of_day' in body && TODS.has(body.time_of_day)) fields.time_of_day = body.time_of_day;
    if ('weekday' in body) fields.weekday = body.weekday ? Number(body.weekday) : null;
    if ('sort' in body) fields.sort = Number(body.sort) || 0;
    if ('active' in body) fields.active = body.active ? 1 : 0;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE routines SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM routines WHERE id = ?').get(id);
  });

  app.delete('/api/routines/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM routines WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  // Toggle completion for a date. { date: 'YYYY-MM-DD', done: true|false }
  app.post('/api/routines/:id/log', (req, reply) => {
    const id = Number(req.params.id);
    const routine = db.prepare('SELECT id FROM routines WHERE id = ?').get(id);
    if (!routine) return reply.code(404).send({ error: 'not found' });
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
