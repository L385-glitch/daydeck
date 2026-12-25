// The server's German texts: everything it says to people has one (src/i18n/de.js),
// error messages are translated on their way out, notifications where they're made.
// Run from server/: npm run test:modules  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import de from '../src/i18n/de.js';
import { language, setLanguage, tr, trError } from '../src/i18n.js';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
const code = files(SRC).filter((f) => !f.includes(`${path.sep}i18n`) && !f.includes(`${path.sep}data${path.sep}`)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');

// Only for whoever writes a program against the API, never shown in the app.
const TECHNICAL = /`|YYYY|must be an? (list|array)|must be (track|desktop|shown)|array is required|^(not found|nothing to update|unknown language|index required|text required|from and to are required)$|(calendar_id|course_id|Monday\)).* required|_per_|^lat must|^layout must|^Stored |^Unknown |^Not a date$|^relay answered|^due must|^No such|^"/;
const shape = (s) => s.replace(/\$\{[^}]*\}|\{\w+\}/g, '{}');
const known = new Set(Object.keys(de).map(shape));

// ---- every tr('…') and every error message is there ----
const missing = [];
for (const m of code.matchAll(/\btr\(\s*'((?:[^'\\]|\\.)*)'/g)) if (!(m[1].replace(/\\'/g, "'") in de)) missing.push(m[1]);
const errors = [...code.matchAll(/(?:\berror: |new Error\()(?:'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`)/g)].map((m) => m[1] ?? m[2]);
assert.ok(errors.length > 80, 'finds the error messages');
for (const e of errors) if (e && !TECHNICAL.test(e) && !known.has(shape(e))) missing.push(e);
assert.deepEqual([...new Set(missing)], [], 'not in src/i18n/de.js');
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
for (const [en, text] of Object.entries(de)) {
  assert.equal(holes(text), holes(en), `different {names}: ${en}`);
  assert.ok(!/[ß„“]/.test(text), `Swiss spelling: ${text}`);
}

// ---- never chosen = English; then the setting decides ----
assert.equal(language(), null);
assert.equal(tr('Due today'), 'Due today');
assert.equal(trError('Calendar not found'), 'Calendar not found');
assert.equal(setLanguage('fr'), false);
assert.ok(setLanguage('de'));
assert.equal(tr('Due today'), 'Heute fällig');
assert.equal(trError('grade must be a number between 1 and 6'), 'Die Note muss eine Zahl zwischen 1 und 6 sein');
assert.equal(
  trError('The new link couldn’t be loaded, so the old one stays. Calendar fetch failed: HTTP 404'),
  'Der neue Link liess sich nicht laden, darum bleibt der alte. Der Kalender liess sich nicht laden: HTTP 404',
  'an error inside an error'
);
assert.equal(trError('getaddrinfo ENOTFOUND x'), 'getaddrinfo ENOTFOUND x', 'unknown ones stay as they are');

// ---- through the real routes ----
const { default: registerRoutes } = await import('../src/routes/index.js');
const app = Fastify();
await app.register(registerRoutes);
const call = async (method, url, payload) => (await app.inject({ method, url, payload })).json();
assert.equal((await call('GET', '/api/modules')).language, 'de');
assert.equal((await call('POST', '/api/tasks', { title: '' })).error, 'Der Titel fehlt');
assert.equal((await call('PUT', '/api/language', { language: 'xx' })).error, 'unknown language');
const { collectDue } = await import('../src/notify.js');
const { db } = await import('../src/db.js');
db.prepare("INSERT INTO tasks (title, due) VALUES ('Miete', '2020-02-01T09:00')").run();
const n = collectDue().find((x) => x.title.includes('Miete'));
assert.deepEqual([n.title, n.message], ['Überfällig: Miete', 'War fällig: 1.2. 09:00']);
assert.equal((await call('PUT', '/api/language', { language: 'en' })).language, 'en');
assert.equal((await call('POST', '/api/tasks', { title: '' })).error, 'title is required');
await app.close();
console.log(`server texts: ${Object.keys(de).length} in German`);
process.exit(0);
