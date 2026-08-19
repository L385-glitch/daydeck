import { db } from '../db.js';

export default async function (app) {
  app.get('/api/shopping', () => {
    return db
      .prepare('SELECT * FROM shopping_items ORDER BY done ASC, id ASC')
      .all();
  });

  app.post('/api/shopping', (req, reply) => {
    const title = String(req.body?.title ?? '').trim();
    const note = String(req.body?.note ?? '').trim();
    if (!title) return reply.code(400).send({ error: 'title is required' });
    const r = db.prepare('INSERT INTO shopping_items (title, note) VALUES (?, ?)').run(title, note);
    return db.prepare('SELECT * FROM shopping_items WHERE id = ?').get(r.lastInsertRowid);
  });

  app.patch('/api/shopping/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM shopping_items WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const body = req.body || {};
    const fields = {};
    if ('title' in body) {
      const t = String(body.title || '').trim();
      if (!t) return reply.code(400).send({ error: 'title cannot be empty' });
      fields.title = t;
    }
    if ('note' in body) fields.note = String(body.note ?? '').trim();
    if ('done' in body) fields.done = body.done ? 1 : 0;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE shopping_items SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM shopping_items WHERE id = ?').get(id);
  });

  app.delete('/api/shopping/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM shopping_items WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  app.post('/api/shopping/clear-done', () => {
    const r = db.prepare('DELETE FROM shopping_items WHERE done = 1').run();
    return { ok: true, removed: r.changes };
  });
}
