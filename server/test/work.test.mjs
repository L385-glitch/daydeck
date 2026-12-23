// Work time routes, called directly (no HTTP server needed).
// Run from server/: npm run test:work  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setSetting } = await imp('db.js');
setSetting('user_tz', 'Europe/Zurich');
setSetting('work_weekly_target', '16.81');

// Minimal stand-in for the Fastify app: collect handlers, call them.
const routes = {};
const app = new Proxy({}, { get: (_, method) => (url, fn) => (routes[`${method.toUpperCase()} ${url}`] = fn) });
await (await imp('modules/work/routes.js')).default(app);
async function call(method, url, body, headers) {
  let code = 200;
  const reply = { code: (c) => ((code = c), reply), send: (x) => ({ __code: code, ...x }) };
  const out = await routes[`${method} ${url}`]({ body, query: {}, headers }, reply);
  return out?.__code ? out : { __code: 200, ...out };
}

let passed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 3).join('\n    ')}`);
    process.exitCode = 1;
  }
}

const H = 3600000;
const r = (x) => Math.round(x * 100) / 100;
const zurichDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date(ms));
const iso = (ms) => new Date(ms).toISOString();
const block = (day, startMs, stopMs) => db.prepare('INSERT INTO work_blocks (day, start, stop) VALUES (?, ?, ?)').run(day, iso(startMs), stopMs ? iso(stopMs) : null);
const clear = () => db.exec('DELETE FROM work_blocks; DELETE FROM work_week_nets; DELETE FROM work_week_targets; DELETE FROM work_adjustments;');

console.log('work');
await t('stop after midnight closes a block started the day before', async () => {
  clear();
  const start = Date.now() - 3 * H; // e.g. 22:00 yesterday
  const day = zurichDay(Date.now() - 24 * H); // yesterday; older blocks are pruned once stopped
  block(day, start, null);
  let w = await call('GET', '/api/work');
  assert.equal(w.open_block.day, day);
  await call('POST', '/api/work/start');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM work_blocks WHERE stop IS NULL').get().n, 1, 'start does not open a second block');
  await call('POST', '/api/work/stop');
  w = await call('GET', '/api/work');
  assert.equal(w.open_block, null);
  const b = db.prepare('SELECT * FROM work_blocks').get();
  assert.equal(b.day, day);
  assert.ok(Math.abs(new Date(b.stop) - new Date(b.start) - 3 * H) < 5000);
});
await t('start and stop made offline count from when they were pressed', async () => {
  const queued = (ms) => ({ 'x-daydeck-queued-ms': String(ms) });
  const near = (isoTime, ms) => assert.ok(Math.abs(Date.parse(isoTime) - ms) < 5000, isoTime);
  const blocks = () => db.prepare('SELECT * FROM work_blocks ORDER BY start').all();
  const now = Date.now();
  clear();
  await call('POST', '/api/work/start', {}, queued(5 * H));
  await call('POST', '/api/work/stop', {}, queued(2 * H));
  assert.equal(blocks().length, 1);
  near(blocks()[0].start, now - 5 * H);
  near(blocks()[0].stop, now - 2 * H);
  assert.equal(blocks()[0].day, zurichDay(now - 5 * H));
  // Overlapping time logged on another device since: counted once.
  await call('POST', '/api/work/start', {}, queued(3 * H));
  near(blocks()[1].start, now - 2 * H);
  // An old stop doesn't end a block that was started after it.
  clear();
  await call('POST', '/api/work/start');
  await call('POST', '/api/work/stop', {}, queued(1 * H));
  assert.equal(blocks()[0].stop, null);
  // Nonsense ages count as now.
  await call('POST', '/api/work/stop', {}, queued('x'));
  near(blocks()[0].stop, now);
  clear();
});
await t("start uses the user's day, not the server's", async () => {
  clear();
  await call('POST', '/api/work/start');
  assert.equal(db.prepare('SELECT day FROM work_blocks').get().day, zurichDay(Date.now()));
  await call('POST', '/api/work/stop');
});
await t('day editor: overnight block ok; overlaps, reversed and too long rejected', async () => {
  clear();
  const day = '2026-11-10';
  const ok = await call('PUT', '/api/work/day', { day, blocks: [{ start: '2026-11-10T21:00:00Z', stop: '2026-11-11T00:30:00Z' }] });
  assert.equal(ok.__code, 200);
  assert.equal(ok.blocks.length, 1);
  const overlap = await call('PUT', '/api/work/day', { day, blocks: [{ start: '2026-11-10T07:00:00Z', stop: '2026-11-10T11:00:00Z' }, { start: '2026-11-10T10:00:00Z', stop: '2026-11-10T12:00:00Z' }] });
  assert.equal(overlap.__code, 400);
  assert.match(overlap.error, /overlap/);
  assert.equal((await call('PUT', '/api/work/day', { day, blocks: [{ start: '2026-11-10T10:00:00Z', stop: '2026-11-10T09:00:00Z' }] })).__code, 400);
  assert.equal((await call('PUT', '/api/work/day', { day, blocks: [{ start: '2026-11-10T10:00:00Z', stop: '2026-11-11T16:00:00Z' }] })).__code, 200, 'left running for 30 hours');
  assert.equal((await call('PUT', '/api/work/day', { day, blocks: [{ start: '2026-11-10T10:00:00Z', stop: '2026-11-18T11:00:00Z' }] })).__code, 400);
  assert.equal((await call('PUT', '/api/work/day', { day: '2099-01-01', blocks: [] })).__code, 400);
});
await t('changing the target keeps finished weeks; "apply to past" recomputes them', async () => {
  clear();
  db.exec('DELETE FROM work_target_history');
  db.prepare("INSERT INTO work_target_history (from_week, hours) VALUES ('2026-W40', 16.81)").run();
  // Last week (Monday + Tuesday): 18 h logged. Anchored on last week's real
  // Monday, so it also works on Sundays (today − 7 days + 1 would be this week).
  const today = zurichDay(Date.now());
  const sinceMon = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const lastMon = Date.parse(`${today}T12:00:00Z`) - (sinceMon + 7) * 864e5;
  const d = zurichDay(lastMon);
  block(d, Date.parse(`${d}T07:00:00Z`), Date.parse(`${d}T16:00:00Z`));
  block(d, Date.parse(`${d}T17:00:00Z`), Date.parse(`${d}T19:00:00Z`)); // 9 + 2 = 11 h
  const d2 = zurichDay(lastMon + 864e5);
  block(d2, Date.parse(`${d2}T07:00:00Z`), Date.parse(`${d2}T14:00:00Z`)); // + 7 = 18 h
  let w = (await call('GET', '/api/work')).weekly;
  const wkOf = (x) => x.weeks.find((k) => !k.current && k.logged_hours > 0);
  let last = wkOf(w);
  // Sum all finished weeks (both days are in last week).
  const loggedLast = w.weeks.filter((k) => !k.current).reduce((s, k) => s + k.logged_hours, 0);
  assert.equal(loggedLast, 18);
  assert.equal(last.target_hours, 16.81);
  await call('PATCH', '/api/work/weekly-targets', { default: 20 });
  w = (await call('GET', '/api/work')).weekly;
  last = wkOf(w);
  assert.equal(last.target_hours, 16.81, 'finished week keeps its target');
  assert.equal(w.weeks.find((k) => k.current).target_hours, 20, 'current week uses the new one');
  await call('PATCH', '/api/work/weekly-targets', { default: 20, apply_to_past: true });
  w = (await call('GET', '/api/work')).weekly;
  last = wkOf(w);
  assert.equal(last.target_hours, 20);
  assert.equal(r(last.overtime_hours), r(last.logged_hours - 20));
});
await t('pruned weeks keep their logged hours and target', async () => {
  clear();
  db.prepare("INSERT INTO work_week_nets (week, net, logged, target) VALUES ('2026-W41', 1.19, 18, 16.81)").run();
  await call('PATCH', '/api/work/weekly-targets', { default: 15 });
  const w = (await call('GET', '/api/work')).weekly;
  const wk = w.weeks.find((k) => k.week === '2026-W41');
  if (wk) {
    assert.equal(wk.logged_hours, 18);
    assert.equal(wk.target_hours, 16.81);
    assert.equal(wk.overtime_hours, 1.19);
  }
  assert.equal(w.weeks_balance_hours, 1.19);
});
await t('adjustments: balance includes them; pre-October ones are rejected but removable', async () => {
  clear();
  db.prepare("INSERT INTO work_adjustments (month, hours) VALUES ('2026-09', 5)").run(); // legacy row
  assert.equal((await call('PUT', '/api/work/adjustments', { month: '2026-10', hours: 2.5 })).__code, 200);
  assert.equal((await call('PUT', '/api/work/adjustments', { month: '2026-09', hours: 3 })).__code, 400);
  const list = await call('GET', '/api/work/adjustments');
  assert.deepEqual(list.adjustments.map((a) => [a.month, a.counted]), [['2026-10', true], ['2026-09', false]]);
  const w = (await call('GET', '/api/work')).weekly;
  assert.equal(w.adjustments_hours, 2.5);
  assert.equal(w.overtime_total_hours, r(w.weeks_balance_hours + 2.5));
  assert.equal((await call('PUT', '/api/work/adjustments', { month: '2026-09', hours: 0 })).__code, 200);
});
await t('a running block is never pruned, even when old', async () => {
  clear();
  block('2026-09-01', Date.parse('2026-09-01T07:00:00Z'), null);
  await call('GET', '/api/work');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM work_blocks').get().n, 1);
  clear();
});
console.log('ledger start (existing install)');
await t('existing install keeps the old contract: 2026-W40 / 2026-10, 8.4 h × 2', async () => {
  const st = await call('GET', '/api/work/settings');
  assert.equal(st.ledger_start_week, '2026-W40');
  assert.equal(st.ledger_start_monday, '2026-09-28');
  assert.equal(st.ledger_start_month, '2026-10');
  assert.equal(st.hours_per_day, 8.4);
  assert.equal(st.days_per_week, 2);
  assert.equal((await call('GET', '/api/work/adjustments')).ledger_start_month, '2026-10');
});
await t('moving the start later hides weeks; moving it back restores them', async () => {
  clear();
  const today = zurichDay(Date.now());
  const sinceMon = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const lastMon = zurichDay(Date.parse(`${today}T12:00:00Z`) - (sinceMon + 7) * 864e5);
  block(lastMon, Date.parse(`${lastMon}T07:00:00Z`), Date.parse(`${lastMon}T17:00:00Z`)); // 10 h
  const before = (await call('GET', '/api/work')).weekly;
  assert.ok(before.weeks.some((k) => !k.current && k.logged_hours === 10));
  const balance = before.weeks_balance_hours;

  const r = await call('PATCH', '/api/work/settings', { ledger_start: today });
  assert.equal(r.__code, 200);
  const later = (await call('GET', '/api/work')).weekly;
  assert.equal(later.ledger_start_week, later.current_week);
  assert.equal(later.weeks.length, 1, 'only the current week is listed');
  assert.equal(later.weeks_balance_hours, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM work_week_nets').get().n, 1, 'snapshot kept while hidden');

  await call('PATCH', '/api/work/settings', { ledger_start: '2026-W40' });
  const back = (await call('GET', '/api/work')).weekly;
  assert.equal(back.weeks_balance_hours, balance);
  clear();
});
await t('ledger start: week keys and dates accepted, junk and future rejected', async () => {
  assert.equal((await call('PATCH', '/api/work/settings', { ledger_start: '2026-10-01' })).ledger_start_week, '2026-W40');
  assert.equal((await call('PATCH', '/api/work/settings', { ledger_start: 'soon' })).__code, 400);
  assert.equal((await call('PATCH', '/api/work/settings', { ledger_start: '2099-01-01' })).__code, 400);
  assert.equal((await call('GET', '/api/work/settings')).ledger_start_week, '2026-W40');
});
await t('adjustments follow the start month', async () => {
  assert.equal((await call('PUT', '/api/work/adjustments', { month: '2026-09', hours: 2 })).__code, 400);
  await call('PATCH', '/api/work/settings', { ledger_start: '2026-W36' }); // Thu 2026-09-03
  assert.equal((await call('GET', '/api/work/adjustments')).ledger_start_month, '2026-09');
  assert.equal((await call('PUT', '/api/work/adjustments', { month: '2026-09', hours: 2 })).__code, 200);
  await call('PUT', '/api/work/adjustments', { month: '2026-09', hours: 0 });
  await call('PATCH', '/api/work/settings', { ledger_start: '2026-W40' });
});
console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
