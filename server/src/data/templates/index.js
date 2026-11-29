// Study program templates, by id. Luca's FHNW plan is the first one.
import { TEMPLATE as FHNW_UIW_HS25 } from './fhnw-uiw-hs25.js';

export const TEMPLATES = { [FHNW_UIW_HS25.id]: FHNW_UIW_HS25 };
export const FHNW_TEMPLATE_ID = FHNW_UIW_HS25.id;

export function getTemplate(id) {
  return TEMPLATES[id] || null;
}
