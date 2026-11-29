// How a study program counts: term system, grading scale, credit unit and
// default credits per course. Stored as part of the program (`study_program`
// setting, see program.js); missing fields fall back to FHNW's values (the
// only program before these became settings), so existing installs don't change.

// Two terms a year. Internally the autumn/winter term of year Y sorts as 2Y+1
// and the spring/summer term as 2Y; stored plan offers use 'HS' (autumn),
// 'FS' (spring) and 'BEIDE' (both) whatever the labels are.
export const TERM_SYSTEMS = {
  'hs-fs': {
    id: 'hs-fs',
    name: 'HS / FS (Herbst- und Frühjahrssemester)',
    autumn: 'HS',
    spring: 'FS',
    // Aug–Jan → HS yy (January still belongs to the autumn term), Feb–Jul → FS yy
    forDate: (y, m) => (m >= 8 ? `HS ${yy(y)}` : m === 1 ? `HS ${yy(y - 1)}` : `FS ${yy(y)}`),
  },
  'ws-ss': {
    id: 'ws-ss',
    name: 'WS / SS (Winter- und Sommersemester)',
    autumn: 'WS',
    spring: 'SS',
    // Oct–Mar → WS yy/yy, Apr–Sep → SS yy
    forDate: (y, m) => (m >= 10 ? `WS ${yy(y)}/${yy(y + 1)}` : m <= 3 ? `WS ${yy(y - 1)}/${yy(y)}` : `SS ${yy(y)}`),
  },
  'fall-spring': {
    id: 'fall-spring',
    name: 'Fall / Spring',
    autumn: 'Fall',
    spring: 'Spring',
    // Aug–Dec → Fall yy, Jan–Jul → Spring yy
    forDate: (y, m) => (m >= 8 ? `Fall ${yy(y)}` : `Spring ${yy(y)}`),
  },
};

// higherIsBetter decides the pass rule (grade >= pass, or grade <= pass).
export const GRADING_SCALES = {
  ch: { id: 'ch', name: 'Swiss 1–6 (6 best, pass from 4)', min: 1, max: 6, step: 0.1, pass: 4, higherIsBetter: true },
  de: { id: 'de', name: 'German 1–5 (1 best, pass up to 4)', min: 1, max: 5, step: 0.1, pass: 4, higherIsBetter: false },
  percent: { id: 'percent', name: 'Percent 0–100 (pass from 50)', min: 0, max: 100, step: 1, pass: 50, higherIsBetter: true },
  gpa: { id: 'gpa', name: 'GPA 0–4 (pass from 1.0)', min: 0, max: 4, step: 0.1, pass: 1, higherIsBetter: true },
};

export const SCHEME_DEFAULTS = { terms: 'hs-fs', grading: 'ch', creditUnit: 'ECTS', defaultCredits: 3 };

const yy = (y) => String(y).slice(-2);

const AUTUMN = new Set(['hs', 'ws', 'wise', 'fall', 'autumn', 'herbst']);
const SPRING = new Set(['fs', 'ss', 'sose', 'spring', 'summer', 'frühling', 'fruehling']);

/**
 * Chronological sort key of any term label we know ("HS 26", "FS 27",
 * "WS 25/26", "SS 26", "SoSe 26", "Fall 25", "Spring 2026"); unknown text
 * sorts after, empty last. Independent of the program's term system so old
 * labels keep sorting.
 */
export function termKey(label) {
  const s = String(label || '').trim();
  const m = s.match(/^([A-Za-zäöüÄÖÜ]+)\.?\s*(\d{2,4})/);
  if (!m) return s ? 99998 : 99999;
  const word = m[1].toLowerCase();
  const year = +m[2] < 100 ? 2000 + Number(m[2]) : Number(m[2]);
  if (AUTUMN.has(word)) return year * 2 + 1;
  if (SPRING.has(word)) return year * 2;
  return 99998;
}

/** 'HS' (autumn/winter) or 'FS' (spring/summer) for a label, '' if unknown. */
export function termType(label) {
  const k = termKey(label);
  if (k >= 99998) return '';
  return k % 2 ? 'HS' : 'FS';
}

/** The program's scheme with defaults filled in and the definitions resolved. */
export function schemeOf(program) {
  const p = program || {};
  const terms = TERM_SYSTEMS[p.terms] || TERM_SYSTEMS[SCHEME_DEFAULTS.terms];
  const grading = GRADING_SCALES[p.grading] || GRADING_SCALES[SCHEME_DEFAULTS.grading];
  const credits = Number(p.defaultCredits);
  return {
    terms: { id: terms.id, name: terms.name, autumn: terms.autumn, spring: terms.spring },
    grading,
    creditUnit: String(p.creditUnit || SCHEME_DEFAULTS.creditUnit),
    defaultCredits: Number.isFinite(credits) && credits > 0 ? credits : SCHEME_DEFAULTS.defaultCredits,
  };
}

/** Label of the term with sort key `key` (2Y = spring/summer, 2Y+1 = autumn/winter). */
export function termLabelForKey(termsId, key) {
  const sys = TERM_SYSTEMS[termsId] || TERM_SYSTEMS[SCHEME_DEFAULTS.terms];
  const y = Math.floor(key / 2);
  if (key % 2) return sys.id === 'ws-ss' ? `WS ${yy(y)}/${yy(y + 1)}` : `${sys.autumn} ${yy(y)}`;
  return `${sys.spring} ${yy(y)}`;
}

/** Term label of a calendar day ("YYYY-MM-DD") in the program's term system. */
export function termForDate(program, iso) {
  const sys = TERM_SYSTEMS[program?.terms] || TERM_SYSTEMS[SCHEME_DEFAULTS.terms];
  return sys.forDate(+String(iso).slice(0, 4), +String(iso).slice(5, 7));
}

/** Does a grade pass on the program's scale? */
export function passes(program, grade) {
  const g = schemeOf(program).grading;
  return g.higherIsBetter ? grade >= g.pass : grade <= g.pass;
}

/** Validate scheme fields from a request body; returns { fields } or { error }. */
export function cleanScheme(body) {
  const fields = {};
  if (body.terms !== undefined) {
    if (!TERM_SYSTEMS[body.terms]) return { error: 'Unknown term system' };
    fields.terms = body.terms;
  }
  if (body.grading !== undefined) {
    if (!GRADING_SCALES[body.grading]) return { error: 'Unknown grading scale' };
    fields.grading = body.grading;
  }
  if (body.creditUnit !== undefined) {
    const u = String(body.creditUnit).trim().slice(0, 20);
    if (!u) return { error: 'The credit unit cannot be empty' };
    fields.creditUnit = u;
  }
  if (body.defaultCredits !== undefined) {
    const n = Number(body.defaultCredits);
    if (!Number.isFinite(n) || n <= 0 || n > 60) return { error: 'Default credits must be between 0 and 60' };
    fields.defaultCredits = n;
  }
  return { fields };
}
