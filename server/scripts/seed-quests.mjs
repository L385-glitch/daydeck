// Mock data for trying the Quests section (ROADMAP.md, Phase 4) without
// touching real data. Fills a NEW, separate database:
//
//   DATA_DIR=/tmp/daydeck-test npm run seed:quests --workspace server
//   DATA_DIR=/tmp/daydeck-test npm start --workspace server     → http://localhost:3000
//
// It refuses to run without DATA_DIR, on the default dev data folder, and on a
// database that already holds tasks or quests — so it can't touch a real
// app.db (add --force to add to a test database that already has some). The data is the same on every
// run (fixed random seed), dated around the current week.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const force = process.argv.includes('--force');
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : null;
const defaultDir = path.resolve(here, '..', 'data');

function fail(msg) {
  console.error(`seed-quests: ${msg}`);
  process.exit(1);
}
if (!dataDir) fail('set DATA_DIR to a throwaway folder, e.g. DATA_DIR=/tmp/daydeck-test');
if (dataDir === defaultDir) fail(`refusing to seed ${dataDir}: use a separate test folder`);
fs.mkdirSync(dataDir, { recursive: true });

const { db, setting, setSetting } = await import(pathToFileURL(path.join(here, '..', 'src', 'db.js')).href);

const has = (t) => db.prepare(`SELECT 1 AS x FROM ${t} LIMIT 1`).get();
if (!force && (has('tasks') || has('quests'))) fail(`${path.join(dataDir, 'app.db')} already has tasks or quests; use an empty folder (or --force)`);

// ---- deterministic randomness ----
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// ---- local dates around this week ----
const pad = (n) => String(n).padStart(2, '0');
const dayIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const today = new Date();
const monday = addDays(today, -((today.getDay() + 6) % 7));
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
const at = (day, h, m = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
const parseDay = (s) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));

const QUESTS = [
  { title: 'Thesis', icon: '🎓', color: '#6366f1', weekly_hours: 10, description: 'Write and hand in the bachelor thesis.', ends_on: dayIso(addDays(monday, 42)) },
  { title: 'Fitness', icon: '💪', color: '#10b981', weekly_hours: 4, description: 'Three workouts a week.' },
  { title: 'Learn Spanish', icon: '🇪🇸', color: '#f59e0b', weekly_hours: 3, description: 'Reach A2 by summer.' },
  { title: 'Side project', icon: '🛠', color: '#0ea5e9', weekly_hours: null, description: 'Small app for the climbing club.' },
];
const TASKS = {
  Thesis: ['Outline chapter 3', 'Read two papers on sampling', 'Write methods section', 'Fix figure captions', 'Meeting notes for supervisor', 'Run the analysis again'],
  Fitness: ['Gym: legs', 'Run 5 km', 'Gym: upper body', 'Stretching session'],
  'Learn Spanish': ['Duolingo unit 12', 'Watch a Spanish series episode', 'Write 10 new words'],
  'Side project': ['Sketch the booking screen', 'Set up the database', 'Ask Nina for feedback'],
};
const OTHER = ['Pay rent', 'Call the dentist', 'Buy a birthday present', 'Clean the bike'];

const insQuest = db.prepare(
  'INSERT INTO quests (title, icon, color, weekly_hours, description, starts_on, ends_on, status, sort_order, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
const insTask = db.prepare(
  'INSERT INTO tasks (title, due, priority, repeat, quest_id, done, completed_at, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
);
const insEntry = db.prepare(
  "INSERT INTO time_entries (task_id, quest_id, title, started_at, ended_at, source) VALUES (?, ?, ?, ?, ?, ?)"
);

db.transaction(() => {
  const ids = {};
  QUESTS.forEach((q, i) => {
    ids[q.title] = Number(
      insQuest.run(q.title, q.icon, q.color, q.weekly_hours, q.description, dayIso(addDays(monday, -35)), q.ends_on || null, 'active', i + 1, null).lastInsertRowid
    );
  });
  // A finished quest with some history.
  const moved = Number(
    insQuest.run('Move flat', '📦', '#a855f7', null, 'Boxes, address change, handover.', dayIso(addDays(monday, -60)), dayIso(addDays(monday, -14)), 'completed', 0, iso(addDays(monday, -14))).lastInsertRowid
  );
  for (const t of ['Book the van', 'Change address', 'Hand over keys']) {
    insTask.run(t, dayIso(addDays(monday, -20)), 0, null, moved, 1, iso(addDays(monday, -20)), 0);
  }

  // Tasks: spread over last week … next week; past ones mostly done, a few overdue.
  const taskIds = {};
  for (const [quest, titles] of Object.entries(TASKS)) {
    taskIds[quest] = [];
    titles.forEach((title, i) => {
      const offset = Math.floor(rnd() * 14) - 5; // days from Monday: -5 … +8
      const due = rnd() < 0.15 ? null : dayIso(addDays(monday, offset));
      const past = due && due < dayIso(today);
      const done = past && rnd() < 0.7 ? 1 : 0;
      const r = insTask.run(title, due, pick([0, 0, 1, 2, 3]), null, ids[quest], done, done ? iso(at(parseDay(due), 18)) : null, i + 1);
      taskIds[quest].push({ id: Number(r.lastInsertRowid), title });
    });
  }
  insTask.run('Gym session', dayIso(today), 0, 'weekly', ids.Fitness, 0, null, 0); // a repeating one
  OTHER.forEach((t, i) => insTask.run(t, i === 3 ? null : dayIso(addDays(monday, i * 2)), 0, null, null, 0, null, 0));

  // Time log: 5 past weeks + this week up to now, a few sessions per weekday.
  const now = new Date();
  const weight = { Thesis: 0.45, Fitness: 0.2, 'Learn Spanish': 0.15, 'Side project': 0.2 };
  const questFor = () => {
    let x = rnd();
    for (const [q, w] of Object.entries(weight)) if ((x -= w) <= 0) return q;
    return 'Thesis';
  };
  for (let d = addDays(monday, -35); d <= today; d = addDays(d, 1)) {
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    const sessions = weekend ? Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 3);
    let hour = 8 + Math.floor(rnd() * 3);
    for (let s = 0; s < sessions; s++) {
      const quest = questFor();
      const task = pick(taskIds[quest]);
      const start = at(d, hour, pick([0, 10, 15, 30, 45]));
      const minutes = pick([25, 30, 45, 50, 60, 75, 90, 120]);
      const end = new Date(start.getTime() + minutes * 60000);
      if (end > now) break;
      insEntry.run(task.id, ids[quest], task.title, iso(start), iso(end), pick(['timer', 'timer', 'focus', 'manual']));
      hour = end.getHours() + 1 + Math.floor(rnd() * 3);
      if (hour > 20) break;
    }
  }
  // Something without a quest, so "Other" isn't empty.
  insEntry.run(null, null, 'Emails', iso(at(addDays(monday, 1), 17)), iso(at(addDays(monday, 1), 17, 40)), 'manual');
})();

// Switch the Quests section on (next to whatever else is on) and skip the welcome screen.
let enabled = [];
try {
  enabled = JSON.parse(setting('enabled_modules') || '[]');
} catch {
  /* ignore */
}
const core = ['today', 'calendar', 'tasks', 'routines', 'study'];
setSetting('enabled_modules', JSON.stringify([...new Set([...core, ...enabled, 'quests'])]));
setSetting('setup_done', '1');

const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
console.log(`seed-quests: ${n('quests')} quests, ${n('tasks')} tasks, ${n('time_entries')} time entries in ${path.join(dataDir, 'app.db')}`);
console.log(`Start it with: DATA_DIR=${dataDir} npm start --workspace server`);
