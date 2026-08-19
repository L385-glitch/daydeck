import { db } from '../db.js';

const COURSE_STATUSES = new Set(['planned', 'active', 'finished']);
const ITEM_KINDS = new Set(['task', 'deadline', 'exam']);

export default async function (app) {
  // Overview numbers for the header
  app.get('/api/study/summary', () => {
    const today = new Date().toISOString().slice(0, 10);
    const inWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const courses = db.prepare("SELECT COUNT(*) AS n FROM courses WHERE status = 'active'").get().n;
    const open = db.prepare('SELECT COUNT(*) AS n FROM study_items WHERE done = 0').get().n;
    const soon = db
      .prepare('SELECT COUNT(*) AS n FROM study_items WHERE done = 0 AND due IS NOT NULL AND due >= ? AND due <= ?')
      .get(today, inWeek).n;
    return { courses, open, dueThisWeek: soon };
  });

  app.get('/api/study/courses', () => db.prepare('SELECT * FROM courses ORDER BY id ASC').all());

  app.post('/api/study/courses', (req, reply) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: 'name is required' });
    const r = db
      .prepare('INSERT INTO courses (name, code, semester, color, status) VALUES (?, ?, ?, ?, ?)')
      .run(
        name,
        String(req.body?.code ?? '').trim(),
        String(req.body?.semester ?? '').trim(),
        /^#[0-9a-fA-F]{6}$/.test(String(req.body?.color ?? '')) ? req.body.color : '#6366f1',
        COURSE_STATUSES.has(req.body?.status) ? req.body.status : 'active'
      );
    return db.prepare('SELECT * FROM courses WHERE id = ?').get(r.lastInsertRowid);
  });

  app.patch('/api/study/courses/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('name' in body) {
      const n = String(body.name || '').trim();
      if (!n) return reply.code(400).send({ error: 'name cannot be empty' });
      fields.name = n;
    }
    if ('code' in body) fields.code = String(body.code ?? '').trim();
    if ('semester' in body) fields.semester = String(body.semester ?? '').trim();
    if ('color' in body && /^#[0-9a-fA-F]{6}$/.test(String(body.color ?? ''))) fields.color = body.color;
    if ('status' in body && COURSE_STATUSES.has(body.status)) fields.status = body.status;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE courses SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
  });

  app.delete('/api/study/courses/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM courses WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  app.get('/api/study/items', (req) => {
    const courseId = req.query.course_id ? Number(req.query.course_id) : null;
    if (courseId) {
      return db
        .prepare('SELECT * FROM study_items WHERE course_id = ? ORDER BY (due IS NULL) ASC, due ASC, id ASC')
        .all(courseId);
    }
    return db
      .prepare('SELECT * FROM study_items ORDER BY (due IS NULL) ASC, due ASC, id ASC')
      .all();
  });

  app.post('/api/study/items', (req, reply) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) return reply.code(400).send({ error: 'title is required' });
    const kind = ITEM_KINDS.has(req.body?.kind) ? req.body.kind : 'task';
    const courseId = req.body?.course_id ? Number(req.body.course_id) : null;
    const r = db
      .prepare('INSERT INTO study_items (course_id, title, kind, due, notes) VALUES (?, ?, ?, ?, ?)')
      .run(
        courseId,
        title,
        kind,
        req.body?.due ? String(req.body.due).slice(0, 10) : null,
        String(req.body?.notes ?? '').trim()
      );
    return db.prepare('SELECT * FROM study_items WHERE id = ?').get(r.lastInsertRowid);
  });

  app.patch('/api/study/items/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM study_items WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('title' in body) {
      const t = String(body.title || '').trim();
      if (!t) return reply.code(400).send({ error: 'title cannot be empty' });
      fields.title = t;
    }
    if ('kind' in body && ITEM_KINDS.has(body.kind)) fields.kind = body.kind;
    if ('due' in body) fields.due = body.due ? String(body.due).slice(0, 10) : null;
    if ('notes' in body) fields.notes = String(body.notes ?? '').trim();
    if ('done' in body) fields.done = body.done ? 1 : 0;
    if ('course_id' in body) fields.course_id = body.course_id ? Number(body.course_id) : null;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE study_items SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM study_items WHERE id = ?').get(id);
  });

  app.delete('/api/study/items/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM study_items WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
}
