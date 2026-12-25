// Areas: optional labels that group quests ("Study", "Side project"). A quest
// is in at most one area (quests.area_id); an area can say what it's aiming
// for (`vision`, one line). An area of kind 'study' also collects the quests
// made from courses and exams (lib.js, effectiveAreaSql).
//
//   GET    /api/quests/direction            { areas }  (the old name, from when there were goals)
//   POST   /api/quests/areas                { title, vision?, color?, icon?, kind? }
//   PATCH  /api/quests/areas/:id
//   DELETE /api/quests/areas/:id            (its quests stay, in no area)
//   PUT    /api/quests/areas/order          { ids }
//
// Until v1.30 there was a layer of goals between areas and quests. Their table
// (quest_goals) and quests.goal_id stay in the database, unused.
import { db, setting, setSetting } from '../../db.js';
import { nowIso } from '../../routes/helpers.js';
import { QUEST_COLORS } from './lib.js';
import { tr } from '../../i18n.js';

const COLOR = /^#[0-9a-f]{6}$/i;
const KINDS = new Set(['study', 'work']);

const AREA_SCHEMA = {
  title: (v) => String(v ?? '').trim().slice(0, 80) || null,
  vision: (v) => String(v ?? '').slice(0, 2000),
  color: (v) => (COLOR.test(String(v || '')) ? String(v) : QUEST_COLORS[0]),
  icon: (v) => (v ? String(v).slice(0, 8) : null),
  kind: (v) => (KINDS.has(v) ? v : null),
};

function clean(body, partial) {
  const out = {};
  for (const [col, cast] of Object.entries(AREA_SCHEMA)) {
    if (partial && !(col in (body || {}))) continue;
    out[col] = cast(body?.[col]);
  }
  return out;
}

const listAreas = () => db.prepare('SELECT * FROM quest_areas ORDER BY sort_order, id').all();
const getArea = (id) => db.prepare('SELECT * FROM quest_areas WHERE id = ?').get(id);
const firstStudyArea = () => db.prepare("SELECT id FROM quest_areas WHERE kind = 'study' ORDER BY sort_order, id LIMIT 1").get();

function addArea({ title, vision = '', color = QUEST_COLORS[0], icon = null, kind = null }) {
  const order = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM quest_areas').get().n;
  return Number(
    db.prepare('INSERT INTO quest_areas (title, vision, color, icon, kind, sort_order) VALUES (?, ?, ?, ?, ?, ?)').run(title, vision, color, icon, kind, order).lastInsertRowid
  );
}

// Names that mean the area for courses and exams, when there's none yet.
const STUDY_NAME = /^(study|studies|studium|uni|university|universität|school|schule)$/i;

/**
 * Once per install (v1.30, goals are gone): every quest that was under a goal
 * ends up in an area, so what was grouped stays grouped.
 *  - The goal is in an area → the quest is in that area.
 *  - The goal has no area → it becomes one, with its title.
 *  - The automatic "Pass all exams this semester" goal without an area → its
 *    quests are exam quests: they're in the Study area (made if there is none).
 * The goals themselves stay in the database.
 */
export function goalsToAreas() {
  if (setting('quests_goals_to_areas') === '1') return 0;
  let moved = 0;
  db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT q.id, q.color, q.exam_task_id, q.course_id, g.id AS goal_id, g.title AS goal_title, g.kind AS goal_kind, g.area_id AS goal_area
           FROM quests q JOIN quest_goals g ON g.id = q.goal_id
          WHERE q.area_id IS NULL ORDER BY g.sort_order, g.id, q.sort_order, q.id`
      )
      .all();
    const made = new Map(); // goal id → area id
    for (const q of rows) {
      let area = q.goal_area ?? made.get(q.goal_id) ?? null;
      if (area == null) {
        if (q.goal_kind === 'exams') {
          area = firstStudyArea()?.id ?? addArea({ title: tr('Study'), icon: '🎓', kind: 'study', color: q.color });
        } else {
          const same = listAreas().find((a) => a.title.toLowerCase() === q.goal_title.trim().toLowerCase());
          area = same?.id ?? addArea({ title: q.goal_title.trim().slice(0, 80), color: q.color });
        }
        made.set(q.goal_id, area);
      }
      db.prepare('UPDATE quests SET area_id = ? WHERE id = ?').run(area, q.id);
      moved++;
    }
    setSetting('quests_goals_to_areas', '1');
  })();
  if (moved) console.log(`[quests] ${moved} quest(s) moved from goals to areas`);
  return moved;
}

export default async function areaRoutes(app) {
  try {
    goalsToAreas();
  } catch (e) {
    console.error(`[quests] moving goals to areas failed: ${e.message}`);
  }

  // `goals` stays (always empty) for desktop apps older than this server.
  app.get('/api/quests/direction', () => ({ areas: listAreas(), goals: [] }));

  app.post('/api/quests/areas', (req, reply) => {
    const a = clean(req.body, false);
    if (!a.title) return reply.code(400).send({ error: 'title is required' });
    if (!('kind' in (req.body || {})) && STUDY_NAME.test(a.title) && !firstStudyArea()) a.kind = 'study';
    return getArea(addArea(a));
  });
  app.put('/api/quests/areas/order', (req, reply) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
    if (!ids) return reply.code(400).send({ error: '`ids` must be a list of area ids' });
    const set = db.prepare('UPDATE quest_areas SET sort_order = ? WHERE id = ?');
    db.transaction(() => ids.forEach((id, i) => set.run(i + 1, id)))();
    return { areas: listAreas(), goals: [] };
  });
  app.patch('/api/quests/areas/:id', (req, reply) => {
    const id = Number(req.params.id);
    if (!getArea(id)) return reply.code(404).send({ error: 'not found' });
    const a = clean(req.body, true);
    if ('title' in a && !a.title) return reply.code(400).send({ error: 'title cannot be empty' });
    if (!Object.keys(a).length) return reply.code(400).send({ error: 'nothing to update' });
    a.updated_at = nowIso();
    db.prepare(`UPDATE quest_areas SET ${Object.keys(a).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(a), id);
    return getArea(id);
  });
  app.delete('/api/quests/areas/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM quest_areas WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return reply.code(204).send();
  });
}
