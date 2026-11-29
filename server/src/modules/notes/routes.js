import { db } from '../../db.js';
import { nowIso } from '../../routes/helpers.js';

const KEEP_DELETED_DAYS = 30;

export default async function (app) {
  // ?deleted=1 lists Recently Deleted (purging notes deleted over 30 days ago).
  app.get('/api/notes', (req) => {
    if (req.query?.deleted) {
      const cutoff = new Date(Date.now() - KEEP_DELETED_DAYS * 864e5).toISOString();
      db.prepare('DELETE FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ?').run(cutoff);
      return db.prepare('SELECT * FROM notes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all();
    }
    return db
      .prepare('SELECT * FROM notes WHERE deleted_at IS NULL ORDER BY pinned DESC, COALESCE(updated_at, created_at) DESC, id DESC')
      .all();
  });

  app.post('/api/notes', (req, reply) => {
    const title = String(req.body?.title ?? '').trim() || 'Untitled';
    const body = String(req.body?.body ?? '');
    const r = db.prepare('INSERT INTO notes (title, body) VALUES (?, ?)').run(title, body);
    return db.prepare('SELECT * FROM notes WHERE id = ?').get(r.lastInsertRowid);
  });

  app.patch('/api/notes/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('title' in body) fields.title = String(body.title || '').trim() || 'Untitled';
    if ('body' in body) fields.body = String(body.body ?? '');
    if ('pinned' in body) fields.pinned = body.pinned ? 1 : 0;
    if ('widget' in body) fields.widget = body.widget ? 1 : 0;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    fields.updated_at = nowIso();
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE notes SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  });

  // Interactive checklist: checkbox lines in the body are addressed by their
  // 0-based index among checkbox lines; the server is the source of truth.
  app.post('/api/notes/:id/checklist/toggle', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const index = Number(req.body?.index);
    if (!Number.isInteger(index) || index < 0) return reply.code(400).send({ error: 'index required' });
    const lines = String(cur.body).split('\n');
    let seen = -1;
    let target = -1;
    for (let i = 0; i < lines.length; i++) {
      if (/^[ \t]*[-*] \[[ xX]\] /.test(lines[i])) {
        seen++;
        if (seen === index) { target = i; break; }
      }
    }
    if (target === -1) return reply.code(400).send({ error: 'checkbox not found' });
    lines[target] = lines[target].includes('[ ]')
      ? lines[target].replace('[ ]', '[x]')
      : lines[target].replace(/\[[xX]\]/, '[ ]');
    db.prepare('UPDATE notes SET body = ?, updated_at = ? WHERE id = ?').run(lines.join('\n'), nowIso(), id);
    return db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  });

  // Append a new '- [ ] <text>' item to the body (used by the Today widget's add row).
  app.post('/api/notes/:id/checklist/add', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const text = String(req.body?.text ?? '').trim();
    if (!text) return reply.code(400).send({ error: 'text required' });
    const body = String(cur.body);
    const sep = !body || body.endsWith('\n') ? '' : '\n';
    db.prepare('UPDATE notes SET body = ?, updated_at = ? WHERE id = ?').run(body + sep + `- [ ] ${text}`, nowIso(), id);
    return db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  });

  // Delete moves a note to Recently Deleted; ?permanent=1 removes it for good.
  app.delete('/api/notes/:id', (req, reply) => {
    const id = Number(req.params.id);
    const r = req.query?.permanent
      ? db.prepare('DELETE FROM notes WHERE id = ?').run(id)
      : db.prepare('UPDATE notes SET deleted_at = ?, widget = 0 WHERE id = ? AND deleted_at IS NULL').run(nowIso(), id);
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  app.post('/api/notes/:id/restore', (req, reply) => {
    const id = Number(req.params.id);
    const r = db.prepare('UPDATE notes SET deleted_at = NULL, updated_at = ? WHERE id = ?').run(nowIso(), id);
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  });
}
