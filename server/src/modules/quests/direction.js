// Direction (vertical coherence): areas of life with a 5-year vision, and
// goals (this year / semester) inside them. Quests link to a goal (or
// directly to an area) through quests.goal_id / quests.area_id.
//
//   GET    /api/quests/direction            { areas, goals } (+ counts)
//   POST   /api/quests/areas                { title, vision?, color?, icon?, kind? }
//   PATCH  /api/quests/areas/:id
//   DELETE /api/quests/areas/:id            (its goals and quests stay, unlinked)
//   PUT    /api/quests/areas/order          { ids }
//   POST   /api/quests/goals                { title, area_id?, target_date?, description? }
//   PATCH  /api/quests/goals/:id            (+ status: active | achieved | dropped)
//   DELETE /api/quests/goals/:id            (its quests stay, unlinked)
//   PUT    /api/quests/goals/order          { ids }
import { db } from '../../db.js';
import { nowIso } from '../../routes/helpers.js';
import { isDay, rowIdOrNull } from './lib.js';

const COLOR = /^#[0-9a-f]{6}$/i;
const KINDS = new Set(['study', 'work']);
const STATUSES = new Set(['active', 'achieved', 'dropped']);
const text = (max) => (v) => String(v ?? '').trim().slice(0, max);

const AREA_SCHEMA = {
  title: (v) => text(80)(v) || null,
  vision: (v) => String(v ?? '').slice(0, 2000),
  color: (v) => (COLOR.test(String(v || '')) ? String(v) : '#6366f1'),
  icon: (v) => (v ? String(v).slice(0, 8) : null),
  kind: (v) => (KINDS.has(v) ? v : null),
};
const GOAL_SCHEMA = {
  title: (v) => text(120)(v) || null,
  description: (v) => String(v ?? '').slice(0, 2000),
  area_id: (v) => rowIdOrNull('quest_areas', v),
  target_date: (v) => (isDay(v) ? v : null),
};

function clean(schema, body, partial) {
  const out = {};
  for (const [col, cast] of Object.entries(schema)) {
    if (partial && !(col in (body || {}))) continue;
    out[col] = cast(body?.[col]);
  }
  return out;
}

function direction() {
  const areas = db.prepare('SELECT * FROM quest_areas ORDER BY sort_order, id').all();
  const goals = db
    .prepare(
      `SELECT g.*,
              (SELECT COUNT(*) FROM quests q WHERE q.goal_id = g.id AND q.status = 'active') AS active_quests,
              (SELECT COUNT(*) FROM quests q WHERE q.goal_id = g.id) AS quests
         FROM quest_goals g
        ORDER BY (g.status != 'active'), g.sort_order, g.id`
    )
    .all();
  return { areas, goals };
}

function reorder(table, ids) {
  const set = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
  db.transaction(() => ids.forEach((id, i) => set.run(i + 1, id)))();
}

export default async function directionRoutes(app) {
  app.get('/api/quests/direction', () => direction());

  // ---- areas ----
  app.post('/api/quests/areas', (req, reply) => {
    const a = clean(AREA_SCHEMA, req.body, false);
    if (!a.title) return reply.code(400).send({ error: 'title is required' });
    const order = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM quest_areas').get().n;
    const id = db
      .prepare('INSERT INTO quest_areas (title, vision, color, icon, kind, sort_order) VALUES (?, ?, ?, ?, ?, ?)')
      .run(a.title, a.vision, a.color, a.icon, a.kind, order).lastInsertRowid;
    return db.prepare('SELECT * FROM quest_areas WHERE id = ?').get(id);
  });
  app.put('/api/quests/areas/order', (req, reply) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
    if (!ids) return reply.code(400).send({ error: '`ids` must be a list of area ids' });
    reorder('quest_areas', ids);
    return direction();
  });
  app.patch('/api/quests/areas/:id', (req, reply) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 AS x FROM quest_areas WHERE id = ?').get(id)) return reply.code(404).send({ error: 'not found' });
    const a = clean(AREA_SCHEMA, req.body, true);
    if ('title' in a && !a.title) return reply.code(400).send({ error: 'title cannot be empty' });
    if (!Object.keys(a).length) return reply.code(400).send({ error: 'nothing to update' });
    a.updated_at = nowIso();
    db.prepare(`UPDATE quest_areas SET ${Object.keys(a).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(a), id);
    return db.prepare('SELECT * FROM quest_areas WHERE id = ?').get(id);
  });
  app.delete('/api/quests/areas/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM quest_areas WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return reply.code(204).send();
  });

  // ---- goals ----
  app.post('/api/quests/goals', (req, reply) => {
    const g = clean(GOAL_SCHEMA, req.body, false);
    if (!g.title) return reply.code(400).send({ error: 'title is required' });
    const order = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM quest_goals').get().n;
    const id = db
      .prepare('INSERT INTO quest_goals (title, description, area_id, target_date, sort_order) VALUES (?, ?, ?, ?, ?)')
      .run(g.title, g.description, g.area_id, g.target_date, order).lastInsertRowid;
    return db.prepare('SELECT * FROM quest_goals WHERE id = ?').get(id);
  });
  app.put('/api/quests/goals/order', (req, reply) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
    if (!ids) return reply.code(400).send({ error: '`ids` must be a list of goal ids' });
    reorder('quest_goals', ids);
    return direction();
  });
  app.patch('/api/quests/goals/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM quest_goals WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const g = clean(GOAL_SCHEMA, req.body, true);
    if ('title' in g && !g.title) return reply.code(400).send({ error: 'title cannot be empty' });
    if ('status' in (req.body || {})) {
      const st = req.body.status;
      if (!STATUSES.has(st)) return reply.code(400).send({ error: '`status` is active, achieved or dropped' });
      g.status = st;
      g.completed_at = st === 'active' ? null : cur.completed_at || nowIso();
    }
    if (!Object.keys(g).length) return reply.code(400).send({ error: 'nothing to update' });
    g.updated_at = nowIso();
    db.prepare(`UPDATE quest_goals SET ${Object.keys(g).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(g), id);
    return db.prepare('SELECT * FROM quest_goals WHERE id = ?').get(id);
  });
  app.delete('/api/quests/goals/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM quest_goals WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return reply.code(204).send();
  });
}
