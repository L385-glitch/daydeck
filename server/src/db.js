import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROADMAP } from './data/roadmap.js';
import { SEED_RECIPES } from './data/recipes/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'app.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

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

CREATE TABLE IF NOT EXISTS shopping_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  done         INTEGER NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS recipes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  emoji       TEXT NOT NULL DEFAULT '🍽️',
  category    TEXT NOT NULL DEFAULT 'dinner',
  diet        TEXT NOT NULL DEFAULT '[]',
  ingredients TEXT NOT NULL DEFAULT '[]',
  steps       TEXT NOT NULL DEFAULT '[]',
  time        INTEGER NOT NULL DEFAULT 30,
  servings    INTEGER NOT NULL DEFAULT 2,
  kcal        INTEGER,
  protein     REAL,
  carbs       REAL,
  fat         REAL,
  tags        TEXT NOT NULL DEFAULT '[]',
  season      TEXT NOT NULL DEFAULT 'all',
  source      TEXT NOT NULL DEFAULT 'seed',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS recipe_likes (
  recipe_id INTEGER PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE,
  liked_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS cook_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id  INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  servings   INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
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
CREATE INDEX IF NOT EXISTS idx_recipes_category ON recipes(category);
CREATE INDEX IF NOT EXISTS idx_cook_log       ON cook_log(recipe_id, date);
CREATE INDEX IF NOT EXISTS idx_work_blocks    ON work_blocks(day);
`);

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
  // Semester type a roadmap module is offered in: 'HS', 'FS', 'BEIDE' (both) or '' (calendar courses).
  if (!cols.has('offer')) db.exec("ALTER TABLE courses ADD COLUMN offer TEXT NOT NULL DEFAULT ''");
  // 1 = module also counts toward the QSQ Digitalisierung qualification (dual membership).
  if (!cols.has('qsq')) db.exec('ALTER TABLE courses ADD COLUMN qsq INTEGER NOT NULL DEFAULT 0');
  // Credit points of a roadmap module (default 3; Projektarbeit = 6 -> two planner slots).
  if (!cols.has('ects')) db.exec('ALTER TABLE courses ADD COLUMN ects INTEGER NOT NULL DEFAULT 3');
  // FHNW grade (1–6, 6 = best) the user enters for a completed course; NULL = no grade yet.
  if (!cols.has('grade')) db.exec('ALTER TABLE courses ADD COLUMN grade REAL');
}

// Migration: tasks — repeat frequency (daily/weekly/monthly); completing rolls the due date forward
// kind (task/deadline/exam) + source tag (e.g. 'study' for the Today study widget)
{
  const cols = new Set(db.prepare("PRAGMA table_info(tasks)").all().map((c) => c.name));
  if (!cols.has('repeat')) db.exec('ALTER TABLE tasks ADD COLUMN repeat TEXT');
  if (!cols.has('kind')) db.exec("ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'task'");
  if (!cols.has('source')) db.exec("ALTER TABLE tasks ADD COLUMN source TEXT NOT NULL DEFAULT ''");
  // Optional course link (set from the Today study widget); deleting a course
  // unlinks the task instead of removing it.
  if (!cols.has('course_id')) db.exec('ALTER TABLE tasks ADD COLUMN course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL');
  // Study entries mirrored to CalDAV: optional end time, and where the event lives.
  if (!cols.has('due_end')) db.exec('ALTER TABLE tasks ADD COLUMN due_end TEXT');
  if (!cols.has('caldav_cal_id')) db.exec('ALTER TABLE tasks ADD COLUMN caldav_cal_id INTEGER');
  if (!cols.has('caldav_href')) db.exec('ALTER TABLE tasks ADD COLUMN caldav_href TEXT');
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

// Migration: shopping_items — source tag (e.g. items added by the cookbook)
{
  const cols = new Set(db.prepare("PRAGMA table_info(shopping_items)").all().map((c) => c.name));
  if (!cols.has('source')) db.exec("ALTER TABLE shopping_items ADD COLUMN source TEXT NOT NULL DEFAULT ''");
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

// Seed the cookbook (idempotent: keyed on recipe name)
{
  const existing = new Set(db.prepare('SELECT name FROM recipes').all().map((r) => r.name.toLowerCase()));
  const ins = db.prepare(
    `INSERT INTO recipes (name, description, emoji, category, diet, ingredients, steps, time, servings, kcal, protein, carbs, fat, tags, season, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed')`
  );
  let added = 0;
  for (const r of SEED_RECIPES) {
    if (existing.has(r.name.toLowerCase())) continue;
    ins.run(
      r.name, r.desc || '', r.emoji || '🍽️', r.cat || 'dinner',
      JSON.stringify(r.diet || []),
      JSON.stringify((r.ing || []).map(([name, qty, unit, opt]) => ({ name, qty, unit, optional: opt === 'opt' }))),
      JSON.stringify(r.steps || []),
      r.time ?? 30, r.serv ?? 2, r.kcal ?? null, r.prot ?? null, r.carbs ?? null, r.fat ?? null,
      JSON.stringify(r.tags || []), r.season || 'all',
    );
    added++;
  }
  if (added) console.log(`[db] seeded ${added} cookbook recipes`);
}

// Migration: rename "SoSe" semester labels to "FS" (Frühjahrssemester)
db.prepare("UPDATE courses SET semester = REPLACE(semester, 'SoSe', 'FS') WHERE semester LIKE 'SoSe%'").run();

// Migration: drop the "planned" status — every not-yet-completed course is "active"
db.prepare("UPDATE courses SET status = 'active' WHERE status = 'planned'").run();

// Seed the study plan roadmap (idempotent: keyed on name within source='roadmap')
{
  const existing = new Set(
    db.prepare("SELECT name FROM courses WHERE source = 'roadmap'").all().map((r) => r.name.toLowerCase())
  );
  const groupColor = Object.fromEntries(ROADMAP.groups.map((g) => [g.name, g.color]));
  // Migration: fix group-name typo introduced in the roadmap seed.
  db.prepare("UPDATE courses SET module_group = 'Betriebswirtschaft, Methodik, Soft Skills' WHERE module_group = 'Betriebwirtschaft, Methodik, Soft Skills'").run();

  // Migration: study_plan_slots.span (6-ECTS modules occupy two adjacent slots).
{
  const slotCols = db.prepare('PRAGMA table_info(study_plan_slots)').all().map((r) => r.name);
  if (!slotCols.includes('span')) db.exec('ALTER TABLE study_plan_slots ADD COLUMN span INTEGER NOT NULL DEFAULT 1');
}

  const ins = db.prepare(
    "INSERT INTO courses (name, code, semester, color, status, source, module_group, roadmap_sem, offer, qsq, ects) VALUES (?, ?, ?, ?, 'active', 'roadmap', ?, ?, ?, ?, ?)"
  );
  let added = 0;
  for (const c of ROADMAP.courses) {
    if (existing.has(c.name.toLowerCase())) continue;
    ins.run(c.name, c.code || '', c.sem ? ROADMAP.semesters[c.sem] : '', groupColor[c.group] || '#64748b', c.group, c.sem ?? null, c.offer || '', c.qsq ? 1 : 0, c.ects ?? 3);
    existing.add(c.name.toLowerCase());
    added++;
  }
  if (added) console.log(`[db] seeded ${added} roadmap courses (${ROADMAP.program})`);
}

// Keep roadmap course colors and offers in sync with the data file (single
// source of truth: ROADMAP). Runs on every start, so palette/offer corrections
// propagate to already-seeded rows.
{
  const groupColor = Object.fromEntries(ROADMAP.groups.map((g) => [g.name, g.color]));
  const metaByName = Object.fromEntries(
    ROADMAP.courses.map((c) => [c.name.toLowerCase(), { offer: c.offer || '', qsq: c.qsq ? 1 : 0, ects: c.ects ?? 3 }])
  );
  let fixed = 0;
  for (const r of db.prepare("SELECT id, name, module_group, color, offer, qsq, ects FROM courses WHERE source = 'roadmap'").all()) {
    const wantColor = groupColor[r.module_group];
    const meta = metaByName[r.name.toLowerCase()];
    const newColor = wantColor && r.color !== wantColor ? wantColor : r.color;
    const newOffer = meta && r.offer !== meta.offer ? meta.offer : r.offer;
    const newQsq = meta ? ((r.qsq ? 1 : 0) !== meta.qsq ? meta.qsq : r.qsq) : r.qsq;
    const newEcts = meta && r.ects !== meta.ects ? meta.ects : r.ects;
    if (newColor !== r.color || newOffer !== r.offer || newQsq !== r.qsq || newEcts !== r.ects) {
      db.prepare('UPDATE courses SET color = ?, offer = ?, qsq = ?, ects = ? WHERE id = ?').run(newColor, newOffer, newQsq, newEcts, r.id);
      fixed++;
    }
  }
  if (fixed) console.log(`[db] resynced ${fixed} roadmap course(s) to the plan palette/offers`);
}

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
