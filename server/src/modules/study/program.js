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
import { SCHEME_DEFAULTS, GRADING_SCALES, termKey, termLabelForKey } from './scheme.js';
import { courseTags, tagColumns, parseTags, cleanTags } from './tags.js';

const KEY = 'study_program';
const SETUP_KEY = 'study_setup'; // 'track' | 'degree' | 'plan'; missing = Study asks on first open
export const SETUP_LEVELS = ['track', 'degree', 'plan'];

/** A program with nothing in it yet: just the counting defaults. */
export function blankProgram(extra = {}) {
  return { template: null, title: '', program: '', ectsRequired: null, semesters: {}, plannerSemesters: {}, groups: [], ...SCHEME_DEFAULTS, ...extra };
}

/** The chosen setup level, or null while Study hasn't been set up. */
export function getSetup() {
  const v = setting(SETUP_KEY);
  return SETUP_LEVELS.includes(v) ? v : null;
}

export function setSetup(level) {
  if (!SETUP_LEVELS.includes(level)) throw new Error('Unknown setup level');
  setSetting(SETUP_KEY, level);
}

/** Has this install ever used Study (courses, study items or study tasks)? */
function hasStudyData() {
  return !!(
    db.prepare('SELECT 1 AS x FROM courses LIMIT 1').get() ||
    db.prepare('SELECT 1 AS x FROM study_items LIMIT 1').get() ||
    db.prepare("SELECT 1 AS x FROM tasks WHERE source = 'study' LIMIT 1").get()
  );
}

/** `count` term labels from the term with sort key `firstKey`: { 1: 'HS 25', 2: 'FS 26', … }. */
export function semesterLabels(termsId, firstKey, count) {
  return Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, termLabelForKey(termsId, firstKey + i)]));
}

/**
 * The template with its semesters starting at the user's start of studies
 * (startYear, startTerm 'autumn' | 'spring'); the number of semesters stays.
 * Plan courses keep their recommended semester numbers.
 */
export function withStart(tpl, startYear, startTerm = 'autumn') {
  const count = Object.keys(tpl.semesters || {}).length || 6;
  const terms = tpl.terms || SCHEME_DEFAULTS.terms;
  const labels = semesterLabels(terms, startYear * 2 + (startTerm === 'spring' ? 0 : 1), count);
  return { ...tpl, semesters: labels, plannerSemesters: { ...labels } };
}

/** The program part of a template (everything but its course list). */
function programOf(tpl) {
  // school / degree / start / calendarHint / calendarGuide only label the
  // template in the degree list.
  const { courses, renames, id, title, school, degree, start, calendarHint, calendarGuide, ...meta } = tpl;
  // The planner shows the program's semesters unless the template has its own list.
  const plannerSemesters = Object.keys(meta.plannerSemesters || {}).length ? meta.plannerSemesters : { ...(meta.semesters || {}) };
  return { template: id, title, ...meta, plannerSemesters };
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
 * Apply a template: rename plan courses the template knows under an old name
 * (`renames`), seed its courses that are missing (keyed on name within
 * source='roadmap'), bring existing ones' group/color/offer/code/semester/tags/
 * ects in line with the template, and store its program info. Returns
 * { added, fixed }. Nothing is deleted; re-applying the program's own template
 * keeps the planner's semester count.
 */
export function applyTemplate(tpl) {
  const groupColor = Object.fromEntries(tpl.groups.map((g) => [g.name, g.color]));
  let added = 0;
  let fixed = 0;
  const tx = db.transaction(() => {
    // Old names -> the template's names, unless the new name is already taken.
    const rename = db.prepare("UPDATE courses SET name = ? WHERE source = 'roadmap' AND lower(name) = lower(?)");
    const taken = db.prepare("SELECT 1 AS x FROM courses WHERE source = 'roadmap' AND lower(name) = lower(?)");
    for (const [from, to] of Object.entries(tpl.renames || {})) {
      if (taken.get(to)) continue;
      fixed += rename.run(to, from).changes;
    }
    const existing = new Set(
      db.prepare("SELECT name FROM courses WHERE source = 'roadmap'").all().map((r) => r.name.toLowerCase())
    );
    const ins = db.prepare(
      "INSERT INTO courses (name, code, semester, color, status, source, module_group, roadmap_sem, offer, qsq, ects, tags) VALUES (?, ?, ?, ?, 'active', 'roadmap', ?, ?, ?, ?, ?, ?)"
    );
    for (const c of tpl.courses) {
      if (existing.has(c.name.toLowerCase())) continue;
      const tc = tagColumns(courseTags(c));
      ins.run(c.name, c.code || '', c.sem ? tpl.semesters?.[c.sem] || '' : '', groupColor[c.group] || '#64748b', c.group || '', c.sem ?? null, c.offer || '', tc.qsq, c.ects ?? tpl.defaultCredits ?? 3, tc.tags);
      existing.add(c.name.toLowerCase());
      added++;
    }

    const metaByName = Object.fromEntries(
      tpl.courses.map((c) => [
        c.name.toLowerCase(),
        {
          offer: c.offer || '',
          ...tagColumns(courseTags(c)),
          ects: c.ects ?? tpl.defaultCredits ?? 3,
          group: c.group || '',
          code: c.code || '',
          sem: c.sem ?? null,
        },
      ])
    );
    const upd = db.prepare(
      'UPDATE courses SET module_group = ?, color = ?, offer = ?, qsq = ?, ects = ?, tags = ?, code = ?, roadmap_sem = ? WHERE id = ?'
    );
    for (const r of db
      .prepare("SELECT id, name, module_group, color, offer, qsq, ects, tags, code, roadmap_sem FROM courses WHERE source = 'roadmap'")
      .all()) {
      const meta = metaByName[r.name.toLowerCase()];
      // Plan courses the template knows follow its group (and so its color);
      // courses it doesn't know (older plan versions, own plan courses) keep theirs.
      const newGroup = meta && meta.group && groupColor[meta.group] ? meta.group : r.module_group;
      const wantColor = groupColor[newGroup];
      const newColor = wantColor && r.color !== wantColor ? wantColor : r.color;
      const newOffer = meta && r.offer !== meta.offer ? meta.offer : r.offer;
      const newQsq = meta ? ((r.qsq ? 1 : 0) !== meta.qsq ? meta.qsq : r.qsq) : r.qsq;
      const newEcts = meta && r.ects !== meta.ects ? meta.ects : r.ects;
      const newTags = meta ? meta.tags : r.tags;
      const newCode = meta && meta.code ? meta.code : r.code;
      const newSem = meta ? meta.sem : r.roadmap_sem;
      if (
        newGroup !== r.module_group || newColor !== r.color || newOffer !== r.offer || newQsq !== r.qsq ||
        newEcts !== r.ects || newTags !== r.tags || newCode !== r.code || newSem !== r.roadmap_sem
      ) {
        upd.run(newGroup, newColor, newOffer, newQsq, newEcts, newTags, newCode, newSem, r.id);
        fixed++;
      }
    }
    // The planner's semester count is the user's choice: re-applying the same
    // template keeps it (and its labels — continued from the new first
    // semester if the start of studies changed).
    const prev = getProgram();
    const next = programOf(tpl);
    const prevCount = Object.keys(prev?.plannerSemesters || {}).length;
    if (tpl.id && prev && prev.template === tpl.id && prevCount) {
      if ((prev.semesters || {})[1] === (next.semesters || {})[1]) next.plannerSemesters = prev.plannerSemesters;
      else next.plannerSemesters = semesterLabels(next.terms, termKey((next.semesters || {})[1]), prevCount);
    }
    saveProgram(next);
  });
  tx();
  if (added) console.log(`[study] seeded ${added} plan courses (${tpl.program})`);
  if (fixed) console.log(`[study] synced ${fixed} plan course(s) to the template`);
  return { added, fixed };
}

/**
 * One-time migration (idempotent):
 *  - a program is stored (installs that ran the previous version) → setup
 *    level "plan" if none is set;
 *  - no program but Study data → an install from before programs were stored,
 *    whose FHNW plan was seeded on every start: apply the FHNW template, level
 *    "plan" (exactly what its start used to do);
 *  - nothing at all → a new install: no plan is seeded, Study asks on first
 *    open which setup level to use.
 */
export function initStudyProgram() {
  if (getProgram()) {
    if (!getSetup()) setSetup('plan');
    return;
  }
  if (hasStudyData()) {
    applyTemplate(getTemplate(FHNW_TEMPLATE_ID));
    setSetup('plan');
  }
}

/** The program to work with: the stored one, else a blank one (never null). */
export function currentProgram() {
  return getProgram() || blankProgram();
}

// ---- program files (export / import) ------------------------------------------------

export const FILE_FORMAT = 'daydeck-study-program';
const OFFERS = { HS: 'HS', FS: 'FS', BEIDE: 'BEIDE', AUTUMN: 'HS', SPRING: 'FS', BOTH: 'BEIDE', '': '' };
const PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#ec4899', '#84cc16', '#f97316', '#14b8a6'];

/** The current program + its plan courses as a shareable file (same shape as a template). */
export function exportProgram() {
  const p = currentProgram();
  const { template, title, ...meta } = p;
  const courses = db
    .prepare("SELECT name, code, module_group, roadmap_sem, offer, ects, tags FROM courses WHERE source = 'roadmap' ORDER BY roadmap_sem IS NULL, roadmap_sem, name")
    .all()
    .map((c) => ({
      name: c.name,
      ...(c.code ? { code: c.code } : {}),
      group: c.module_group || '',
      sem: c.roadmap_sem ?? null,
      ...(c.offer ? { offer: c.offer } : {}),
      ects: c.ects,
      ...(parseTags(c.tags).length ? { tags: parseTags(c.tags) } : {}),
    }));
  return { format: FILE_FORMAT, version: 1, title: title || p.program, ...meta, courses };
}

/**
 * Validate an uploaded program file and turn it into a template object for
 * applyTemplate(). Returns { template } or { error }.
 */
export function programFromFile(file) {
  if (!file || typeof file !== 'object') return { error: 'Not a program file' };
  if (file.format && file.format !== FILE_FORMAT) return { error: 'Not a Daydeck study program file' };
  const program = String(file.program || file.title || '').trim().slice(0, 120);
  if (!program) return { error: 'The file has no program name' };
  const rawCourses = Array.isArray(file.courses) ? file.courses : [];
  const rawGroups = Array.isArray(file.groups) ? file.groups : [];
  if (rawCourses.length > 1000 || rawGroups.length > 100) return { error: 'The file is too large' };
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const labels = (o) =>
    Object.fromEntries(
      Object.entries(o && typeof o === 'object' ? o : {})
        .filter(([k, v]) => Number.isInteger(Number(k)) && Number(k) > 0 && Number(k) <= 20 && String(v).trim())
        .map(([k, v]) => [Number(k), String(v).trim().slice(0, 20)])
    );
  const groups = [];
  for (const [i, g] of rawGroups.entries()) {
    const name = String(g?.name || '').trim().slice(0, 80);
    if (!name || groups.some((x) => x.name === name)) continue;
    groups.push({
      name,
      color: /^#[0-9a-fA-F]{6}$/.test(String(g.color || '')) ? g.color : PALETTE[i % PALETTE.length],
      ...(num(g.required) ? { required: num(g.required) } : {}),
      ...(g.unit === 'modules' ? { unit: 'modules' } : {}),
      ...(g.requirement ? { requirement: String(g.requirement).slice(0, 200) } : {}),
    });
  }
  const courses = [];
  const seen = new Set();
  for (const c of rawCourses) {
    const name = String(c?.name || '').trim().slice(0, 120);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const group = String(c.group || '').trim().slice(0, 80);
    if (group && !groups.some((g) => g.name === group)) groups.push({ name: group, color: PALETTE[groups.length % PALETTE.length] });
    const offer = OFFERS[String(c.offer || '').trim().toUpperCase()] ?? '';
    courses.push({
      name,
      ...(c.code ? { code: String(c.code).slice(0, 40) } : {}),
      group,
      sem: Number.isInteger(Number(c.sem)) && Number(c.sem) > 0 ? Number(c.sem) : null,
      offer,
      ...(num(c.ects) ? { ects: num(c.ects) } : {}),
      ...(courseTags(c).length ? { tags: courseTags(c) } : {}),
    });
  }
  const template = {
    id: null,
    title: String(file.title || program).slice(0, 160),
    program,
    ectsRequired: num(file.ectsRequired),
    terms: ['hs-fs', 'ws-ss', 'fall-spring'].includes(file.terms) ? file.terms : SCHEME_DEFAULTS.terms,
    grading: GRADING_SCALES[file.grading] ? file.grading : SCHEME_DEFAULTS.grading,
    creditUnit: String(file.creditUnit || SCHEME_DEFAULTS.creditUnit).slice(0, 20),
    defaultCredits: num(file.defaultCredits) || SCHEME_DEFAULTS.defaultCredits,
    semesters: labels(file.semesters),
    plannerSemesters: labels(file.plannerSemesters && Object.keys(file.plannerSemesters).length ? file.plannerSemesters : file.semesters),
    groups,
    courses,
  };
  // Plan courses get the program's default credits unless the file says otherwise.
  for (const c of template.courses) if (c.ects == null) c.ects = template.defaultCredits;
  return { template };
}
