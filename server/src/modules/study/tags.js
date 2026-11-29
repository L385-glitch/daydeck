// Course tags (replace the old QSQ flag). A course counts toward a module group
// if it belongs to the group or carries a tag named like the group (or the
// group's `tag`), so "≥ 5 courses tagged X" is a group with unit 'modules'.
//
// Stored as a JSON array in courses.tags. The old `qsq` column is kept in sync
// with the "QSQ Digitalisierung" tag so an older image still works on this DB.
export const LEGACY_QSQ_TAG = 'QSQ Digitalisierung';

/** Tags from the DB column (JSON array text) → array. */
export function parseTags(raw) {
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v.filter((t) => typeof t === 'string' && t) : [];
  } catch {
    return [];
  }
}

/** Clean user/file input: trimmed, unique (case-insensitive), at most 20 × 40 chars. */
export function cleanTags(input) {
  const list = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  const out = [];
  for (const t of list) {
    const tag = String(t ?? '').trim().slice(0, 40);
    if (tag && !out.some((x) => x.toLowerCase() === tag.toLowerCase())) out.push(tag);
    if (out.length >= 20) break;
  }
  return out;
}

/** Column values for a tag list: { tags, qsq } (qsq mirrors the legacy tag). */
export function tagColumns(tags) {
  const list = cleanTags(tags);
  return { tags: JSON.stringify(list), qsq: list.includes(LEGACY_QSQ_TAG) ? 1 : 0 };
}

/** A template/file course's tags (old files: `qsq: true` = the legacy tag). */
export function courseTags(c) {
  const tags = cleanTags(c?.tags);
  if (c?.qsq && !tags.includes(LEGACY_QSQ_TAG)) tags.push(LEGACY_QSQ_TAG);
  return tags;
}

export const union = (a, b) => cleanTags([...(a || []), ...(b || [])]);
