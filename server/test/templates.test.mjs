// The degree templates (src/data/templates): can every plan be fulfilled, and do
// the plans agree with each other? Checked against the official FHNW PDFs on
// 2026-12-23; this test catches slips in a later import.
// Run: DATA_DIR=$(mktemp -d) node test/templates.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'templates');
const { listTemplates, getTemplate } = await import('../src/data/templates/index.js');
const templates = listTemplates();
const fhnw = templates.filter((t) => t.degree?.startsWith('fhnw-hls-'));

let failed = 0;
function t(name, fn) {
  try {
    fn();
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}\n       ${e.message}`);
  }
}

const ects = (tpl, c) => c.ects ?? tpl.defaultCredits;
const inGroup = (c, g) => c.group === g.name || (c.tags || []).includes(g.name);
const group = (id, name) => getTemplate(id).groups.find((g) => g.name === name);
const each = (fn) => {
  const errors = [];
  for (const tpl of templates) fn(tpl, (msg) => errors.push(`${tpl.id}: ${msg}`));
  assert.deepEqual(errors, []);
};

console.log('degree templates');

t('10 FHNW degrees with the start years 2024, 2025 and 2026', () => {
  const byDegree = Map.groupBy(fhnw, (x) => x.degree);
  assert.equal(byDegree.size, 10);
  for (const [d, list] of byDegree) assert.deepEqual(list.map((x) => x.start).sort(), ['HS 2024', 'HS 2025', 'HS 2026'], d);
});

t('loading a template file changes nothing (no cut-off rules, no dropped courses)', () => {
  for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.json'))) {
    const file = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    const tpl = getTemplate(f.slice(0, -5));
    assert.deepEqual(tpl.groups.map((g) => g.requirement), file.groups.map((g) => g.requirement), f);
    assert.deepEqual(
      tpl.courses.map((c) => [c.name, c.code, c.group, c.sem, c.tags || []]),
      file.courses.map((c) => [c.name, c.code, c.group, c.sem, c.tags || []]),
      f
    );
  }
});

t('every group can be fulfilled with the courses of the plan', () => {
  each((tpl, err) => {
    for (const g of tpl.groups) {
      const list = tpl.courses.filter((c) => inGroup(c, g));
      const have = g.unit === 'modules' ? list.length : list.reduce((s, c) => s + ects(tpl, c), 0);
      if (have < g.required) err(`${g.name} needs ${g.required}, the plan has ${have}`);
    }
  });
});

t('"all modules of the list" groups ask for exactly the tagged modules', () => {
  each((tpl, err) => {
    for (const g of tpl.groups.filter((x) => x.name === 'Assessmentmodule' || x.name.startsWith('Pflichtmodule '))) {
      const n = tpl.courses.filter((c) => (c.tags || []).includes(g.name)).length;
      if (n !== g.required) err(`${g.name}: ${n} tagged, ${g.required} required`);
    }
  });
});

t('groups whose modules are all Pflicht need all of them', () => {
  each((tpl, err) => {
    for (const g of tpl.groups.filter((x) => x.requirement?.includes('alle Module dieser Gruppe sind Pflicht'))) {
      const sum = tpl.courses.filter((c) => c.group === g.name).reduce((s, c) => s + ects(tpl, c), 0);
      if (sum !== g.required) err(`${g.name}: ${sum} CP of modules, ${g.required} required`);
    }
  });
  assert.equal(getTemplate('fhnw-hls-mt-hs26').groups.filter((g) => g.requirement.includes('sind Pflicht')).length, 6);
});

t('every degree tracks its assessment modules; Pflichtmodule where the plan has them', () => {
  // Counted in the PDFs: bold tiles, double border (Studienrichtung), thick border (Spezialisierung).
  const studienrichtung = { 'fhnw-hls-mt': 36, 'fhnw-hls-mi': 16, 'fhnw-hls-ch-synthese': 3, 'fhnw-hls-ch-nachhaltig': 3 };
  const errors = [];
  for (const tpl of fhnw) {
    const by = (test) => tpl.groups.find((g) => g.unit === 'modules' && test(g.name))?.required;
    const got = [by((n) => n === 'Assessmentmodule'), by((n) => n === 'Pflichtmodule Studienrichtung'), by((n) => /^Pflichtmodule (CH|UT) - /.test(n))];
    const spez = tpl.degree.includes('-ch-') || (tpl.degree.includes('-ut-') && tpl.start !== 'HS 2024') ? 8 : undefined;
    const want = [12, studienrichtung[tpl.degree], spez];
    if (JSON.stringify(got) !== JSON.stringify(want)) errors.push(`${tpl.id}: ${got} instead of ${want}`);
  }
  assert.deepEqual(errors, []);
});

t('every course has a group of the plan, a unique name and a unique code', () => {
  each((tpl, err) => {
    const names = new Set();
    const codes = new Set();
    for (const c of tpl.courses) {
      if (!tpl.groups.some((g) => g.name === c.group)) err(`${c.name}: unknown group "${c.group}"`);
      if (names.has(c.name.toLowerCase())) err(`${c.name} twice`);
      if (!c.code) err(`${c.name} has no code`);
      if (codes.has(c.code)) err(`${c.code} twice`);
      names.add(c.name.toLowerCase());
      codes.add(c.code);
    }
  });
});

// The planner refuses a module in a semester it isn't offered in, so a wrong
// offer makes a correct plan impossible.
t('offers fit the semester in the plan, and one module has the same offer in every degree', () => {
  const seen = new Map(); // code -> { offer: template }
  each((tpl, err) => {
    if (!fhnw.includes(tpl)) return;
    for (const c of tpl.courses) {
      if (!c.offer) err(`${c.code} ${c.name}: no offer`);
      const want = c.sem ? (c.sem % 2 ? 'HS' : 'FS') : null;
      if (want && c.offer !== want && c.offer !== 'BEIDE') err(`${c.name}: ${c.offer}, but in semester ${c.sem}`);
      const s = seen.get(c.code) || seen.set(c.code, {}).get(c.code);
      s[c.offer] ??= tpl.id;
      if (s.HS && s.FS) err(`${c.code} ${c.name}: HS in ${s.HS}, FS in ${s.FS}`);
    }
  });
});

t('the plan rule for credits beyond the group minimums is there', () => {
  each((tpl, err) => {
    if (!fhnw.includes(tpl)) return;
    const sum = tpl.groups.filter((g) => g.unit !== 'modules').reduce((s, g) => s + g.required, 0);
    if (sum === tpl.ectsRequired) return;
    const hint = tpl.groups.filter((g) => g.requirement.includes(`ergibt ${sum} Credits`));
    if (hint.length < 2) err(`the minimums add up to ${sum}, but only ${hint.length} group(s) say where the rest comes from`);
  });
  assert.match(group('fhnw-hls-bz-hs26', 'Vertiefung Biochemie und Bioanalytik').requirement, /FÜNF Module .* zulässig\.$/);
});

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
process.exit(0);
