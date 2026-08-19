import { db } from '../db.js';
import { applyUpdate, nowIso } from './helpers.js';

const PATCH_SCHEMA = [
  { col: 'title', cast: (v) => String(v || '').trim() || null },
  { col: 'notes', cast: (v) => String(v ?? '') },
  { col: 'due', cast: (v) => (v ? String(v).slice(0, 16) : null) },
  { col: 'priority', cast: (v) => [0, 1, 2, 3].includes(Number(v)) ? Number(v) : 0 },
];

function sanitize(body) {
  const title = String(body?.title ?? '').trim();
  return {
    title,
    notes: String(body?.notes ?? ''),
    due: body?.due ? String(body.due).slice(0, 16) : null,
    priority: [0, 1, 2, 3].includes(Number(body?.priority)) ? Number(body.priority) : 0,
  };
}

export default async function (app) {
  app.get('/api/tasks', (req) => {
    const all = req.query.all === '1';
    const order = 'ORDER BY (due IS NULL) ASC, (CASE WHEN done = 0 THEN 0 ELSE 1 END) ASC, due ASC, priority DESC, id DESC';
    return db.prepare(`SELECT * FROM tasks ${all ? '' : 'WHERE done = 0 '}${order}`).all();
  });

  app.post('/api/tasks', (req, reply) => {
    const t = sanitize(req.body);
    if (!t.title) return reply.code(400).send({ error: 'title is required' });
    const r = db
      .prepare('INSERT INTO tasks (title, notes, due, priority) VALUES (?, ?, ?, ?)')
      .run(t.title, t.notes, t.due, t.priority);
    return db.prepare('SELECT * FROM tasks WHERE id = ?').get(r.lastInsertRowid);
  });

  app.patch('/api/tasks/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });

    const body = req.body || {};
    const fields = {};
    for (const { col, cast } of PATCH_SCHEMA) {
      if (col in body) {
        const v = cast(body[col]);
        if (col === 'title' && !v) return reply.code(400).send({ error: 'title cannot be empty' });
        fields[col] = v;
      }
    }
    if ('done' in body) {
      fields.done = body.done ? 1 : 0;
      fields.completed_at = body.done ? nowIso() : null;
    }
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });

    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    const stmt = db.prepare(`UPDATE tasks SET ${set} WHERE id = ?`);
    stmt.run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  });

  app.delete('/api/tasks/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM tasks WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
}
