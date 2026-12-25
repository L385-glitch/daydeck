// Quests module: the timer and the time log (ROADMAP.md, Phase 4).
//
// One timer runs at a time: the running entry is the row whose ended_at is
// NULL (a unique index guarantees there is at most one). Starting a timer
// stops the running one. Since v1.32 you focus on a quest: the entry has a
// quest_id and no task. Desktop apps from before then still start a task; its
// time counts for the task's quest. Entries snapshot the title, so the log
// keeps its history when a quest or task is renamed or deleted.
//
// Quests whose time isn't tracked ("Track time" off) are only ticked off: they
// can't be focused on.
import { db } from '../../db.js';
import { questIdOrNull, instantOrNull, entriesBetween } from './lib.js';
import { courseTitle, TASK_COURSE_JOIN, madeAt, SKEW_MS } from '../../routes/helpers.js';
import { tr } from '../../i18n.js';

export const REMIND_AFTER_MS = 3 * 3600 * 1000; // "still running?" reminder
export const AUTO_STOP_AFTER_MS = 12 * 3600 * 1000; // forgotten timers end here
const MAX_ENTRY_MS = 24 * 3600 * 1000;
const AUTO_STOP_NOTE = 'Stopped automatically after 12 h — adjust it in the log';

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const getEntry = (id) => db.prepare('SELECT * FROM time_entries WHERE id = ?').get(id);
export const runningEntry = () => db.prepare('SELECT * FROM time_entries WHERE ended_at IS NULL LIMIT 1').get() || null;

/** What was ticked off in the quest during this focus session: tasks, then routines. */
function workedOff(e) {
  if (!e.quest_id || e.task_id) return [];
  const span = [e.started_at, e.ended_at || new Date().toISOString()];
  const during = (col) => `strftime('%s', ${col}) BETWEEN strftime('%s', ?) AND strftime('%s', ?)`;
  return [
    ...db.prepare(`SELECT title FROM tasks WHERE quest_id = ? AND done = 1 AND kind != 'exam' AND ${during('completed_at')} ORDER BY completed_at`).all(e.quest_id, ...span),
    ...db.prepare(`SELECT r.name AS title FROM routine_logs l JOIN routines r ON r.id = l.routine_id WHERE r.quest_id = ? AND l.done = 1 AND ${during('l.logged_at')} ORDER BY l.logged_at`).all(e.quest_id, ...span),
  ].map((x) => x.title);
}

/** An entry with its quest's colour/title and its task's done flag, for the client. */
function withInfo(e) {
  if (!e) return null;
  const q = e.quest_id ? db.prepare('SELECT title, color, icon FROM quests WHERE id = ?').get(e.quest_id) : null;
  const t = e.task_id ? db.prepare('SELECT done FROM tasks WHERE id = ?').get(e.task_id) : null;
  return { ...e, did: workedOff(e), quest_title: q?.title ?? null, quest_color: q?.color ?? null, quest_icon: q?.icon ?? null, task_done: t ? !!t.done : null };
}

/** Stop the running timer at `endMs` (never before it started). Returns the stopped entry or null. */
export function stopRunning(endMs = Date.now(), note = null) {
  const cur = runningEntry();
  if (!cur) return null;
  const end = Math.max(Date.parse(cur.started_at), Math.min(endMs, Date.now()));
  if (note) db.prepare('UPDATE time_entries SET ended_at = ?, note = ? WHERE id = ?').run(iso(end), note, cur.id);
  else db.prepare('UPDATE time_entries SET ended_at = ? WHERE id = ?').run(iso(end), cur.id);
  return getEntry(cur.id);
}

/** A task was completed: its timer, if it's the running one, ends then too. */
export function stopForTask(taskId, at = Date.now()) {
  const cur = runningEntry();
  if (cur?.task_id === Number(taskId) && at >= Date.parse(cur.started_at) - SKEW_MS) stopRunning(at);
}

/** Task/quest/title of a new entry: from the task when one is given. */
function subject(body) {
  const taskId = body?.task_id ? Number(body.task_id) : null;
  const task = taskId ? db.prepare(`SELECT t.id, t.title, t.quest_id, c.name AS course_name FROM tasks t ${TASK_COURSE_JOIN} WHERE t.id = ?`).get(taskId) : null;
  if (taskId && !task) return { error: 'task not found' };
  const questId = 'quest_id' in (body || {}) ? questIdOrNull(body.quest_id) : task?.quest_id ?? null;
  const quest = questId ? db.prepare('SELECT title FROM quests WHERE id = ?').get(questId)?.title : '';
  const title = String(body?.title ?? '').trim().slice(0, 200) || (task ? courseTitle(task.title, task.course_name) : quest);
  if (!task && !title) return { error: 'pick a quest or give the time a title' };
  return { task_id: task?.id ?? null, quest_id: questId, title };
}

/** Background job: end timers that were clearly forgotten. */
export function autoStopForgotten(now = Date.now()) {
  const cur = runningEntry();
  if (!cur || now - Date.parse(cur.started_at) < AUTO_STOP_AFTER_MS) return null;
  const end = Date.parse(cur.started_at) + AUTO_STOP_AFTER_MS;
  db.prepare('UPDATE time_entries SET ended_at = ?, note = ? WHERE id = ?').run(iso(end), AUTO_STOP_NOTE, cur.id);
  console.log(`[quests] stopped a forgotten timer (${cur.title})`);
  return getEntry(cur.id);
}

/** Notification hook item: a timer that has been running for a long time. */
export function timerReminders({ now }) {
  const cur = runningEntry();
  if (!cur) return [];
  const ran = now - Date.parse(cur.started_at);
  if (ran < REMIND_AFTER_MS) return [];
  const hours = Math.floor(ran / 3600000);
  return [
    {
      key: `quests:timer:${cur.id}`,
      title: tr('Timer still running'),
      message: tr('“{title}” has been running for {hours} h. Forgot to stop it? It stops by itself after 12 h.', { title: cur.title || tr('Untitled'), hours }),
      tag: 'stopwatch',
      href: '#/quests/home',
    },
  ];
}

/** Validate a start/end pair (ms). Returns an error message or null. */
function checkRange(start, end) {
  if (!Number.isFinite(start)) return 'invalid start time';
  if (start > Date.now() + SKEW_MS) return 'the start is in the future';
  if (end === null) return null;
  if (!Number.isFinite(end)) return 'invalid end time';
  if (end <= start) return 'the end must be after the start';
  if (end > Date.now() + SKEW_MS) return 'the end is in the future';
  if (end - start > MAX_ENTRY_MS) return 'an entry can be at most 24 hours';
  return null;
}

export default async function (app) {
  // v1.32 could focus on untracked quests, as a row that was dropped when it ended.
  db.prepare("DELETE FROM time_entries WHERE source = 'quiet'").run();

  // `last` = the most recently stopped entry that can go on (the desktop app's "start again").
  app.get('/api/quests/timer', () => ({
    running: withInfo(runningEntry()),
    last: withInfo(db
        .prepare(
          `SELECT e.* FROM time_entries e LEFT JOIN quests q ON q.id = e.quest_id
            WHERE e.ended_at IS NOT NULL AND (e.quest_id IS NULL OR (q.status = 'active' AND q.track_time = 1))
            ORDER BY e.ended_at DESC, e.id DESC LIMIT 1`
        )
        .get() || null),
    now: new Date().toISOString(),
  }));

  // { quest_id }: focus on a quest. { task_id }: from a desktop app older than
  // v1.32 — never an exam: you study for it through its quest.
  app.post('/api/quests/timer/start', (req, reply) => {
    const body = req.body || {};
    let s;
    const source = body.source === 'focus' ? 'focus' : 'timer';
    if (body.task_id) {
      const kind = db.prepare('SELECT kind FROM tasks WHERE id = ?').get(Number(body.task_id))?.kind;
      if (kind === 'exam') return reply.code(400).send({ error: 'an exam isn’t timed — focus on its quest' });
      s = subject(body);
    } else {
      const q = questIdOrNull(body.quest_id) && db.prepare('SELECT id, title, status, track_time FROM quests WHERE id = ?').get(Number(body.quest_id));
      if (!q) return reply.code(400).send({ error: 'pick a quest to focus on' });
      if (q.status !== 'active') return reply.code(400).send({ error: 'this quest is completed' });
      if (!q.track_time) return reply.code(400).send({ error: 'time isn’t tracked for this quest' });
      s = { task_id: null, quest_id: q.id, title: q.title };
      const cur = runningEntry();
      if (cur && cur.quest_id === q.id && !cur.task_id) return { running: withInfo(cur) }; // already on it
    }
    if (s.error) return reply.code(400).send({ error: s.error });
    const now = madeAt(req);
    // Pressed offline, and a timer was started on another device since: that one stays.
    const newer = runningEntry();
    if (newer && Date.parse(newer.started_at) > now + SKEW_MS) return { running: withInfo(newer) };
    const entry = db.transaction(() => {
      stopRunning(now);
      const r = db
        .prepare('INSERT INTO time_entries (task_id, quest_id, title, started_at, ended_at, source) VALUES (?, ?, ?, ?, NULL, ?)')
        .run(s.task_id, s.quest_id, s.title, iso(now), source);
      return getEntry(r.lastInsertRowid);
    })();
    return { running: withInfo(entry) };
  });

  // Optional { ended_at } (e.g. the end of a Pomodoro round), never in the future.
  app.post('/api/quests/timer/stop', (req) => {
    const ended = instantOrNull(req.body?.ended_at);
    const pressed = madeAt(req);
    const at = ended ? Date.parse(ended) : pressed;
    const cur = runningEntry();
    // Pressed offline before this timer was started (on another device): not for this one.
    if (cur && pressed < Date.parse(cur.started_at) - SKEW_MS) return { stopped: null, running: withInfo(cur) };
    if (!cur) {
      // Pressed offline, but the timer ran into the 12 h limit before that arrived: end it when it was pressed.
      const auto = db
        .prepare('SELECT * FROM time_entries WHERE note = ? AND started_at <= ? AND ended_at > ? ORDER BY id DESC LIMIT 1')
        .get(AUTO_STOP_NOTE, iso(at), iso(at));
      if (!auto) return { stopped: null, running: null };
      db.prepare("UPDATE time_entries SET ended_at = ?, note = '' WHERE id = ?").run(iso(at), auto.id);
      return { stopped: withInfo(getEntry(auto.id)), running: null };
    }
    return { stopped: withInfo(stopRunning(at)), running: null };
  });

  // The log: entries overlapping [from, to) (ISO instants).
  app.get('/api/quests/entries', (req, reply) => {
    const from = instantOrNull(req.query.from);
    const to = instantOrNull(req.query.to);
    if (!from || !to) return reply.code(400).send({ error: 'from and to are required' });
    return entriesBetween(from, to).map(withInfo);
  });

  // Log time by hand: { quest_id (+ title), started_at, ended_at, note }; or a task_id.
  app.post('/api/quests/entries', (req, reply) => {
    const s = subject(req.body);
    if (s.error) return reply.code(400).send({ error: s.error });
    const start = Date.parse(instantOrNull(req.body?.started_at) || '');
    const end = Date.parse(instantOrNull(req.body?.ended_at) || '');
    const err = checkRange(start, Number.isFinite(end) ? end : NaN);
    if (err) return reply.code(400).send({ error: err });
    const r = db
      .prepare("INSERT INTO time_entries (task_id, quest_id, title, started_at, ended_at, source, note) VALUES (?, ?, ?, ?, ?, 'manual', ?)")
      .run(s.task_id, s.quest_id, s.title, iso(start), iso(end), String(req.body?.note ?? '').slice(0, 500));
    return withInfo(getEntry(r.lastInsertRowid));
  });

  // Fix an entry: { started_at, ended_at, quest_id, task_id, title, note }. A
  // running entry can only move its start. task_id links time that was logged
  // on a quest alone to the task made from it afterwards (or unlinks: null).
  app.patch('/api/quests/entries/:id', (req, reply) => {
    const cur = getEntry(Number(req.params.id));
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const body = req.body || {};
    const fields = {};
    if ('started_at' in body) fields.started_at = instantOrNull(body.started_at);
    if ('ended_at' in body && cur.ended_at) fields.ended_at = instantOrNull(body.ended_at);
    if ('quest_id' in body) fields.quest_id = questIdOrNull(body.quest_id);
    if ('task_id' in body) {
      const taskId = body.task_id == null || body.task_id === '' ? null : Number(body.task_id);
      if (taskId !== null && !db.prepare('SELECT 1 AS x FROM tasks WHERE id = ?').get(taskId)) return reply.code(400).send({ error: 'task not found' });
      fields.task_id = taskId;
    }
    if ('title' in body) {
      const title = String(body.title ?? '').trim().slice(0, 200);
      if (!title) return reply.code(400).send({ error: 'the title cannot be empty' });
      fields.title = title;
    }
    if ('note' in body) fields.note = String(body.note ?? '').slice(0, 500);
    if ('started_at' in fields && !fields.started_at) return reply.code(400).send({ error: 'invalid start time' });
    if ('ended_at' in fields && !fields.ended_at) return reply.code(400).send({ error: 'invalid end time' });
    const start = Date.parse(fields.started_at ?? cur.started_at);
    const end = cur.ended_at ? Date.parse(fields.ended_at ?? cur.ended_at) : null;
    // Only new times are checked: a stopwatch pressed twice leaves an entry of 0 seconds that can still be renamed.
    const moved = start !== Date.parse(cur.started_at) || (cur.ended_at && end !== Date.parse(cur.ended_at));
    const err = moved && checkRange(start, end);
    if (err) return reply.code(400).send({ error: err });
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    db.prepare(`UPDATE time_entries SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(fields), cur.id);
    return withInfo(getEntry(cur.id));
  });

  app.delete('/api/quests/entries/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM time_entries WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
}

