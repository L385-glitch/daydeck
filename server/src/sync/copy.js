// The first full copy for a phone: this database without what stays here
// (tables.js): accounts, passwords, private calendar links, this computer's own
// state. Only on the computer.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { snapshot } from '../backup.js';
import { db } from '../db.js';
import { eventsFor } from './events.js';
import { sync } from './index.js';
import { LOCAL_TABLES, SYNCED_SETTINGS } from './tables.js';

// What this install has already done once (migrations and the like). The phone
// must know, or it would do it again.
const DONE = ['courses_calendar_backfilled', 'quests_exam_goal_backfill', 'quests_goals_to_areas', 'quests_review_nudge_since', 'study_items_moved', 'study_plan_autoplaced', 'study_plan_slots_per_semester', 'today_layout_default_applied'];

/** → the database file, compressed. `upTo`: every change up to here is in it. */
export function makeCopy({ site, base }) {
  const { upTo } = sync.changesFor(site, Number.MAX_SAFE_INTEGER);
  const file = snapshot(db);
  try {
    const copy = new Database(file);
    copy.pragma('journal_mode = DELETE');
    copy.pragma('foreign_keys = OFF');
    const has = (t) => !!copy.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    // Without the triggers: removing a reminder would remove its task.
    const triggers = copy.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").all();
    for (const t of triggers) copy.exec(`DROP TRIGGER "${t.name}"`);
    for (const t of LOCAL_TABLES) if (has(t)) copy.exec(`DELETE FROM ${t}`);
    // Only what's on a list goes along, so something new can't slip out.
    const keep = [...SYNCED_SETTINGS, ...DONE];
    copy.prepare(`DELETE FROM settings WHERE key NOT IN (${keep.map(() => '?').join(', ')})`).run(...keep);
    copy.exec("UPDATE calendars SET url = '', sync_token = NULL, last_error = NULL");
    copy.exec("DELETE FROM sync_pending; DELETE FROM sync_state WHERE k LIKE 'acked %' OR k LIKE 'got %' OR k LIKE 'told %' OR k LIKE 'events%'");
    const set = copy.prepare('INSERT INTO sync_state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
    for (const [k, v] of Object.entries({ site, base, seq: 0, computer: sync.site, [`acked ${sync.site}`]: upTo, events: JSON.stringify(eventsFor().all), applying: 0 })) set.run(k, v);
    for (const t of triggers) copy.exec(t.sql);
    copy.exec('VACUUM'); // deleted things are still in the file until now
    copy.close();
    return { upTo, bytes: zlib.gzipSync(fs.readFileSync(file), { level: 6 }) };
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
}
