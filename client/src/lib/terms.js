// Term labels and grading helpers for Study (mirrors server/src/modules/study/scheme.js).

const AUTUMN = new Set(['hs', 'ws', 'wise', 'fall', 'autumn', 'herbst']);
const SPRING = new Set(['fs', 'ss', 'sose', 'spring', 'summer', 'frühling', 'fruehling']);

/**
 * Chronological sort key of any term label ("HS 26", "FS 27", "WS 25/26",
 * "SS 26", "Fall 25", …): spring/summer of year Y = 2Y, autumn/winter = 2Y+1.
 * Unknown text sorts after, empty last.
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

/** Label of a term key in the program's term system (mirrors the server's termLabelForKey). */
export function termLabel(terms, key) {
  const y = Math.floor(key / 2);
  const yy = (n) => String(n % 100).padStart(2, '0');
  if (key % 2) return terms?.id === 'ws-ss' ? `WS ${yy(y)}/${yy(y + 1)}` : `${terms?.autumn || 'HS'} ${yy(y)}`;
  return `${terms?.spring || 'FS'} ${yy(y)}`;
}

/** 'HS' (autumn/winter term) or 'FS' (spring/summer term) — the stored offer codes. */
export function termType(label) {
  const k = termKey(label);
  if (k >= 99998) return '';
  return k % 2 ? 'HS' : 'FS';
}

// FHNW values: what Daydeck used before the scheme was configurable.
export const DEFAULT_SCHEME = {
  terms: { id: 'hs-fs', autumn: 'HS', spring: 'FS' },
  grading: { id: 'ch', min: 1, max: 6, step: 0.1, pass: 4, higherIsBetter: true },
  creditUnit: 'ECTS',
  defaultCredits: 3,
};

/** Does a grade pass on this scale? */
export function passes(grading, grade) {
  return grading.higherIsBetter ? grade >= grading.pass : grade <= grading.pass;
}

/** Display label of a stored offer code ('HS' | 'FS' | 'BEIDE') in the program's term names. */
export function offerLabel(terms, offer) {
  if (offer === 'BEIDE') return `${terms.autumn}·${terms.spring}`;
  if (offer === 'HS') return terms.autumn;
  if (offer === 'FS') return terms.spring;
  return offer || '';
}

/** A course's tags (answers cached by an older version only had the QSQ flag). */
export function tagsOf(c) {
  if (Array.isArray(c?.tags)) return c.tags;
  return c?.qsq ? ['QSQ Digitalisierung'] : [];
}

/** Does the course carry the tag of a module group (its `tag`, else its name)? */
export function hasGroupTag(c, g) {
  const want = String(g.tag || g.name).toLowerCase();
  return tagsOf(c).some((t) => t.toLowerCase() === want);
}

/**
 * Does a course count toward a module group? Its own group, or a tag named
 * like the group (e.g. QSQ Digitalisierung modules that also sit in another group).
 */
export function inGroup(c, g) {
  return c.module_group === g.name || hasGroupTag(c, g);
}
