// Every text of the app exists in German (src/i18n/de.js), none is left over,
// and no text in the pages was forgotten outside tr(). Same for the desktop app's
// menus and dialogs (desktop/i18n/de.mjs).
// Run: npm run test:offline --workspace client
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'svelte/compiler';
import de from '../src/i18n/de.js';
import desktopDe from '../../desktop/i18n/de.mjs';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const files = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.(svelte|js)$/.test(e.name) ? [p] : [];
  });

// Same in every language: names, units, addresses. And the FHNW portal, which is in German.
const SAME = /^(Daydeck|PDF|ECTS|ntfy|Open-Meteo|program\.json|WEATHER_LAT|WEATHER_LON|Esc|OK|https?:\S*$|Umwelt|Pomodoro|Language \/ Sprache)|^[^A-Za-zÀ-ž]*$/;
const FHNW = 'components/FhnwTimetableGuide.svelte';
const ATTRS = /^(title|placeholder|aria-label|alt|label|text|summary|description|submitLabel|cancelLabel|doneLabel|fitTitle)$/;

const used = new Set();
const forgotten = [];
for (const file of files(SRC)) {
  const name = path.relative(SRC, file);
  if (name.startsWith('i18n')) continue;
  const src = fs.readFileSync(file, 'utf8');
  const code = name.endsWith('.js') ? `<script>${src}</script>` : src;
  const ast = parse(code, { modern: true });
  const visit = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(visit);
    if (n.type === 'CallExpression' && n.callee.name === 'tr') {
      const key = n.arguments[0];
      assert.equal(key?.type, 'Literal', `${name}: tr() needs the text itself, not ${code.slice(key.start, key.end)}`);
      used.add(key.value);
      const holes = [...key.value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      const given = (n.arguments[1]?.properties || []).map((p) => p.key?.name);
      for (const h of holes) assert.ok(given.includes(h), `${name}: “${key.value}” is missing ${h}`);
    }
    const text = (t, where) => /[A-Za-zÀ-ž]{2,}/.test(t) && !SAME.test(t.trim()) && name !== FHNW && forgotten.push(`${name}: ${where}${t.trim().replace(/\s+/g, ' ')}`);
    if (n.type === 'Text' && n.data !== undefined && !n.inAttribute) text(n.data, '');
    if (n.type === 'Attribute') {
      if (Array.isArray(n.value) && ATTRS.test(n.name)) n.value.forEach((v) => v.type === 'Text' && text(v.data, `${n.name}=`));
      if (Array.isArray(n.value)) n.value.forEach((v) => v.type !== 'Text' && visit(v));
      else if (n.value !== true) visit(n.value);
      return;
    }
    for (const k in n) if (!['loc', 'css', 'metadata', 'options'].includes(k)) visit(n[k]);
  };
  visit(ast.fragment);
  visit(ast.instance?.content);
  visit(ast.module?.content);
}

const missing = [...used].filter((k) => !(k in de));
assert.deepEqual(missing, [], `not in src/i18n/de.js:\n${missing.join('\n')}`);
const unused = Object.keys(de).filter((k) => !used.has(k));
assert.deepEqual(unused, [], `in src/i18n/de.js, but not used any more:\n${unused.join('\n')}`);
assert.deepEqual(forgotten, [], `texts outside tr():\n${forgotten.join('\n')}`);
// The desktop app: every tr('…') and every standard menu item (ROLES in i18n.mjs).
const DESKTOP = fileURLToPath(new URL('../../desktop/', import.meta.url));
const usedDesktop = new Set();
const forgottenDesktop = [];
const own = (n) => {
  if (n?.type === 'Literal') return typeof n.value === 'string' && /[A-Za-z]{2,}/.test(n.value) && n.value !== 'Daydeck';
  if (n?.type === 'ConditionalExpression') return own(n.consequent) || own(n.alternate);
  if (n?.type === 'ArrayExpression') return n.elements.some(own);
  if (n?.type === 'BinaryExpression') return own(n.left) || own(n.right);
  return n?.type === 'TemplateLiteral' && n.quasis.some((q) => /[A-Za-z]{2,}/.test(q.value.cooked.replace('Daydeck', '').replace('Server: ', '')));
};
for (const name of fs.readdirSync(DESKTOP).filter((f) => f.endsWith('.mjs'))) {
  const src = fs.readFileSync(path.join(DESKTOP, name), 'utf8');
  const visit = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(visit);
    if (n.type === 'CallExpression' && n.callee.name === 'tr' && n.arguments[0]?.type === 'Literal') usedDesktop.add(n.arguments[0].value);
    if (n.type === 'VariableDeclarator' && n.id.name === 'ROLES') n.init.properties.forEach((p) => usedDesktop.add(p.value.value));
    if (n.type === 'Property' && ['label', 'message', 'detail', 'buttons'].includes(n.key?.name) && own(n.value)) forgottenDesktop.push(`${name}: ${n.key.name}`);
    for (const k in n) if (k !== 'loc') visit(n[k]);
  };
  visit(parse(`<script>${src}</script>`, { modern: true }).instance.content);
}
assert.deepEqual([...usedDesktop].filter((k) => !(k in desktopDe)), [], 'not in desktop/i18n/de.mjs');
assert.deepEqual(Object.keys(desktopDe).filter((k) => !usedDesktop.has(k)), [], 'in desktop/i18n/de.mjs, but not used any more');
assert.deepEqual(forgottenDesktop, [], 'desktop texts outside tr()');

const holes = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join();
for (const [en, text] of [...Object.entries(de), ...Object.entries(desktopDe)]) {
  assert.equal(holes(text), holes(en), `different {names}: ${en} → ${text}`);
  assert.ok(!/ß|„|“/.test(text), `Swiss spelling: ${text}`);
  assert.ok(!/\b(Sie|Ihnen)\b(?! (beginnt|bleiben|ist|bleibt|hat|gehen|wiederholt|sind|erscheint|zählen))/.test(text) || /[.:!?] Sie |^Sie /.test(text), `formal “Sie”: ${text}`);
}
console.log(`texts: ${used.size + usedDesktop.size} in German, none forgotten`);
