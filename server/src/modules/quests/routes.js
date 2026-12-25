// Quests module routes (ROADMAP.md, Phase 4): quests group tasks.
// Tasks stay in the Tasks module's table; a task joins a quest via
// tasks.quest_id (set through PATCH /api/tasks/:id).
import { db } from '../../db.js';
import { nowIso } from '../../routes/helpers.js';
import { unlinkStudyTask, syncStudyTask } from '../../studysync.js';
import { runningEntry, stopRunning } from './timer.js';
import { QUEST_SCHEMA, questIdOrNull, instantOrNull, questsWithStats, isDay, defaultTrackTime } from './lib.js';

function cleanQuest(body, { partial }) {
  const out = {};
  for (const { col, cast } of QUEST_SCHEMA) {
    if (partial && !(col in (body || {}))) continue;
    out[col] = cast(body?.[col]);
  }
  return out;
}

const getQuest = (id) => db.prepare('SELECT * FROM quests WHERE id = ?').get(id);

export default async function (app) {
  // ?from=&to= (ISO instants, the client's local week) adds range_seconds.
  app.get('/api/quests', (req) => {
    const from = instantOrNull(req.query.from);
    const to = instantOrNull(req.query.to);
    return questsWithStats({ from, to, weeks: req.query.weeks });
  });

  app.post('/api/quests', (req, reply) => {
    const q = cleanQuest(req.body, { partial: false });
    if (!q.title) return reply.code(400).send({ error: 'title is required' });
    if (q.starts_on && q.ends_on && q.ends_on < q.starts_on) return reply.code(400).send({ error: 'the end date is before the start date' });
    if (!('track_time' in (req.body || {}))) q.track_time = defaultTrackTime(q.area_id);
    const order = db.prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM quests WHERE status = 'active'").get().n;
    const cols = [...Object.keys(q), 'sort_order'];
    const r = db
      .prepare(`INSERT INTO quests (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
      .run(...Object.values(q), order);
    return getQuest(r.lastInsertRowid);
  });

  app.patch('/api/quests/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = getQuest(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const q = cleanQuest(req.body, { partial: true });
    if ('title' in q && !q.title) return reply.code(400).send({ error: 'title cannot be empty' });
    const starts = 'starts_on' in q ? q.starts_on : cur.starts_on;
    const ends = 'ends_on' in q ? q.ends_on : cur.ends_on;
    if (starts && ends && ends < starts) return reply.code(400).send({ error: 'the end date is before the start date' });
    if (!Object.keys(q).length) return reply.code(400).send({ error: 'nothing to update' });
    q.updated_at = nowIso();
    db.prepare(`UPDATE quests SET ${Object.keys(q).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(q), id);
    if (q.track_time === 0 && runningEntry()?.quest_id === id) stopRunning(); // the time so far counts
    return getQuest(id);
  });

  // New order of the active quests: { ids: [...] }.
  app.put('/api/quests/order', (req, reply) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
    if (!ids) return reply.code(400).send({ error: '`ids` must be a list of quest ids' });
    const set = db.prepare('UPDATE quests SET sort_order = ? WHERE id = ?');
    db.transaction(() => ids.forEach((id, i) => set.run(i + 1, id)))();
    return { ok: true };
  });

  // End a quest: { status: 'completed' | 'archived', open_tasks: 'move' | 'unassign' | 'delete', move_to }.
  // Its time entries keep pointing at it either way, so the history stays.
  app.post('/api/quests/:id/end', async (req, reply) => {
    const id = Number(req.params.id);
    const cur = getQuest(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const body = req.body || {};
    const status = body.status === 'archived' ? 'archived' : 'completed';
    const mode = ['move', 'unassign', 'delete'].includes(body.open_tasks) ? body.open_tasks : 'unassign';
    const target = mode === 'move' ? questIdOrNull(body.move_to) : null;
    if (mode === 'move' && (!target || target === id)) return reply.code(400).send({ error: 'pick another quest to move the open tasks to' });

    const open = db.prepare('SELECT * FROM tasks WHERE quest_id = ? AND done = 0').all(id);
    let kept = 0;
    if (mode === 'delete') {
      // Quests never change the calendar: study entries (which are also
      // calendar events) are only unlinked from the quest, not deleted.
      const inCalendar = (t) => t.source === 'study' || !!t.caldav_href;
      kept = open.filter(inCalendar).length;
      db.prepare("UPDATE tasks SET quest_id = NULL WHERE quest_id = ? AND done = 0 AND (source = 'study' OR caldav_href IS NOT NULL)").run(id);
      db.prepare('DELETE FROM tasks WHERE quest_id = ? AND done = 0').run(id);
    } else {
      db.prepare('UPDATE tasks SET quest_id = ? WHERE quest_id = ? AND done = 0').run(target, id);
    }
    if (runningEntry()?.quest_id === id) stopRunning(); // its focus ends with it
    db.prepare('UPDATE quests SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), nowIso(), id);
    return { quest: getQuest(id), open_tasks: open.length, kept_in_calendar: kept };
  });

  app.post('/api/quests/:id/reopen', (req, reply) => {
    const id = Number(req.params.id);
    if (!getQuest(id)) return reply.code(404).send({ error: 'not found' });
    const order = db.prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM quests WHERE status = 'active'").get().n;
    db.prepare("UPDATE quests SET status = 'active', completed_at = NULL, sort_order = ?, updated_at = ? WHERE id = ?").run(order, nowIso(), id);
    return getQuest(id);
  });

  // Plan board: the tasks of one column, in their new order. { day: 'YYYY-MM-DD' | null, ids: [...] }
  // Every listed task gets that day (keeping its time of day) and its position.
  // A study entry whose date changed follows in its calendar.
  app.put('/api/quests/plan/order', async (req, reply) => {
    const body = req.body || {};
    const day = body.day === null ? null : isDay(body.day) ? body.day : undefined;
    const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isInteger) : null;
    if (day === undefined || !ids) return reply.code(400).send({ error: '`day` (YYYY-MM-DD or null) and `ids` are required' });
    const get = db.prepare('SELECT * FROM tasks WHERE id = ?');
    const set = db.prepare('UPDATE tasks SET due = ?, sort_order = ?, moved_count = moved_count + ? WHERE id = ?');
    const moved = [];
    db.transaction(() => {
      ids.forEach((id, i) => {
        const t = get.get(id);
        if (!t) return;
        const due = day === null ? null : day + (t.due && t.due.length > 10 ? t.due.slice(10) : '');
        const later = due && t.due && !t.done && due.slice(0, 10) > t.due.slice(0, 10) ? 1 : 0; // pushed back
        set.run(due, i + 1, later, id);
        if (due !== t.due) moved.push(id);
      });
    })();
    for (const id of moved) {
      const t = get.get(id);
      if (t.source === 'study' || t.caldav_href) await syncStudyTask(t);
    }
    return { ok: true, moved: moved.length };
  });

  // Deleting a quest unlinks its tasks (they stay in Tasks) and keeps its
  // logged time, without a quest.
  app.delete('/api/quests/:id', (req, reply) => {
    if (runningEntry()?.quest_id === Number(req.params.id)) stopRunning();
    const r = db.prepare('DELETE FROM quests WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
}
