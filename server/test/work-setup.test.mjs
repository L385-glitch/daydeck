// Work on a brand-new install: generic contract defaults, ledger starts this week.
// Run from server/: npm run test:work  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { setting } = await imp('db.js');

const routes = {};
const app = new Proxy({}, { get: (_, method) => (url, fn) => (routes[`${method.toUpperCase()} ${url}`] = fn) });
await (await imp('modules/work/routes.js')).default(app);
const call = (method, url, body) => routes[`${method} ${url}`]({ body, query: {} }, { code: () => ({ send: (x) => x }) });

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

console.log('work (new install)');
await t('ledger starts the week Daydeck was first started', async () => {
  const st = await call('GET', '/api/work/settings');
  const w = (await call('GET', '/api/work')).weekly;
  assert.equal(st.ledger_start_week, w.current_week);
  assert.equal(w.weeks.length, 1);
  assert.equal(setting('work_ledger_start'), w.current_week);
});
await t('generic contract: 8 h × 5 days = 40 h weekly target, nothing stored for hours/days', async () => {
  const st = await call('GET', '/api/work/settings');
  assert.equal(st.hours_per_day, 8);
  assert.equal(st.days_per_week, 5);
  assert.equal(st.weekly_target, 40);
  assert.equal(setting('work_hours_per_day'), null);
});
await t('no trace of the old personal start (2026-W40)', async () => {
  const st = await call('GET', '/api/work/settings');
  assert.notEqual(st.ledger_start_week, '2026-W40');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
