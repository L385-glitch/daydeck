import { db } from '../db.js';
import { nowIso, clampInt } from './helpers.js';

const STATUSES = new Set(['active', 'paused', 'done']);

export default async function (app) {
  app.get('/api/projects', () =>
    db.prepare("SELECT * FROM projects ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, COALESCE(updated_at, created_at) DESC").all()
  );

  app.post('/api/projects', (req, reply) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: 'name is required' });
    const status = STATUSES.has(req.body?.status) ? req.body.status : 'active';
    const r = db
      .prepare('INSERT INTO projects (name, description, status, links, progress, due) VALUES (?, ?, ?, ?, ?, ?)')
      .run(
        name,
        String(req.body?.description ?? '').trim(),
        status,
        String(req.body?.links ?? '').trim(),
        clampInt(req.body?.progress, 0, 100),
        req.body?.due ? String(req.body.due).slice(0, 10) : null
      );
    return db.prepare('SELECT * FROM projects WHERE id = ?').get(r.lastInsertRowid);
  });

  app.patch('/api/projects/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('name' in body) {
      const n = String(body.name || '').trim();
      if (!n) return reply.code(400).send({ error: 'name cannot be empty' });
      fields.name = n;
    }
    if ('description' in body) fields.description = String(body.description ?? '').trim();
    if ('status' in body && STATUSES.has(body.status)) fields.status = body.status;
    if ('links' in body) fields.links = String(body.links ?? '').trim();
    if ('progress' in body) fields.progress = clampInt(body.progress, 0, 100);
    if ('due' in body) fields.due = body.due ? String(body.due).slice(0, 10) : null;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    fields.updated_at = nowIso();
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE projects SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  });

  app.delete('/api/projects/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM projects WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
}
