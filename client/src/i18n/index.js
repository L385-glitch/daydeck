// The language of the app. Texts are written in English in the code, inside
// tr(); every other language is one file that maps them (de.js). A text that's
// missing there shows in English; client/test/i18n.test.mjs finds those.
//
//   tr('Log time')
//   tr('{n} tasks done', { n: 3 })
//   tr('evening##day')   the part after ## tells two uses apart, it's never shown
//
// The setting lives on the server (GET /api/modules → language), so every device
// and the notifications use the same one. Each device keeps a copy, because texts
// are needed before the server has answered; when it changes, the page reloads.
import de from './de.js';
import { PHONE } from '../lib/net.js';

const TEXTS = { de };
export const LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'de', label: 'Deutsch' },
];
const KEY = 'daydeck.language';
const known = (id) => LANGUAGES.some((l) => l.id === id);

const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // private mode, or not a browser (tests)
  }
};
/** What was chosen, or null: never chosen (installs from before v1.31). */
const chosen = known(read()) ? read() : null;
const browser = (typeof navigator !== 'undefined' && navigator.language) || '';
/** The browser's language, if Daydeck speaks it. */
export const browserLanguage = LANGUAGES.find((l) => browser.toLowerCase().split('-')[0] === l.id)?.id || null;
// The phone app's pairing screen comes before the computer has told the language.
export const lang = chosen || (PHONE && browserLanguage) || 'en';
/** For toLocaleDateString() and friends. Never chosen: as the browser does it, like before. */
export const loc = !chosen ? undefined : browserLanguage === chosen ? browser : { de: 'de-CH', en: 'en-GB' }[chosen];

/** A text in the chosen language, with {names} filled in. */
export function tr(key, vars) {
  let s = TEXTS[lang]?.[key] ?? key;
  const i = s.indexOf('##');
  if (i > 0) s = s.slice(0, i);
  return vars ? s.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name] ?? '') : all)) : s;
}

/** The server's setting, with every answer: a different one is kept here and the page reloads with it. */
export function useLanguage(id) {
  if (PHONE && !id) id = 'en';
  if (!known(id) || id === chosen) return;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    return;
  }
  if (read() === id) window.location.reload();
}

if (typeof document !== 'undefined') document.documentElement.lang = lang;
