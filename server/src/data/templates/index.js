// Study program templates, by id: the degree list of the Study setup
// ("Choose your degree"). Two kinds:
//  - JS modules (fhnw-uiw-hs25.js): hand-maintained, may carry `renames`;
//  - JSON files in this folder (*.json): program files — the same format as
//    Study → ⚙ → Export program file and the AI prompt in the setup — plus a
//    few fields for the list:
//      school        heading the degree is listed under, e.g. "FHNW · Hochschule für Life Sciences"
//      degree        key that ties the versions of one degree together (one entry in the
//                    list; the start year picks the version), e.g. "fhnw-hls-bt"
//      start         the plan's version = first semester, e.g. "HS 2025"
//      calendarGuide which animated "find your timetable link" guide to show ("fhnw")
//      calendarHint  where students of this degree find their timetable feed (shown in the
//                    Study setup's timetable step)
//      renames       { old course name: new name } when an updated plan renames courses
//    The file name without .json is the template id. Installs remember that id
//    to re-apply the template later, so never rename a released file: add a new
//    one for a new plan version instead.
// Files that don't validate are skipped with a warning (the server still starts).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { programFromFile } from '../../modules/study/program.js';
import { TEMPLATE as FHNW_UIW_HS25 } from './fhnw-uiw-hs25.js';

export const FHNW_TEMPLATE_ID = FHNW_UIW_HS25.id;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ID_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;
const LIST_FIELDS = { school: 120, degree: 80, start: 40, calendarHint: 600, calendarGuide: 20 };

/** The JSON templates in `dir`, by id. */
export function loadTemplateFiles(dir = HERE) {
  const out = {};
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  } catch {
    return out;
  }
  for (const name of names) {
    const id = name.slice(0, -'.json'.length);
    if (!ID_RE.test(id)) {
      console.warn(`[study] template ${name} skipped: the file name must be lower-case letters, digits and dashes`);
      continue;
    }
    try {
      const file = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      const r = programFromFile(file);
      if (r.error) {
        console.warn(`[study] template ${name} skipped: ${r.error}`);
        continue;
      }
      const extra = {};
      for (const [k, max] of Object.entries(LIST_FIELDS)) {
        if (typeof file[k] === 'string' && file[k].trim()) extra[k] = file[k].trim().slice(0, max);
      }
      if (file.renames && typeof file.renames === 'object' && !Array.isArray(file.renames)) {
        const renames = Object.fromEntries(Object.entries(file.renames).filter(([a, b]) => a && typeof b === 'string' && b.trim()));
        if (Object.keys(renames).length) extra.renames = renames;
      }
      out[id] = { ...r.template, ...extra, id };
    } catch (e) {
      console.warn(`[study] template ${name} skipped: ${e.message}`);
    }
  }
  return out;
}

// Loaded on first use (program.js imports this file and the other way round,
// so nothing may run at import time).
let cache = null;
function all() {
  if (!cache) cache = { ...loadTemplateFiles(), [FHNW_UIW_HS25.id]: FHNW_UIW_HS25 };
  return cache;
}

/** Every template, sorted by school, then program, then start. */
export function listTemplates() {
  const key = (t) => `${t.school || '￿'}\u0000${t.program || t.title}\u0000${t.start || ''}`;
  return Object.values(all()).sort((a, b) => key(a).localeCompare(key(b)));
}

export function getTemplate(id) {
  return all()[id] || null;
}
