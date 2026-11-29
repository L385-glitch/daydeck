// The study program: name, required credits, semester labels and module
// groups, stored in the DB as the `study_program` setting (JSON), plus the
// program's courses in the courses table (source='roadmap').
//
// Programs come from templates (data/templates). A template is applied once —
// when no program is stored yet — and after that the DB is the source of
// truth: the template is re-applied only on request (applyTemplate), e.g. to
// pick up corrections. (Before, data/roadmap.js was re-synced on every start.)
import { db, setting, setSetting } from '../../db.js';
import { getTemplate, FHNW_TEMPLATE_ID } from '../../data/templates/index.js';

const KEY = 'study_program';

/** The program part of a template (everything but its course list). */
function programOf(tpl) {
  const { courses, id, title, ...meta } = tpl;
  return { template: id, title, ...meta };
}

// Parsed program, reused while the stored text is unchanged (the routes read
// it per calendar event when detecting semesters).
let cached = { raw: undefined, value: null };

/** The stored program, or null if none is set up. */
export function getProgram() {
  const raw = setting(KEY);
  if (raw === cached.raw) return cached.value;
  let value = null;
  try {
    const p = JSON.parse(raw || 'null');
    if (p && typeof p === 'object' && Array.isArray(p.groups)) value = p;
  } catch {
    /* malformed → treated as missing */
  }
  cached = { raw, value };
  return value;
}

export function saveProgram(p) {
  setSetting(KEY, JSON.stringify(p));
}

/**
 * Apply a template: seed its courses that are missing (keyed on name within
 * source='roadmap'), bring existing ones' color/offer/qsq/ects in line with
 * the template, and store its program info. Returns { added, fixed }.
 * (Same steps as the old seed + per-start resync in db.js.)
 */
export function applyTemplate(tpl) {
  const groupColor = Object.fromEntries(tpl.groups.map((g) => [g.name, g.color]));
  let added = 0;
  let fixed = 0;
  const tx = db.transaction(() => {
    const existing = new Set(
      db.prepare("SELECT name FROM courses WHERE source = 'roadmap'").all().map((r) => r.name.toLowerCase())
    );
    const ins = db.prepare(
      "INSERT INTO courses (name, code, semester, color, status, source, module_group, roadmap_sem, offer, qsq, ects) VALUES (?, ?, ?, ?, 'active', 'roadmap', ?, ?, ?, ?, ?)"
    );
    for (const c of tpl.courses) {
      if (existing.has(c.name.toLowerCase())) continue;
      ins.run(c.name, c.code || '', c.sem ? tpl.semesters[c.sem] : '', groupColor[c.group] || '#64748b', c.group, c.sem ?? null, c.offer || '', c.qsq ? 1 : 0, c.ects ?? 3);
      existing.add(c.name.toLowerCase());
      added++;
    }

    const metaByName = Object.fromEntries(
      tpl.courses.map((c) => [c.name.toLowerCase(), { offer: c.offer || '', qsq: c.qsq ? 1 : 0, ects: c.ects ?? 3 }])
    );
    const upd = db.prepare('UPDATE courses SET color = ?, offer = ?, qsq = ?, ects = ? WHERE id = ?');
    for (const r of db.prepare("SELECT id, name, module_group, color, offer, qsq, ects FROM courses WHERE source = 'roadmap'").all()) {
      const wantColor = groupColor[r.module_group];
      const meta = metaByName[r.name.toLowerCase()];
      const newColor = wantColor && r.color !== wantColor ? wantColor : r.color;
      const newOffer = meta && r.offer !== meta.offer ? meta.offer : r.offer;
      const newQsq = meta ? ((r.qsq ? 1 : 0) !== meta.qsq ? meta.qsq : r.qsq) : r.qsq;
      const newEcts = meta && r.ects !== meta.ects ? meta.ects : r.ects;
      if (newColor !== r.color || newOffer !== r.offer || newQsq !== r.qsq || newEcts !== r.ects) {
        upd.run(newColor, newOffer, newQsq, newEcts, r.id);
        fixed++;
      }
    }
    saveProgram(programOf(tpl));
  });
  tx();
  if (added) console.log(`[study] seeded ${added} plan courses (${tpl.program})`);
  if (fixed) console.log(`[study] synced ${fixed} plan course(s) to the template`);
  return { added, fixed };
}

/**
 * One-time migration: no program stored yet → apply the FHNW template, exactly
 * what every start used to do (existing installs: their plan courses are
 * already there, so this only stores the program info; new installs get the
 * plan seeded as before). Idempotent.
 */
export function initStudyProgram() {
  if (getProgram()) return;
  applyTemplate(getTemplate(FHNW_TEMPLATE_ID));
}

/** The program to work with: the stored one, else the FHNW template (never null). */
export function currentProgram() {
  return getProgram() || programOf(getTemplate(FHNW_TEMPLATE_ID));
}
