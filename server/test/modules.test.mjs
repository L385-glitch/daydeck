// Module registry: existing-vs-new install rule, toggles, 404 gate, notifications.
// Run from server/: npm run test:modules  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setting, delSetting } = await imp('db.js');
const mods = await imp('modules/index.js');

// Minimal stand-in for Fastify with encapsulated scopes: hooks added in a
// scope apply to the routes registered in it (and in its children).
const routes = {};
function makeScope(hooks) {
  const scope = { hooks: [...hooks] };
  for (const m of ['get', 'post', 'put', 'patch', 'delete'])
    scope[m] = (url, fn) => (routes[`${m.toUpperCase()} ${url}`] = { fn, hooks: scope.hooks });
  scope.addHook = (name, fn) => name === 'onRequest' && scope.hooks.push(fn);
  scope.register = async (plugin) => plugin(makeScope(scope.hooks));
  return scope;
}
async function call(method, url, body) {
  const route = routes[`${method} ${url.split('?')[0]}`];
  assert.ok(route, `route ${method} ${url} exists`);
  let code = 200;
  let sent;
  const reply = { code: (c) => ((code = c), reply), send: (x) => ((sent = x), reply) };
  const [p, qs] = url.split('?');
  const req = { body, query: Object.fromEntries(new URLSearchParams(qs || '')), params: {} };
  for (const h of route.hooks) {
    await h(req, reply);
    if (sent !== undefined) return { code, body: sent };
  }
  const out = await route.fn(req, reply);
  return { code, body: sent !== undefined ? sent : out };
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
const enabledIds = () => mods.enabledModules().map((m) => m.id);
const ALL = mods.MODULES.map((m) => m.id);
// "Everything on" for existing installs leaves opt-in modules (Quests) off.
const LEGACY = mods.MODULES.filter((m) => !m.optIn).map((m) => m.id);
const CORE = mods.MODULES.filter((m) => m.core).map((m) => m.id);
const reset = () => {
  delSetting('enabled_modules');
  delSetting('setup_done');
};

console.log('install detection');
await t('a fresh DB (only the seeded study plan) counts as a new install', async () => {
  const { applyTemplate } = await imp('modules/study/program.js');
  const { getTemplate, FHNW_TEMPLATE_ID } = await imp('data/templates/index.js');
  applyTemplate(getTemplate(FHNW_TEMPLATE_ID)); // a seeded plan alone is not user data
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM courses WHERE source = 'roadmap'").get().n > 0, 'roadmap seeded');
  assert.equal(mods.hasExistingData(), false);
});
await t('new install: new-install defaults, setup screen pending', () => {
  mods.initModules();
  assert.deepEqual(enabledIds(), mods.defaultModulesForNewInstall());
  assert.deepEqual(enabledIds(), CORE, 'new installs start with core only');
  assert.ok(!enabledIds().includes('work') && !enabledIds().includes('notes'));
  assert.ok(enabledIds().includes('quests'), 'Quests is core: on for new installs');
  assert.equal(mods.setupDone(), false);
});
await t('initModules is idempotent (keeps the stored choice)', () => {
  mods.setEnabledModules(['work']);
  mods.initModules();
  assert.ok(enabledIds().includes('work') && !enabledIds().includes('notes'));
});
await t('existing install (has data, no setting): everything on, no setup screen', () => {
  reset();
  db.prepare("INSERT INTO tasks (title) VALUES ('existing')").run();
  assert.equal(mods.hasExistingData(), true);
  mods.initModules();
  assert.deepEqual(enabledIds(), LEGACY);
  assert.ok(enabledIds().includes('quests'), 'Quests is core: on after an update too');
  assert.equal(mods.setupDone(), true);
});
await t('a missing or malformed setting means everything on (old behaviour)', () => {
  reset();
  assert.deepEqual(enabledIds(), LEGACY);
  db.prepare("INSERT INTO settings (key, value) VALUES ('enabled_modules', 'not json')").run();
  assert.deepEqual(enabledIds(), LEGACY);
});

console.log('toggles');
await t('core modules stay on, unknown ids are ignored', () => {
  const s = mods.setEnabledModules(['notes', 'nope']);
  assert.deepEqual(enabledIds().sort(), [...CORE, 'notes'].sort());
  assert.equal(s.modules.find((m) => m.id === 'work').enabled, false);
  assert.equal(s.modules.find((m) => m.id === 'calendar').enabled, true);
  assert.deepEqual(JSON.parse(setting('enabled_modules')).sort(), [...CORE, 'notes'].sort());
});
await t('markSetupDone sets the flag', () => {
  reset();
  mods.setEnabledModules(ALL, { markSetupDone: true });
  assert.equal(mods.setupDone(), true);
});

console.log('routes');
const app = makeScope([]);
await (await imp('routes/modules.js')).default(app);
await (await imp('routes/notifications.js')).default(app);
await mods.registerModuleRoutes(app);
await t('disabled module routes answer 404, enabled ones run', async () => {
  mods.setEnabledModules(CORE);
  const off = await call('GET', '/api/work');
  assert.equal(off.code, 404);
  assert.deepEqual(off.body, { error: 'not found' });
  assert.equal((await call('GET', '/api/notes')).code, 404);
  assert.equal((await call('GET', '/api/tasks')).code, 200);
  mods.setEnabledModules([...CORE, 'work']);
  const on = await call('GET', '/api/work');
  assert.equal(on.code, 200);
  assert.ok(on.body && typeof on.body === 'object');
});
await t('switching a module off and on keeps its data', async () => {
  mods.setEnabledModules([...CORE, 'notes']);
  db.prepare("INSERT INTO notes (title, body) VALUES ('keep me', '')").run();
  mods.setEnabledModules(CORE);
  assert.equal((await call('GET', '/api/notes')).code, 404);
  mods.setEnabledModules([...CORE, 'notes']);
  const r = await call('GET', '/api/notes');
  assert.equal(r.code, 200);
  assert.ok(r.body.some((n) => n.title === 'keep me'));
});
await t('GET /api/modules lists every module with its state', async () => {
  const r = await call('GET', '/api/modules');
  assert.equal(r.body.modules.length, ALL.length);
  assert.equal(r.body.modules.find((m) => m.id === 'notes').enabled, true);
  assert.equal(r.body.modules.find((m) => m.id === 'work').enabled, false);
});
await t('PUT /api/modules saves, marks setup done, rejects bad bodies', async () => {
  reset();
  const r = await call('PUT', '/api/modules', { enabled: ['work', 'health'], setup_done: true }); // 'health' was removed: ignored
  assert.equal(r.body.setup_done, true);
  assert.equal(r.body.modules.find((m) => m.id === 'work').enabled, true);
  assert.ok(!r.body.modules.some((m) => m.id === 'health'));
  assert.equal(r.body.modules.find((m) => m.id === 'notes').enabled, false);
  assert.equal((await call('PUT', '/api/modules', { enabled: 'work' })).code, 400);
});

console.log('weather location (Today module)');
await t('a city saved in Settings is used; clear falls back to nothing', async () => {
  assert.equal((await call('GET', '/api/weather/location')).body.location, null);
  assert.deepEqual((await call('GET', '/api/weather')).body, { days: {}, configured: false });
  const r = await call('PUT', '/api/weather/location', { lat: 47.56, lon: 7.59, place: 'Basel, Switzerland' });
  assert.deepEqual(r.body.location, { lat: 47.56, lon: 7.59, place: 'Basel, Switzerland', source: 'settings' });
  assert.equal(setting('weather_place'), 'Basel, Switzerland');
  assert.equal((await call('PUT', '/api/weather/location', { lat: 200, lon: 7 })).code, 400);
  assert.equal((await call('PUT', '/api/weather/location', { clear: true })).body.location, null);
  assert.equal(setting('weather_lat'), null);
});
await t('place search needs at least 2 characters', async () => {
  assert.deepEqual((await call('GET', '/api/weather/search')).body, { results: [] });
});

console.log('version');
await t('GET /api/version: package version in dev, env when built', async () => {
  const { versionInfo, versionLabel } = await imp('version.js');
  const pkg = JSON.parse((await import('node:fs')).readFileSync(path.join(src, '..', 'package.json'), 'utf8'));
  const dev = versionInfo();
  assert.equal(dev.version, pkg.version);
  assert.equal(dev.channel, 'dev');
  process.env.DAYDECK_VERSION = 'v2.0.1';
  process.env.DAYDECK_COMMIT = '3ae5223abcdef';
  assert.deepEqual(versionInfo(), { version: '2.0.1', commit: '3ae5223abcdef', channel: 'release' });
  assert.equal(versionLabel(), 'v2.0.1');
  process.env.DAYDECK_CHANNEL = 'main';
  assert.equal(versionLabel(), 'main · 3ae5223');
  process.env.DAYDECK_CHANNEL = 'desktop';
  assert.equal(versionLabel(), 'v2.0.1 (desktop)');
  delete process.env.DAYDECK_VERSION; delete process.env.DAYDECK_COMMIT; delete process.env.DAYDECK_CHANNEL;
});

console.log('notifications');
await t('GET /api/notifications/due lists due items and marks nothing as sent', async () => {
  db.prepare("INSERT INTO tasks (title, due) VALUES ('overdue for desktop', '2020-01-01')").run();
  const before = db.prepare('SELECT COUNT(*) n FROM notifications').get().n;
  const r = await call('GET', '/api/notifications/due');
  assert.ok(r.body.items.some((i) => i.title === 'Overdue: overdue for desktop' && i.key.startsWith('task:')));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM notifications').get().n, before);
});
await t('due reminders come from enabled modules only', () => {
  const ctx = { today: '2026-01-01', now: Date.now(), dueStatus: () => 'overdue', dueLabel: (d) => d };
  db.prepare("INSERT INTO tasks (title, due) VALUES ('due one', '2025-12-31')").run();
  assert.ok(mods.collectModuleNotifications(ctx).some((n) => n.title.endsWith('due one')));
});

console.log(`\n${passed} passed`);
