// The language of Daydeck (setting `language`: 'en' or 'de'), for the texts the
// server writes itself: notifications, error messages, names of things it
// creates. Texts are English in the code; ./i18n/de.js maps them. Never set
// (installs from before v1.31): English.
import { setting, setSetting } from './db.js';
import de from './i18n/de.js';

export const LANGUAGES = ['en', 'de'];
const TEXTS = { de };
const KEY = 'language';

/** 'en', 'de', or null when it was never chosen. */
export function language() {
  const v = setting(KEY);
  return LANGUAGES.includes(v) ? v : null;
}

export function setLanguage(id) {
  if (!LANGUAGES.includes(id)) return false;
  setSetting(KEY, id);
  return true;
}

/** A text in the chosen language, with {names} filled in. */
export function tr(key, vars) {
  const s = TEXTS[language()]?.[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name] ?? '') : all)) : s;
}

// Error messages, translated as they leave the server (routes/index.js), so the
// code that notices a problem just says it in English. Ones with a {name} in
// de.js match any value there. Not in de.js: technical ones nobody gets to see.
const holes = (key) => [...key.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
const PATTERNS = Object.fromEntries(
  Object.entries(TEXTS).map(([id, texts]) => [
    id,
    Object.keys(texts)
      .filter((k) => holes(k).length)
      .map((k) => ({ key: k, names: holes(k), re: new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '(.+?)')}$`, 's') })),
  ])
);
export function trError(text) {
  const id = language();
  if (!TEXTS[id] || typeof text !== 'string') return text;
  if (TEXTS[id][text]) return TEXTS[id][text];
  for (const p of PATTERNS[id]) {
    const m = text.match(p.re);
    // What's filled in can be an error of its own ("… stays. The link did not …").
    if (m) return tr(p.key, Object.fromEntries(p.names.map((n, i) => [n, trError(m[i + 1])])));
  }
  return text;
}

/** Fastify hook: the `error`, `…_error` and `last_error` texts of an answer, also inside lists. */
export async function translateErrors(req, reply, payload) {
  if (!TEXTS[language()]) return payload;
  const fix = (v) => {
    if (Array.isArray(v)) return v.map(fix);
    if (!v || typeof v !== 'object' || Object.getPrototypeOf(v) !== Object.prototype) return v;
    let out = v;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === 'string' && /(^|_)error$/.test(k)) out = { ...out, [k]: trError(x) };
    }
    return out;
  };
  return fix(payload);
}
