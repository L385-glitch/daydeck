import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPendingImport } from './backup.js';
import { forgetSync, numberInserts } from './sync/setup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

// An imported backup (Settings → Data → Import) is swapped in here, before the
// DB is opened; migrations below then bring an older backup up to date.
const imported = applyPendingImport(DATA_DIR);

export const db = new Database(path.join(DATA_DIR, 'app.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Phones with a copy of this database (sync/, test version). Switched off, or
// after a backup was restored, they have to load a new copy.
const phones = process.env.DAYDECK_PHONE === '1';
if (imported || !phones) forgetSync(db);
if (phones) numberInserts(db);

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  notes        TEXT NOT NULL DEFAULT '',
  due          TEXT,
  priority     INTEGER NOT NULL DEFAULT 0,
  kind         TEXT NOT NULL DEFAULT 'task',
  source       TEXT NOT NULL DEFAULT '',
  done         INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS routines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  frequency    TEXT NOT NULL DEFAULT 'daily',
  time_of_day  TEXT NOT NULL DEFAULT 'morning',
  weekday      INTEGER,
  repeat_count  INTEGER,
  repeat_period TEXT,
  sort         INTEGER NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS routine_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  routine_id INTEGER NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 1,
  logged_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (routine_id, date)
);

CREATE TABLE IF NOT EXISTS notes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL DEFAULT '',
  pinned       INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at   TEXT
);

CREATE TABLE IF NOT EXISTS courses (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  code       TEXT NOT NULL DEFAULT '',
  semester   TEXT NOT NULL DEFAULT '',
  color      TEXT NOT NULL DEFAULT '#6366f1',
  status     TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS study_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id  INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'task',
  due        TEXT,
  notes      TEXT NOT NULL DEFAULT '',
  done       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS study_plan_slots (
  semester  INTEGER NOT NULL,
  slot      INTEGER NOT NULL,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  span      INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (semester, slot)
);

CREATE TABLE IF NOT EXISTS projects (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'active',
  links        TEXT NOT NULL DEFAULT '',
  progress     INTEGER NOT NULL DEFAULT 0,
  due          TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at   TEXT
);

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  uid         TEXT NOT NULL,
  calendar_id INTEGER NOT NULL DEFAULT 1,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location    TEXT NOT NULL DEFAULT '',
  start       TEXT NOT NULL,
  end         TEXT,
  all_day     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (calendar_id, uid, start)
);

CREATE TABLE IF NOT EXISTS calendars (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  url            TEXT NOT NULL,
  color          TEXT NOT NULL DEFAULT '#6366f1',
  enabled        INTEGER NOT NULL DEFAULT 1,
  event_count    INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT,
  last_error     TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  key     TEXT NOT NULL UNIQUE,
  title   TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS work_blocks (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  day   TEXT NOT NULL,
  start TEXT NOT NULL,
  stop  TEXT
);

CREATE TABLE IF NOT EXISTS work_adjustments (
  month TEXT PRIMARY KEY,
  hours REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS work_week_nets (
  week TEXT PRIMARY KEY,
  net  REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS work_week_targets (
  week  TEXT PRIMARY KEY,
  hours REAL NOT NULL
);

-- Weekly target over time: each row applies from its week until the next row.
CREATE TABLE IF NOT EXISTS work_target_history (
  from_week TEXT PRIMARY KEY,
  hours     REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_range ON events (start, end);
CREATE INDEX IF NOT EXISTS idx_routine_logs ON routine_logs (routine_id, date);
CREATE INDEX IF NOT EXISTS idx_study_items  ON study_items (course_id, done);
CREATE INDEX IF NOT EXISTS idx_work_blocks    ON work_blocks(day);
`);

// Removed features (Shopping, Cookbook): older databases may still contain
// shopping_items, recipes, recipe_likes and cook_log. They're left untouched
// (migrations never drop data) and nothing reads them anymore.

// Migration: old single-calendar schema (events without calendar_id)
{
  const hasCalId =
    db.prepare("SELECT COUNT(*) AS n FROM pragma_table_info('events') WHERE name = 'calendar_id'").get().n > 0;
  if (!hasCalId) {
    db.exec(`
      CREATE TABLE events_migrated (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        uid         TEXT NOT NULL,
        calendar_id INTEGER NOT NULL DEFAULT 1,
        title       TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        location    TEXT NOT NULL DEFAULT '',
        start       TEXT NOT NULL,
        end         TEXT,
        all_day     INTEGER NOT NULL DEFAULT 0,
        UNIQUE (calendar_id, uid, start)
      );
      INSERT INTO events_migrated (id, uid, calendar_id, title, description, location, start, end, all_day)
        SELECT id, uid, 1, title, description, location, start, end, all_day FROM events;
      DROP TABLE events;
      ALTER TABLE events_migrated RENAME TO events;
      CREATE INDEX IF NOT EXISTS idx_events_range ON events (start, end);
      CREATE INDEX IF NOT EXISTS idx_events_cal   ON events (calendar_id);
    `);
  }
  // Migration: legacy single calendar_url setting -> first calendar row
  const legacyUrl = setting('calendar_url');
  const calCount = db.prepare('SELECT COUNT(*) AS n FROM calendars').get().n;
  if (legacyUrl && calCount === 0) {
    db.prepare('INSERT INTO calendars (name, url) VALUES (?, ?)').run('Google Calendar', legacyUrl);
    delSetting('calendar_url');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_events_cal ON events (calendar_id)');
}

// Migration: CalDAV support — calendars.kind/sync_token, events.href/readonly
{
  const ccols = new Set(db.prepare("PRAGMA table_info(calendars)").all().map((c) => c.name));
  if (!ccols.has('kind')) db.exec("ALTER TABLE calendars ADD COLUMN kind TEXT NOT NULL DEFAULT 'ics'");
  if (!ccols.has('sync_token')) db.exec('ALTER TABLE calendars ADD COLUMN sync_token TEXT');
  const ecol = new Set(db.prepare("PRAGMA table_info(events)").all().map((c) => c.name));
  if (!ecol.has('href')) db.exec('ALTER TABLE events ADD COLUMN href TEXT');
  // readonly=1 rows (expanded recurrences, ICS-feed rows) must never be edited.
  if (!ecol.has('readonly')) db.exec('ALTER TABLE events ADD COLUMN readonly INTEGER NOT NULL DEFAULT 1');
  // CalDAV recurring series: recurring=1 rows belong to a series, recurrence_id is
  // the occurrence's original start (UTC ISO) used to address it on the server.
  if (!ecol.has('recurring')) db.exec('ALTER TABLE events ADD COLUMN recurring INTEGER NOT NULL DEFAULT 0');
  if (!ecol.has('recurrence_id')) db.exec('ALTER TABLE events ADD COLUMN recurrence_id TEXT');
  // The series' RRULE (e.g. FREQ=WEEKLY;COUNT=10) so the editor can show and change it.
  if (!ecol.has('rrule')) db.exec('ALTER TABLE events ADD COLUMN rrule TEXT');
  if (!ecol.has('color')) db.exec('ALTER TABLE events ADD COLUMN color TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS caldav_items (
    calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
    href        TEXT NOT NULL,
    etag        TEXT,
    ical        TEXT NOT NULL,
    PRIMARY KEY (calendar_id, href)
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_caldav_items ON caldav_items (calendar_id)');
  // Renamed in Daydeck: the server's name no longer replaces it.
  if (!ccols.has('name_own')) db.exec('ALTER TABLE calendars ADD COLUMN name_own INTEGER NOT NULL DEFAULT 0');
  // Events of study entries still to be deleted (the server was away, studysync.js).
  db.exec(`CREATE TABLE IF NOT EXISTS caldav_deletes (
    calendar_id INTEGER NOT NULL,
    href        TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (calendar_id, href)
  )`);
}

// Migration: reminders — the to-dos (VTODO) of synced calendars (Apple
// Reminders on a CalDAV account, Nextcloud/openCloud task lists, to-dos in
// feeds). Ticking one off in Daydeck writes back to CalDAV. Lists that hold
// only to-dos are calendars rows with todos_only = 1 (never a target for new
// events). Additive and idempotent.
{
  const ccols = new Set(db.prepare('PRAGMA table_info(calendars)').all().map((c) => c.name));
  if (!ccols.has('todos_only')) db.exec('ALTER TABLE calendars ADD COLUMN todos_only INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS reminders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    calendar_id  INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
    uid          TEXT NOT NULL,
    href         TEXT,
    title        TEXT NOT NULL DEFAULT '',
    description  TEXT NOT NULL DEFAULT '',
    due          TEXT,
    all_day      INTEGER NOT NULL DEFAULT 0,
    done         INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    priority     INTEGER,
    recurring    INTEGER NOT NULL DEFAULT 0,
    UNIQUE (calendar_id, uid)
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders (due)');
}

// Migration: a reminder can have a Daydeck task (made once for an open
// reminder due today or later; kept in step both ways). task_made stops a
// task you deleted from coming back. Additive and idempotent.
{
  const rcols = new Set(db.prepare('PRAGMA table_info(reminders)').all().map((c) => c.name));
  if (!rcols.has('task_id')) db.exec('ALTER TABLE reminders ADD COLUMN task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL');
  if (!rcols.has('task_made')) db.exec('ALTER TABLE reminders ADD COLUMN task_made INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE INDEX IF NOT EXISTS idx_reminders_task ON reminders (task_id)');
  // A reminder gone (deleted on the server, or its calendar removed from
  // Daydeck): its task goes too while it's still open.
  db.exec(`CREATE TRIGGER IF NOT EXISTS reminders_drop_task AFTER DELETE ON reminders
    WHEN OLD.task_id IS NOT NULL
    BEGIN DELETE FROM tasks WHERE id = OLD.task_id AND done = 0 AND source = 'reminder'; END`);
}

// Migration: courses — roadmap columns (source, module_group, roadmap_sem)
{
  const cols = new Set(db.prepare("PRAGMA table_info(courses)").all().map((c) => c.name));
  if (!cols.has('source')) db.exec("ALTER TABLE courses ADD COLUMN source TEXT NOT NULL DEFAULT 'calendar'");
  if (!cols.has('module_group')) db.exec("ALTER TABLE courses ADD COLUMN module_group TEXT NOT NULL DEFAULT ''");
  if (!cols.has('roadmap_sem')) db.exec('ALTER TABLE courses ADD COLUMN roadmap_sem INTEGER');
  if (!cols.has('roadmap_course_id')) db.exec('ALTER TABLE courses ADD COLUMN roadmap_course_id INTEGER');
  // Set once the user assigns a semester by hand; the semester auto-detection
  // then leaves this course alone instead of overwriting the choice.
  if (!cols.has('semester_manual')) db.exec('ALTER TABLE courses ADD COLUMN semester_manual INTEGER NOT NULL DEFAULT 0');
  // The calendar a course was imported from (Study → courses follow the study
  // calendar). NULL = added by hand / from the study plan / unknown: never
  // removed automatically.
  if (!cols.has('calendar_id')) db.exec('ALTER TABLE courses ADD COLUMN calendar_id INTEGER');
  // Semester type a roadmap module is offered in: 'HS', 'FS', 'BEIDE' (both) or '' (calendar courses).
  if (!cols.has('offer')) db.exec("ALTER TABLE courses ADD COLUMN offer TEXT NOT NULL DEFAULT ''");
  // 1 = module also counts toward the QSQ Digitalisierung qualification (dual membership).
  if (!cols.has('qsq')) db.exec('ALTER TABLE courses ADD COLUMN qsq INTEGER NOT NULL DEFAULT 0');
  // Credit points of a roadmap module (default 3; Projektarbeit = 6 -> two planner slots).
  if (!cols.has('ects')) db.exec('ALTER TABLE courses ADD COLUMN ects INTEGER NOT NULL DEFAULT 3');
  // FHNW grade (1–6, 6 = best) the user enters for a completed course; NULL = no grade yet.
  if (!cols.has('grade')) db.exec('ALTER TABLE courses ADD COLUMN grade REAL');
  // A retry of a failed course: the id of the failed attempt (the original).
  // NULL = a first attempt. Study stops after one retry.
  if (!cols.has('retry_of')) db.exec('ALTER TABLE courses ADD COLUMN retry_of INTEGER');
  // Tags (JSON array) replace the QSQ flag; the qsq column stays, kept in sync
  // with the "QSQ Digitalisierung" tag (older images still read it).
  if (!cols.has('tags')) {
    db.exec("ALTER TABLE courses ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'");
    db.prepare(`UPDATE courses SET tags = ? WHERE qsq = 1`).run(JSON.stringify(['QSQ Digitalisierung']));
  }
}

// Migration: tasks — repeat frequency (daily/weekly/monthly); completing rolls the due date forward
// kind (task/deadline/exam) + source tag (e.g. 'study' for the Today study widget)
{
  const cols = new Set(db.prepare("PRAGMA table_info(tasks)").all().map((c) => c.name));
  if (!cols.has('repeat')) db.exec('ALTER TABLE tasks ADD COLUMN repeat TEXT');
  // Monthly tasks: the day they are meant for, when a short month moved the date (31st → 28 Feb). NULL = the due date's day.
  if (!cols.has('repeat_day')) db.exec('ALTER TABLE tasks ADD COLUMN repeat_day INTEGER');
  if (!cols.has('kind')) db.exec("ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'task'");
  if (!cols.has('source')) db.exec("ALTER TABLE tasks ADD COLUMN source TEXT NOT NULL DEFAULT ''");
  // Optional course link (set from the Today study widget); deleting a course
  // unlinks the task instead of removing it.
  if (!cols.has('course_id')) db.exec('ALTER TABLE tasks ADD COLUMN course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL');
  // Study entries mirrored to CalDAV: optional end time, and where the event lives.
  if (!cols.has('due_end')) db.exec('ALTER TABLE tasks ADD COLUMN due_end TEXT');
  if (!cols.has('caldav_cal_id')) db.exec('ALTER TABLE tasks ADD COLUMN caldav_cal_id INTEGER');
  if (!cols.has('caldav_href')) db.exec('ALTER TABLE tasks ADD COLUMN caldav_href TEXT');
  // The event couldn't be written (server away): the UID to try again with. NULL = up to date.
  if (!cols.has('caldav_retry')) db.exec('ALTER TABLE tasks ADD COLUMN caldav_retry TEXT');
}

// Migration: routines — custom repeat schedule (x times per week/month)
{
  const cols = new Set(db.prepare("PRAGMA table_info(routines)").all().map((c) => c.name));
  if (!cols.has('repeat_count')) db.exec('ALTER TABLE routines ADD COLUMN repeat_count INTEGER');
  if (!cols.has('repeat_period')) db.exec('ALTER TABLE routines ADD COLUMN repeat_period TEXT');
}

// Migration: notes — 1 = shown in the interactive checklist widget on the Today page
{
  const cols = new Set(db.prepare("PRAGMA table_info(notes)").all().map((c) => c.name));
  if (!cols.has('widget')) db.exec('ALTER TABLE notes ADD COLUMN widget INTEGER NOT NULL DEFAULT 0');
  // Deleted notes stay in Recently Deleted for 30 days.
  if (!cols.has('deleted_at')) db.exec('ALTER TABLE notes ADD COLUMN deleted_at TEXT');
}

// Migration: work_events (flat start/stop presses) -> work_blocks (paired sessions)
{
  const hasEvents = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'work_events'").get();
  if (hasEvents) {
    const n = db.prepare('SELECT COUNT(*) AS n FROM work_events').get().n;
    if (n > 0) {
      const rows = db.prepare('SELECT type, at, day FROM work_events ORDER BY day ASC, at ASC, id ASC').all();
      const ins = db.prepare('INSERT INTO work_blocks (day, start, stop) VALUES (?, ?, ?)');
      let cur = null;
      for (const r of rows) {
        if (r.type === 'start') {
          if (cur) ins.run(cur.day, cur.start, cur.stop);
          cur = { day: r.day, start: r.at, stop: null };
        } else if (cur) {
          cur.stop = r.at;
          ins.run(cur.day, cur.start, cur.stop);
          cur = null;
        }
      }
      if (cur) ins.run(cur.day, cur.start, cur.stop);
      console.log(`[db] migrated ${n} work_events -> work_blocks`);
    }
    db.exec('DROP TABLE work_events');
  }
}

// Migration: rename "SoSe" semester labels to "FS" (Frühjahrssemester)
db.prepare("UPDATE courses SET semester = REPLACE(semester, 'SoSe', 'FS') WHERE semester LIKE 'SoSe%'").run();

// Migration: drop the "planned" status — every not-yet-completed course is "active"
db.prepare("UPDATE courses SET status = 'active' WHERE status = 'planned'").run();

// Migration: fix group-name typo introduced in the roadmap seed.
db.prepare("UPDATE courses SET module_group = 'Betriebswirtschaft, Methodik, Soft Skills' WHERE module_group = 'Betriebwirtschaft, Methodik, Soft Skills'").run();

// Migration: study_plan_slots.span (6-ECTS modules occupy two adjacent slots).
{
  const slotCols = db.prepare('PRAGMA table_info(study_plan_slots)').all().map((r) => r.name);
  if (!slotCols.includes('span')) db.exec('ALTER TABLE study_plan_slots ADD COLUMN span INTEGER NOT NULL DEFAULT 1');
}

// Migration: Quests section (ROADMAP.md, Phase 4). Tables and columns only;
// nothing reads them until the Quests module exists. Additive and idempotent.
//  - quests: goals that group tasks (a task joins one via tasks.quest_id).
//  - time_entries: the time log (timer runs and manually logged time).
//    task_id/quest_id are snapshots taken when the entry is made, so the log
//    keeps its history when a task is deleted or moved to another quest;
//    title is kept for the same reason. ended_at NULL = timer running, and the
//    partial unique index allows at most one running entry.
//  - tasks.sort_order: manual order within a day (Plan board); 0 = unsorted.
{
  db.exec(`
CREATE TABLE IF NOT EXISTS quests (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  color        TEXT NOT NULL DEFAULT '#6366f1',
  icon         TEXT,
  starts_on    TEXT,
  ends_on      TEXT,
  weekly_hours REAL,
  status       TEXT NOT NULL DEFAULT 'active',
  sort_order   INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at   TEXT
);

CREATE TABLE IF NOT EXISTS time_entries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  quest_id   INTEGER REFERENCES quests(id) ON DELETE SET NULL,
  title      TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  ended_at   TEXT,
  source     TEXT NOT NULL DEFAULT 'timer',
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_time_entries_started ON time_entries (started_at);
CREATE INDEX IF NOT EXISTS idx_time_entries_quest   ON time_entries (quest_id, started_at);
CREATE INDEX IF NOT EXISTS idx_time_entries_task    ON time_entries (task_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_time_entries_running
  ON time_entries ((ended_at IS NULL)) WHERE ended_at IS NULL;
`);
  const cols = new Set(db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name));
  // Deleting a quest unlinks its tasks instead of removing them.
  if (!cols.has('quest_id')) db.exec('ALTER TABLE tasks ADD COLUMN quest_id INTEGER REFERENCES quests(id) ON DELETE SET NULL');
  if (!cols.has('sort_order')) db.exec('ALTER TABLE tasks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_quest ON tasks (quest_id)');
}

// Migration: Quests weekly review (ROADMAP.md, Phase 4, PR 5). Additive.
//  - quest_reviews: one reflection per week (week = its Monday, YYYY-MM-DD);
//    top3 is a JSON list of { title, quest_id, task_id } (task_id once created).
//  - tasks.moved_count: how often an open task's date was pushed to a later
//    day by hand (not by a repeat rolling over) — "tasks you keep moving".
{
  db.exec(`
CREATE TABLE IF NOT EXISTS quest_reviews (
  week       TEXT PRIMARY KEY,
  went_well  TEXT NOT NULL DEFAULT '',
  change     TEXT NOT NULL DEFAULT '',
  top3       TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT
);
`);
  const cols = new Set(db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name));
  if (!cols.has('moved_count')) db.exec('ALTER TABLE tasks ADD COLUMN moved_count INTEGER NOT NULL DEFAULT 0');
}

// Migration: routines can belong to a quest (counted in that quest's weekly
// review). Additive; deleting a quest unlinks its routines.
{
  const cols = new Set(db.prepare('PRAGMA table_info(routines)').all().map((c) => c.name));
  if (!cols.has('quest_id')) db.exec('ALTER TABLE routines ADD COLUMN quest_id INTEGER REFERENCES quests(id) ON DELETE SET NULL');
}

// Migration: more ways to repeat (v1.32, modules/routines/rules.js): several
// weekdays, a day of the month, every n days, weeks or months.
{
  const cols = new Set(db.prepare('PRAGMA table_info(routines)').all().map((c) => c.name));
  for (const [col, type] of [['days', 'TEXT'], ['month_day', 'INTEGER'], ['every_n', 'INTEGER'], ['every_unit', 'TEXT'], ['start_on', 'TEXT']]) {
    if (!cols.has(col)) db.exec(`ALTER TABLE routines ADD COLUMN ${col} ${type}`);
  }
}

// Migration: a quest can come from an exam (Tasks → "Make it a quest", or the
// suggestions on the Quests tab). It keeps the exam's course and the exam
// itself; the exam's date becomes the quest's end. Additive.
{
  const cols = new Set(db.prepare('PRAGMA table_info(quests)').all().map((c) => c.name));
  if (!cols.has('course_id')) db.exec('ALTER TABLE quests ADD COLUMN course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL');
  if (!cols.has('exam_task_id')) db.exec('ALTER TABLE quests ADD COLUMN exam_task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL');
}

// Migration: direction (vertical coherence). Areas of life, each with a
// 5-year vision; goals (this year / semester) in an area; a quest can belong
// to a goal, or directly to an area. Tasks belong to quests as before, so a
// task's "why" is task → quest → goal → area. An area of kind 'study' also
// collects quests linked to a course. Every link is optional and SET NULL
// on delete. Additive and idempotent.
{
  db.exec(`
CREATE TABLE IF NOT EXISTS quest_areas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  vision     TEXT NOT NULL DEFAULT '',
  color      TEXT NOT NULL DEFAULT '#6366f1',
  icon       TEXT,
  kind       TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS quest_goals (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id      INTEGER REFERENCES quest_areas(id) ON DELETE SET NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  target_date  TEXT,
  status       TEXT NOT NULL DEFAULT 'active',
  sort_order   INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at   TEXT
);
`);
  const cols = new Set(db.prepare('PRAGMA table_info(quests)').all().map((c) => c.name));
  if (!cols.has('goal_id')) db.exec('ALTER TABLE quests ADD COLUMN goal_id INTEGER REFERENCES quest_goals(id) ON DELETE SET NULL');
  if (!cols.has('area_id')) db.exec('ALTER TABLE quests ADD COLUMN area_id INTEGER REFERENCES quest_areas(id) ON DELETE SET NULL');
}

// Migration: is time tracked on a quest (v1.30)? 1 = its tasks have a ▶ and it
// shows hours; 0 = its tasks are just ticked off. Existing quests: tracked.
{
  const cols = new Set(db.prepare('PRAGMA table_info(quests)').all().map((c) => c.name));
  if (!cols.has('track_time')) db.exec('ALTER TABLE quests ADD COLUMN track_time INTEGER NOT NULL DEFAULT 1');
}

// Migration: a goal can have a kind. 'exams' marks the "Pass all exams this
// semester" goal that quests made from exams join by themselves (one per
// semester: a new one once the last one's date has passed). Additive and
// idempotent.
{
  const cols = new Set(db.prepare('PRAGMA table_info(quest_goals)').all().map((c) => c.name));
  if (!cols.has('kind')) db.exec('ALTER TABLE quest_goals ADD COLUMN kind TEXT');
}

// Migration: planned focus sessions (Quests → Plan). The Plan tab is a layer
// over the calendar: it plans when to work on a task (or a quest) without
// changing the task's date or any calendar event. start_min/end_min are
// minutes after midnight on `day`; NULL = planned for that day, no time yet.
// A plan goes when its task is deleted; the task stays when a plan is removed.
// Additive and idempotent.
{
  db.exec(`
CREATE TABLE IF NOT EXISTS quest_plans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  quest_id   INTEGER REFERENCES quests(id) ON DELETE SET NULL,
  title      TEXT NOT NULL DEFAULT '',
  day        TEXT NOT NULL,
  start_min  INTEGER,
  end_min    INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_quest_plans_day ON quest_plans (day);
`);
}

// Feedback (Settings → Feedback): what this install sent to the developer
// through the feedback relay (direction 'out') and what came back — replies
// and questions to everyone (direction 'in'). Outgoing rows wait as
// 'pending' until the relay has them, so feedback written offline isn't
// lost. See server/src/feedback.js. Additive and idempotent.
{
  db.exec(`
CREATE TABLE IF NOT EXISTS feedback_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  direction   TEXT NOT NULL,
  kind        TEXT NOT NULL,
  text        TEXT NOT NULL,
  name        TEXT,
  client_id   TEXT,
  remote_id   TEXT UNIQUE,
  reply_to    TEXT,
  quote       TEXT,
  diag        TEXT,
  status      TEXT,
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  sent_at     TEXT,
  read_at     TEXT,
  answered_at TEXT
);
`);
}

// The study plan (program + its courses) is applied by the Study module
// (modules/study/program.js), once, instead of being re-synced here on every
// start.

export const CALENDAR_COLORS = [
  '#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7',
  '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#71717a', '#64748b',
];

export function listCalendars() {
  return db.prepare('SELECT * FROM calendars ORDER BY id ASC').all();
}

export function getCalendar(id) {
  return db.prepare('SELECT * FROM calendars WHERE id = ?').get(id);
}

export function nextColor() {
  const used = new Set(db.prepare('SELECT color FROM calendars').all().map((r) => r.color));
  return CALENDAR_COLORS.find((c) => !used.has(c)) || CALENDAR_COLORS[0];
}

/**
 * The calendar courses are imported from (Study section).
 * Explicit setting wins; otherwise fall back to a calendar that looks
 * like a university calendar by name.
 */
export function studyCalendarId() {
  const id = setting('study_calendar_id');
  if (id) {
    const row = db.prepare('SELECT id FROM calendars WHERE id = ?').get(Number(id));
    if (row) return row.id;
  }
  const fallback = db
    .prepare(
      "SELECT id FROM calendars WHERE enabled = 1 AND (name LIKE '%FHNW%' OR name LIKE '%Uni%' OR name LIKE '%Study%' OR name LIKE '%Studium%') ORDER BY id ASC"
    )
    .get();
  return fallback ? fallback.id : null;
}

/** Bumped whenever calendar events change, so open clients know to reload. */
export function bumpCalendarVersion() {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('calendar_version', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1"
  ).run();
}

export function calendarVersion() {
  return Number(setting('calendar_version') || 0);
}

export function setting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value));
}

export function delSetting(key) {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}
