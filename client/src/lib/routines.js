// Routines in words and in the forms. Their rule, as the server stores it
// (server/src/modules/routines/rules.js): frequency, days (0 = Sunday),
// month_day, every_n + every_unit + start_on, repeat_count + repeat_period.
import { lang, tr } from '../i18n/index.js';
import { api } from './api.js';
import { toast } from './toast.svelte.js';
import { WEEKDAYS, WEEKDAYS_FULL, todayIso } from './util.js';

/** The rule's own fields of a routine (or of what parseQuickTask made of a text). */
export const ruleOf = (r) =>
  Object.fromEntries(['frequency', 'days', 'month_day', 'every_n', 'every_unit', 'start_on', 'repeat_count', 'repeat_period'].filter((k) => r?.[k] != null).map((k) => [k, r[k]]));

/** 1 → "1st" / "1." */
function nth(n) {
  if (lang === 'de') return `${n}.`;
  const end = n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
  return `${n}${end}`;
}
/** [1] → "Monday", [1, 4] → "Mon and Thu" */
function dayNames(days) {
  const list = [...(days || [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (list.length < 2) return WEEKDAYS_FULL[list[0] ?? 0];
  const names = list.map((d) => WEEKDAYS[(d + 6) % 7]);
  return tr('{list} and {last}', { list: names.slice(0, -1).join(', '), last: names.at(-1) });
}

/** The rule in words: "Every Monday", "Every 2 weeks on Mon and Thu", "3 times a week". */
export function repeatText(r) {
  const n = Number(r.every_n) || 1;
  const count = Number(r.repeat_count) || 1;
  const days = dayNames(r.days ?? [r.weekday ?? 0]);
  const day = nth(Number(r.month_day) || 1);
  switch (r.frequency) {
    case 'weekdays': return tr('Weekdays');
    case 'weekend': return tr('Weekends');
    case 'weekly': return tr('Every {days}', { days });
    case 'monthly': return tr('Monthly on the {day}', { day });
    case 'custom':
      if (r.repeat_period === 'month') return count === 1 ? tr('Once a month') : tr('{n} times a month', { n: count });
      return count === 1 ? tr('Once a week') : tr('{n} times a week', { n: count });
    case 'every':
      if (r.every_unit === 'week') return n === 1 ? tr('Every {days}', { days }) : tr('Every {n} weeks on {days}', { n, days });
      if (r.every_unit === 'month') return n === 1 ? tr('Monthly on the {day}', { day }) : tr('Every {n} months on the {day}', { n, day });
      return n === 1 ? tr('Every day') : tr('Every {n} days', { n });
    default: return tr('Every day');
  }
}

/** "12 days in a row" for the lists; '' without a streak. */
export function streakText(r) {
  if (!r.streak || r.streak < 2) return '';
  if (['daily', 'weekdays', 'weekend'].includes(r.frequency)) return tr('{n} days in a row', { n: r.streak });
  if (r.frequency === 'weekly' && (r.days?.length || 1) === 1) return tr('{n} weeks in a row', { n: r.streak });
  return tr('{n} times in a row', { n: r.streak });
}

/** Is there something to tick off today? "x times a week" is done with for now once it's reached. */
export const isForToday = (r) => r.active !== 0 && r.due !== false && (r.done || !r.period_satisfied);

/** Tell that something became a routine, with a way to see it. */
export const saidRoutine = (name) =>
  toast({ text: tr('“{title}” is now a routine', { title: name }), action: { label: tr('Show'), run: () => (window.location.hash = '#/routines') } });

/**
 * Save what was typed in an add field (parseQuickTask): a repeat makes it a
 * routine, everything else a task. `task`: more task fields; `quest_id` counts
 * for both. A new routine is announced with a toast unless `say` is false.
 */
export async function addTyped(parsed, { quest_id = null, ...task } = {}, say = true) {
  if (parsed.routine) {
    const routine = await api.post('/api/routines', { ...parsed.routine, quest_id });
    if (say) saidRoutine(parsed.routine.name);
    return { routine };
  }
  return { task: await api.post('/api/tasks', { title: parsed.title, due: parsed.due, ...task, ...(quest_id ? { quest_id } : {}) }) };
}

/** Tick a routine off (or not) for a day. */
export const logRoutine = (r, done, date = todayIso()) => api.post(`/api/routines/${r.id}/log`, { date, done });
