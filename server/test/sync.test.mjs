// Full sync (src/sync/): the rules one by one, then thousands of random changes
// on three devices that must end up the same.
// Run: npm run test:sync --workspace server      (SEED=123 repeats one random run,
//      RUNS=500 FROM=5000 tries other ones)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { t, summary } from './harness.mjs';

const { db: original } = await import('../src/db.js');
const { createSync, RANGE } = await import('../src/sync/engine.js');
const { TABLES, LOCAL_TABLES, MIRRORED_TABLES, SYNCED_SETTINGS, LOCAL_SETTINGS } = await import('../src/sync/tables.js');
await import('../src/modules/index.js');

// ---------- devices ----------
let time = Date.parse('2026-12-26T12:00:00Z');
class Device {
  constructor(site, bytes, n, tables) {
    bytes[18] = bytes[19] = 1; // a copy in memory can't use WAL
    this.db = new Database(bytes);
    this.db.pragma('foreign_keys = ON');
    this.sync = createSync(this.db, { now: () => time, tables });
    this.sync.enable({ site, base: n * RANGE });
    this.site = site;
    this.sent = {}; // peer → how far it has our changes
  }
  add(table, row) {
    const id = this.sync.ownId(table);
    const r = id === null ? row : { id, ...row };
    this.db.prepare(`INSERT INTO ${table} (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).run(...Object.values(r));
    return id;
  }
  run(sql, ...args) {
    // The triggers use the real clock; the order of the test's clock is what counts here.
    this.db.prepare(sql).run(...args);
  }
  get(sql, ...args) {
    return this.db.prepare(sql).get(...args);
  }
}
/** Send what `to` doesn't have yet; `lost`: it never arrives. */
function send(from, to, { lost = false } = {}) {
  const m = JSON.parse(JSON.stringify(from.sync.changesFor(to.site, from.sent[to.site] || 0)));
  if (lost) return m;
  to.sync.apply(from.site, m.rows);
  from.sent[to.site] = m.upTo;
  return m;
}
/** Until nobody has anything new. Phones only talk to the computer. */
function settle(pc, ...phones) {
  for (let i = 0; i < 12; i++) {
    let n = 0;
    for (const p of phones) n += send(p, pc).rows.length + send(pc, p).rows.length;
    if (!n) return i;
  }
  throw new Error('never settles');
}
function contents(d) {
  const out = {};
  for (const [name, opt] of Object.entries(TABLES)) {
    const key = opt.key || ['id'];
    out[name] = d.db
      .prepare(`SELECT * FROM ${name} ORDER BY ${key.join(', ')}`)
      .all()
      .filter((r) => name !== 'settings' || SYNCED_SETTINGS.includes(r.key))
      .map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !(opt.skip || []).includes(k))));
  }
  return out;
}
function same(...devices) {
  const first = contents(devices[0]);
  for (const d of devices.slice(1)) for (const [name, rows] of Object.entries(contents(d))) assert.deepEqual(rows, first[name], `${name}: ${d.site} differs from ${devices[0].site}`);
  for (const d of devices) assert.deepEqual(d.db.pragma('foreign_key_check'), [], `${d.site}: broken links`);
}
/** A computer with some data, and phones that start with a copy of it. */
function world(phones = 1, fill = () => {}) {
  const pc = new Device('pc', original.serialize(), 0);
  const made = fill(pc);
  pc.sync.changesFor('nobody');
  const upTo = pc.sync.changesFor('nobody').upTo;
  const list = Array.from({ length: phones }, (_, i) => new Device(`phone${i + 1}`, pc.db.serialize(), i + 1));
  for (const p of list) {
    pc.sent[p.site] = upTo;
    p.sent.pc = p.sync.changesFor('pc').upTo;
  }
  return [pc, ...list, made];
}
const later = () => new Promise((r) => setTimeout(r, 3)); // the triggers' clock counts milliseconds

// ---------- the rules ----------
console.log('the rules');
await t('every table and every setting is decided: synced, or not', () => {
  const names = original.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
  assert.deepEqual(names.filter((n) => !(n in TABLES) && !LOCAL_TABLES.includes(n) && !MIRRORED_TABLES.includes(n)), [], 'add it to src/sync/tables.js');
  const src = fileURLToPath(new URL('../src/', import.meta.url));
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') && !dir.endsWith('sync') ? [path.join(dir, e.name)] : []));
  const code = files(src).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const used = new Set([...code.matchAll(/\b(?:setSetting|setting|delSetting)\(\s*'(\w+)'/g), ...code.matchAll(/const (?:[A-Z_]*KEY|DEFAULT_APPLIED) = '(\w+)'/g)].map((m) => m[1]));
  assert.ok(used.size > 40, 'finds the settings');
  assert.deepEqual([...used].filter((k) => !SYNCED_SETTINGS.includes(k) && !LOCAL_SETTINGS.includes(k)), [], 'add it to src/sync/tables.js');
});
await t('new things on both devices get different numbers, and both have both', () => {
  const [pc, phone] = world();
  const a = pc.add('tasks', { title: 'From the computer' });
  const b = phone.add('tasks', { title: 'From the phone' });
  assert.deepEqual([a, b], [1, RANGE + 1]);
  settle(pc, phone);
  same(pc, phone);
  assert.equal(pc.add('tasks', { title: 'Next' }), 2, 'the computer goes on in its own range');
  pc.run('DELETE FROM tasks WHERE id = 2');
  pc.sync.start(); // restarted
  assert.equal(pc.add('tasks', { title: 'Another' }), 3, 'never the number of something deleted');
});
await t('the same item changed on both: field by field, the later change wins', async () => {
  const [pc, phone] = world(1, (d) => d.add('tasks', { title: 'Report', due: '2026-12-30' }));
  pc.run("UPDATE tasks SET title = 'Lab report' WHERE id = 1");
  phone.run("UPDATE tasks SET due = '2027-01-05', title = 'Rapport' WHERE id = 1");
  await later();
  pc.run("UPDATE tasks SET title = 'Final lab report' WHERE id = 1");
  settle(pc, phone);
  same(pc, phone);
  assert.deepEqual(Object.values(phone.get('SELECT title, due FROM tasks')), ['Final lab report', '2027-01-05']);
});
const notes = (d) => d.db.prepare('SELECT title, body FROM notes ORDER BY id').all().map((n) => `${n.title}: ${n.body}`);
for (const last of ['computer', 'phone']) {
  await t(`the same note written on both (${last} last): the later text stays, the other one becomes a second note, once`, async () => {
    const [pc, phone, tablet] = world(2, (d) => d.add('notes', { title: 'Ideas', body: 'Start' }));
    const write = { computer: () => pc.run("UPDATE notes SET body = 'On the computer'"), phone: () => phone.run("UPDATE notes SET body = 'On the phone'") };
    write[last === 'phone' ? 'computer' : 'phone']();
    await later();
    write[last]();
    settle(pc, phone, tablet);
    same(pc, phone, tablet);
    assert.deepEqual(notes(tablet), [`Ideas: On the ${last}`, `Ideas (other version): On the ${last === 'phone' ? 'computer' : 'phone'}`]);
  });
}
await t('three devices write in the same note: all three texts are kept', async () => {
  const [pc, phone, tablet] = world(2, (d) => d.add('notes', { title: 'Ideas', body: 'Start' }));
  for (const [d, text] of [[phone, 'One'], [pc, 'Two'], [tablet, 'Three']]) {
    d.run('UPDATE notes SET body = ?', text);
    await later();
  }
  settle(pc, phone, tablet);
  same(pc, phone, tablet);
  assert.deepEqual(notes(pc).map((n) => n.split(': ')[1]).sort(), ['One', 'Three', 'Two']);
});
await t('no second note when one device had seen the other’s text, or only boxes were ticked', async () => {
  const [pc, phone] = world(1, (d) => d.add('notes', { title: 'List', body: '- [ ] Milk\n- [ ] Bread' }));
  for (const [d, text] of [[phone, '- [ ] Milk\n- [ ] Bread\n- [ ] Tea'], [pc, '- [ ] Milk'], [phone, 'Nothing left to buy']]) {
    d.run('UPDATE notes SET body = ?', text);
    settle(pc, phone);
  }
  assert.deepEqual(notes(pc), ['List: Nothing left to buy']);
  pc.run("UPDATE notes SET body = '- [ ] Milk\n- [ ] Bread'");
  settle(pc, phone);
  pc.run("UPDATE notes SET body = '- [x] Milk\n- [ ] Bread'");
  await later();
  phone.run("UPDATE notes SET body = '- [ ] Milk\n- [x] Bread'");
  settle(pc, phone);
  same(pc, phone);
  assert.equal(notes(pc).length, 1);
});
for (const [first, name] of [['delete', 'deleted first'], ['change', 'changed first']]) {
  await t(`deleted on one, changed on the other (${name}): the change wins, and it can be deleted again`, async () => {
    const [pc, phone] = world(1, (d) => d.add('tasks', { title: 'Old', notes: 'Keep me' }));
    const del = () => pc.run('DELETE FROM tasks');
    const change = () => phone.run("UPDATE tasks SET title = 'Changed'");
    first === 'delete' ? del() : change();
    await later();
    first === 'delete' ? change() : del();
    settle(pc, phone);
    same(pc, phone);
    assert.deepEqual(Object.values(pc.get('SELECT title, notes FROM tasks')), ['Changed', 'Keep me']);
    phone.run('DELETE FROM tasks');
    settle(pc, phone);
    same(pc, phone);
    assert.equal(pc.get('SELECT COUNT(*) AS n FROM tasks').n, 0);
  });
}
await t('a new sort order doesn’t bring a deleted task back', () => {
  const [pc, phone] = world(1, (d) => d.add('tasks', { title: 'Gone' }));
  pc.run('DELETE FROM tasks');
  phone.run('UPDATE tasks SET sort_order = 7, moved_count = 1');
  settle(pc, phone);
  same(pc, phone);
  assert.equal(phone.get('SELECT COUNT(*) AS n FROM tasks').n, 0);
});
await t('a routine deleted here and ticked there comes back with all its check-ins', () => {
  const [pc, phone] = world(1, (d) => {
    d.add('routines', { name: 'Bins' });
    d.run("INSERT INTO routine_logs (routine_id, date) VALUES (1, '2026-12-20'), (1, '2026-12-21')");
  });
  pc.run('DELETE FROM routines');
  phone.run("INSERT INTO routine_logs (routine_id, date) VALUES (1, '2026-12-26')");
  settle(pc, phone);
  same(pc, phone);
  assert.equal(pc.get('SELECT COUNT(*) AS n FROM routine_logs').n, 3);
});
await t('a quest that comes back has its tasks again', () => {
  const [pc, phone] = world(1, (d) => {
    d.add('quests', { title: 'Thesis' });
    d.add('tasks', { title: 'Read', quest_id: 1 });
    d.add('tasks', { title: 'Write', quest_id: 1 });
  });
  pc.run('DELETE FROM quests');
  assert.equal(pc.get('SELECT quest_id FROM tasks').quest_id, null);
  phone.run("UPDATE quests SET title = 'Bachelor thesis'");
  settle(pc, phone);
  same(pc, phone);
  assert.equal(pc.get('SELECT COUNT(*) AS n FROM tasks WHERE quest_id = 1').n, 2);
});
await t('a task added to a quest that was deleted elsewhere: the task stays, without the quest', () => {
  const [pc, phone] = world(1, (d) => d.add('quests', { title: 'Old quest' }));
  pc.run('DELETE FROM quests');
  phone.add('tasks', { title: 'New', quest_id: 1 });
  settle(pc, phone);
  same(pc, phone);
  assert.deepEqual(Object.values(pc.get('SELECT title, quest_id FROM tasks')), ['New', null]);
});
await t('the same routine ticked on both counts once; unticked is unticked', () => {
  const [pc, phone] = world(1, (d) => d.add('routines', { name: 'Bins' }));
  for (const d of [pc, phone]) d.run("INSERT INTO routine_logs (routine_id, date) VALUES (1, '2026-12-26')");
  settle(pc, phone);
  same(pc, phone);
  assert.equal(pc.get('SELECT COUNT(*) AS n FROM routine_logs').n, 1);
  phone.run('DELETE FROM routine_logs');
  settle(pc, phone);
  assert.equal(pc.get('SELECT COUNT(*) AS n FROM routine_logs').n, 0);
  pc.run("INSERT INTO routine_logs (routine_id, date) VALUES (1, '2026-12-26')");
  settle(pc, phone);
  same(pc, phone);
  assert.equal(phone.get('SELECT COUNT(*) AS n FROM routine_logs').n, 1);
});
await t('two timers started: the later one runs on, the earlier one ends there', () => {
  const [pc, phone] = world();
  pc.add('time_entries', { title: 'A', started_at: '2026-12-26T10:00:00Z' });
  phone.add('time_entries', { title: 'B', started_at: '2026-12-26T10:30:00Z' });
  settle(pc, phone);
  same(pc, phone);
  assert.deepEqual(pc.db.prepare('SELECT title, ended_at FROM time_entries ORDER BY started_at').all(), [{ title: 'A', ended_at: '2026-12-26T10:30:00Z' }, { title: 'B', ended_at: null }]);
});
await t('accounts, passwords and private calendar links never leave the computer', () => {
  const [pc, phone] = world();
  pc.run("INSERT INTO settings (key, value) VALUES ('caldav_token', 'SECRET1'), ('ntfy_topic', 'SECRET2'), ('weather_place', 'Basel')");
  pc.add('calendars', { name: 'Uni', url: 'https://example.com/SECRET3.ics', sync_token: 'SECRET4' });
  assert.ok(!JSON.stringify(pc.sync.changesFor('phone1', 0)).includes('SECRET'));
  settle(pc, phone);
  assert.equal(phone.get("SELECT value FROM settings WHERE key = 'weather_place'").value, 'Basel');
  assert.deepEqual(Object.values(phone.get('SELECT name, url FROM calendars')), ['Uni', '']);
  phone.sync.apply('pc', [{ t: 'settings', k: ['caldav_url'], e: { pc: 99 }, c: { value: [time * 2, 'pc', 'x'] } }]);
  assert.equal(phone.get("SELECT 1 AS x FROM settings WHERE key = 'caldav_url'"), undefined, 'nor is one accepted');
});
await t('lost, repeated and old messages change nothing about the result', () => {
  const [pc, phone] = world(1, (d) => d.add('tasks', { title: 'A' }));
  phone.run("UPDATE tasks SET title = 'B'");
  const old = send(phone, pc, { lost: true });
  phone.run("UPDATE tasks SET title = 'C'");
  phone.add('tasks', { title: 'D' });
  settle(pc, phone);
  pc.sync.apply('phone1', old.rows);
  pc.sync.apply('phone1', old.rows);
  same(pc, phone);
  assert.equal(pc.get('SELECT title FROM tasks WHERE id = 1').title, 'C');
});
await t('an older app keeps what it doesn’t know, passes on the rest, and catches up after its update', () => {
  const [pc, phone] = world(1, (d) => d.add('tasks', { title: 'A' }));
  pc.db.exec("ALTER TABLE tasks ADD COLUMN mood TEXT NOT NULL DEFAULT 'fine'");
  pc.sync.start();
  pc.run("UPDATE tasks SET mood = 'great'");
  pc.add('tasks', { title: 'New', mood: 'good' });
  phone.run("UPDATE tasks SET title = 'Edited on the old app'");
  settle(pc, phone);
  assert.deepEqual(pc.db.prepare('SELECT title, mood FROM tasks ORDER BY id').all(), [{ title: 'Edited on the old app', mood: 'great' }, { title: 'New', mood: 'good' }]);
  assert.equal(phone.get('SELECT COUNT(*) AS n FROM tasks').n, 2);
  phone.db.exec("ALTER TABLE tasks ADD COLUMN mood TEXT NOT NULL DEFAULT 'fine'"); // the update
  phone.sync.start();
  same(pc, phone);
});
await t('a phone whose clock is wrong still can’t undo what it has seen', async () => {
  const [pc, phone] = world(1, (d) => d.add('tasks', { title: 'A' }));
  pc.sync.apply('phone1', [{ t: 'tasks', k: [1], e: { phone1: 1 }, c: { title: [Date.now() + 86400e3, 'phone1', 'From tomorrow'] } }]);
  pc.run("UPDATE tasks SET title = 'After seeing that'");
  settle(pc, phone);
  same(pc, phone);
  assert.equal(phone.get('SELECT title FROM tasks').title, 'After seeing that');
});

// ---------- at random ----------
console.log('at random');
function random(seed) {
  let s = seed >>> 0;
  const r = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0), ((s ^ (s >>> 13)) >>> 0) / 2 ** 32);
  return { n: (max) => Math.floor(r() * max), of: (list) => list[Math.floor(r() * list.length)], chance: (p) => r() < p };
}
function act(d, rnd) {
  const id = (table) => rnd.of([null, ...d.db.prepare(`SELECT id FROM ${table} ORDER BY id`).all().map((x) => x.id)]);
  const word = () => `w${rnd.n(1000)}`;
  const day = () => `2026-12-${10 + rnd.n(15)}`;
  const any = (table) => d.db.prepare(`SELECT id FROM ${table} ORDER BY id`).all().map((x) => x.id);
  const pick = (table) => rnd.of(any(table));
  const actions = {
    task: () => d.add('tasks', { title: word(), quest_id: id('quests'), course_id: id('courses') }),
    quest: () => d.add('quests', { title: word(), area_id: id('quest_areas'), goal_id: id('quest_goals'), exam_task_id: id('tasks') }),
    area: () => d.add('quest_areas', { title: word() }),
    goal: () => d.add('quest_goals', { title: word(), area_id: id('quest_areas') }),
    course: () => d.add('courses', { name: word() }),
    routine: () => d.add('routines', { name: word(), quest_id: id('quests') }),
    note: () => d.add('notes', { title: word(), body: word() }),
    item: () => pick('courses') && d.add('study_items', { title: word(), course_id: pick('courses') }),
    plan: () => d.add('quest_plans', { task_id: id('tasks'), quest_id: id('quests'), day: day() }),
    tick: () => {
      const r = pick('routines');
      if (r) d.run('INSERT INTO routine_logs (routine_id, date) VALUES (?, ?) ON CONFLICT(routine_id, date) DO UPDATE SET done = 1 - done', r, day());
    },
    untick: () => d.run('DELETE FROM routine_logs WHERE routine_id = ? AND date = ?', pick('routines') ?? 0, day()),
    slot: () => {
      const c = pick('courses');
      if (c) d.run('INSERT INTO study_plan_slots (semester, slot, course_id) VALUES (?, ?, ?) ON CONFLICT(semester, slot) DO UPDATE SET course_id = excluded.course_id', rnd.n(3), rnd.n(4), c);
    },
    unslot: () => d.run('DELETE FROM study_plan_slots WHERE semester = ? AND slot = ?', rnd.n(3), rnd.n(4)),
    timer: () => {
      const at = `2026-12-26T${String(10 + rnd.n(10))}:${String(rnd.n(60)).padStart(2, '0')}:00Z`;
      d.run('UPDATE time_entries SET ended_at = ? WHERE ended_at IS NULL', at);
      if (rnd.chance(0.7)) d.add('time_entries', { title: word(), started_at: at, task_id: id('tasks'), quest_id: id('quests') });
    },
    rename: () => {
      const table = rnd.of(['tasks', 'quests', 'courses', 'routines', 'notes', 'quest_areas', 'quest_goals']);
      const col = ['tasks', 'quests', 'notes', 'quest_areas', 'quest_goals'].includes(table) ? 'title' : 'name';
      d.run(`UPDATE ${table} SET ${col} = ? WHERE id = ?`, word(), pick(table) ?? 0);
    },
    write: () => d.run('UPDATE notes SET body = ? WHERE id = ?', word(), pick('notes') ?? 0),
    relink: () => d.run('UPDATE tasks SET quest_id = ?, course_id = ? WHERE id = ?', id('quests'), id('courses'), pick('tasks') ?? 0),
    movePlan: () => d.run('UPDATE quest_plans SET task_id = ? WHERE id = ?', id('tasks'), pick('quest_plans') ?? 0),
    moveItem: () => pick('courses') && d.run('UPDATE study_items SET course_id = ? WHERE id = ?', pick('courses'), pick('study_items') ?? 0),
    sort: () => d.run('UPDATE tasks SET sort_order = ? WHERE id = ?', rnd.n(50), pick('tasks') ?? 0),
    setting: () => d.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', rnd.of(['weather_place', 'language', 'work_weekly_target']), word()),
    unset: () => d.run("DELETE FROM settings WHERE key = 'weather_place'"),
    remove: () => {
      const table = rnd.of(['tasks', 'tasks', 'quests', 'courses', 'routines', 'notes', 'quest_areas', 'quest_goals', 'quest_plans', 'time_entries', 'study_items']);
      d.run(`DELETE FROM ${table} WHERE id = ?`, pick(table) ?? 0);
    },
  };
  const name = rnd.of([...Object.keys(actions), 'remove', 'rename', 'rename', 'tick']);
  // Several things in one go, like the routes do.
  d.db.transaction(() => (actions[name](), rnd.chance(0.15) && actions[rnd.of(Object.keys(actions))]()))();
}
const runs = process.env.SEED ? 1 : Number(process.env.RUNS || 60);
await t(`three devices, ${runs} runs with 400 random changes each, messages get lost and come twice: always the same in the end`, () => {
  for (let i = 0; i < runs; i++) {
    const seed = Number(process.env.SEED || Number(process.env.FROM || 1000) + i);
    const rnd = random(seed);
    const [pc, a, b] = world(2, (d) => {
      for (let k = 0; k < 60; k++) act(d, rnd);
    });
    const all = [pc, a, b];
    const old = [];
    try {
      for (let k = 0; k < 400; k++) {
        act(rnd.of(all), rnd);
        if (rnd.chance(0.12)) {
          const phone = rnd.of([a, b]);
          const [from, to] = rnd.chance(0.5) ? [pc, phone] : [phone, pc];
          old.push([from, to, send(from, to, { lost: rnd.chance(0.3) })]);
        }
        if (old.length && rnd.chance(0.05)) {
          const [from, to, m] = rnd.of(old);
          to.sync.apply(from.site, m.rows);
        }
        if (rnd.chance(0.02)) rnd.of(all).sync.start();
      }
      settle(pc, a, b);
      same(pc, a, b);
      for (const d of all) d.db.close();
    } catch (e) {
      e.stack = `SEED=${seed}: ${e.stack}`;
      throw e;
    }
  }
});
summary();
process.exit();
