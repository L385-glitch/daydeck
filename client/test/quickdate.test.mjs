// Quick add's dates and times (src/lib/quickDate.js).
// Run: npm run test:offline --workspace client
import assert from 'node:assert/strict';
import { parseQuickTask } from '../src/lib/quickDate.js';

const now = new Date(2026, 11, 23, 10, 30); // Wednesday
const cases = [
  ['Call the dentist tomorrow', 'Call the dentist', '2026-12-24'],
  ['Hand in report fri', 'Hand in report', '2026-12-25'],
  ['Hand in report by friday 14:00', 'Hand in report', '2026-12-25T14:00'],
  ['Hand in report next friday', 'Hand in report', '2026-12-25'],
  ['Call mum tomorrow at 9', 'Call mum', '2026-12-24T09:00'],
  ['Call mum tomorrow 3pm', 'Call mum', '2026-12-24T15:00'],
  ['Call mum tomorrow 3:30 pm', 'Call mum', '2026-12-24T15:30'],
  ['Lunch 12:00', 'Lunch', '2026-12-23T12:00'],
  ['Standup at 9:15', 'Standup', '2026-12-24T09:15'],
  ['Zahnarzt morgen 14 Uhr', 'Zahnarzt', '2026-12-24T14:00'],
  ['Zahnarzt montag um 8:05', 'Zahnarzt', '2026-12-28T08:05'],
  ['Bericht bis fr', 'Bericht', '2026-12-25'],
  ['Bericht am Do.', 'Bericht', '2026-12-24'],
  ['Bericht am Donnerstag', 'Bericht', '2026-12-24'],
  ['Putzen nächste Woche', 'Putzen', '2026-12-28'],
  ['Putzen in 3 Tagen', 'Putzen', '2026-12-26'],
  ['Putzen in 2 weeks', 'Putzen', '2027-01-06'],
  ['Exam 12.1. 8:00', 'Exam', '2027-01-12T08:00'],
  ['Things I need to do', 'Things I need to do', null],
  ['Look at 9', 'Look at 9', null],
  ['Ratio 25:70', 'Ratio 25:70', null],
  ['Tomorrow', 'Tomorrow', null],
  ['tomorrow 14:00', 'tomorrow 14:00', null],
  ['Read chapter 12', 'Read chapter 12', null],
  ['', '', null],
];
for (const [text, title, due] of cases) assert.deepEqual(parseQuickTask(text, now), { title, due, repeat: null, routine: null }, text);

// More ways to write it, in English and German, and texts that must stay titles.
const xmas = new Date(2026, 11, 25, 11, 0); // Friday
const more = [
  ['Call the dentist 6. jan', 'Call the dentist', '2027-01-06'],
  ['Call the dentist 6 Jan 14:00', 'Call the dentist', '2027-01-06T14:00'],
  ['Pay rent jan 6th', 'Pay rent', '2027-01-06'],
  ['Pay rent on the 6th', 'Pay rent on the 6th', null],
  ['Hand in report 6th of January 2028', 'Hand in report', '2028-01-06'],
  ['Miete zahlen am 1. Februar', 'Miete zahlen', '2027-02-01'],
  ['Miete zahlen am 1. Februar um 9 Uhr', 'Miete zahlen', '2027-02-01T09:00'],
  ['Zahnarzt morgen 14 Uhr', 'Zahnarzt', '2026-12-26T14:00'],
  ['Zahnarzt um 14 Uhr am 6. Januar', 'Zahnarzt', '2027-01-06T14:00'],
  ['Bericht abgeben bis Fr', 'Bericht abgeben', '2027-01-01'],
  ['Bericht abgeben nächsten Montag', 'Bericht abgeben', '2026-12-28'],
  ['Fenster putzen am Wochenende', 'Fenster putzen', '2026-12-26'],
  ['Steuern in zwei Wochen', 'Steuern', '2027-01-08'],
  ['Passport in 3 months', 'Passport', '2027-03-25'],
  ['Rechnung Ende Monat', 'Rechnung', '2026-12-31'],
  ['Read chapter 6.1', 'Read chapter 6.1', null],
  ['Abgabe am 6.1', 'Abgabe', '2027-01-06'],
  ['Abgabe 6.1.', 'Abgabe', '2027-01-06'],
  ['Abgabe 6. 1. 2027', 'Abgabe', '2027-01-06'],
  ['Am 6. Januar Zahnarzt anrufen', 'Zahnarzt anrufen', '2027-01-06'],
  ['Take out the trash every monday', 'Take out the trash', '2026-12-28', 'weekly'],
  ['Pflanzen giessen jeden Montag 9 Uhr', 'Pflanzen giessen', '2026-12-28T09:00', 'weekly'],
  ['Vitamine täglich', 'Vitamine', '2026-12-25', 'daily'],
  ['Tomorrow', 'Tomorrow', null],
  ['Look at 9', 'Look at 9', null],
  ['Meeting tomorrow at 9', 'Meeting', '2026-12-26T09:00'],
  ['Buy 3 may bells', 'Buy 3 may bells', null],
  ['Das musst du so', 'Das musst du so', null],
  ['Einkaufen heute Abend', 'Einkaufen', '2026-12-25'],
  ['Party 24.12.', 'Party', '2027-12-24'],
  ['Submit fri', 'Submit', '2027-01-01'],
  ['Essay 14. März', 'Essay', '2027-03-14'],
  ['Call mum noon', 'Call mum', '2026-12-25T12:00'],
  ['Test 31. feb', 'Test 31. feb', null],
  ['Mail Anna', 'Mail Anna', null],
  ['Kapitel 3 lesen', 'Kapitel 3 lesen', null],
  ['Plan the march', 'Plan the march', null],
  ['Buy milk 3pm', 'Buy milk', '2026-12-25T15:00'],
  ['Call at 9am', 'Call', '2026-12-26T09:00'],
  ['Guten Morgen Karte', 'Guten Morgen Karte', null],
  ['Yoga daily 7:00', 'Yoga', '2026-12-26T07:00', 'daily'],
  ['Yoga 18:00 täglich', 'Yoga', '2026-12-25T18:00', 'daily'],
  ['Pay rent monthly on 1 Feb', 'Pay rent', '2027-02-01', 'monthly'],
  ['Team lunch at noon on friday', 'Team lunch', '2027-01-01T12:00'],
  ['Meet Sam next month', 'Meet Sam', '2027-01-01'],
  ['Plan the weekend', 'Plan the weekend', null],
  ['Clean up this weekend', 'Clean up', '2026-12-26'],
  ['Update to 3.12', 'Update to 3.12', null],
  ['Fix version 6.1 2027', 'Fix version 6.1 2027', null],
  ['6 Jan call the dentist', 'call the dentist', '2027-01-06'],
  ['Bis Fr 14 Uhr', 'Bis Fr 14 Uhr', null],
  ['Every monday', 'Every monday', null],
  ['Talk about the constructor', 'Talk about the constructor', null],
  ['Bring in constructor days', 'Bring in constructor days', null],
];
for (const [text, title, due, repeat = null] of more) {
  const { routine, ...rest } = parseQuickTask(text, xmas);
  assert.deepEqual(rest, { title, due, repeat }, text);
  assert.equal(!!routine, !!repeat, text);
}

// Repeats → what POST /api/routines gets. xmas is Friday, 25 December.
const w = (...days) => ({ frequency: 'weekly', days });
const every = (every_n, every_unit, more = {}) => ({ frequency: 'every', every_n, every_unit, start_on: '2026-12-25', ...more });
const times = (repeat_count, repeat_period) => ({ frequency: 'custom', repeat_count, repeat_period });
const repeats = [
  ['Yoga daily', 'Yoga', { frequency: 'daily' }],
  ['Vitamine jeden Tag', 'Vitamine', { frequency: 'daily' }],
  ['Emails every weekday', 'Emails', { frequency: 'weekdays' }],
  ['Mails werktags', 'Mails', { frequency: 'weekdays' }],
  ['Long run every weekend', 'Long run', { frequency: 'weekend' }],
  ['Water the plants every Monday', 'Water the plants', w(1)],
  ['Training every Mon and Thu 18:00', 'Training 18:00', w(1, 4)],
  ['Training jeden Mo und Do', 'Training', w(1, 4)],
  ['Training every mon, wed and fri', 'Training', w(1, 3, 5)],
  ['Fussball dienstags 19:30', 'Fussball 19:30', w(2)],
  ['Clean the kitchen weekly', 'Clean the kitchen', w(5)],
  ['Pay rent monthly on 1 Feb', 'Pay rent', { frequency: 'monthly', month_day: 1 }],
  ['Miete monatlich', 'Miete', { frequency: 'monthly', month_day: 25 }],
  ['Take out the bins every 2 weeks', 'Take out the bins', every(2, 'week', { days: [5] })],
  ['Bins every other week on Tuesday', 'Bins', every(2, 'week', { days: [2] })],
  ['Papier jede zweite Woche', 'Papier', every(2, 'week', { days: [5] })],
  ['Kehricht alle zwei Wochen am Montag', 'Kehricht', every(2, 'week', { days: [1] })],
  ['Hausputz alle 3 Tage', 'Hausputz', every(3, 'day')],
  ['Joggen jeden zweiten Tag', 'Joggen', every(2, 'day')],
  ['Dentist every 6 months', 'Dentist', every(6, 'month', { month_day: 25 })],
  ['Backup every other month', 'Backup', every(2, 'month', { month_day: 25 })],
  ['Go running 3 times a week', 'Go running', times(3, 'week')],
  ['Joggen 3x pro Woche', 'Joggen', times(3, 'week')],
  ['Joggen dreimal pro Woche', 'Joggen', times(3, 'week')],
  ['Rent once a month', 'Rent', times(1, 'month')],
  ['Miete einmal im Monat', 'Miete', times(1, 'month')],
  ['Call grandma twice a month', 'Call grandma', times(2, 'month')],
  // Not a repeat:
  ['Go swimming twice', 'Go swimming twice', null],
  ['Answer every question', 'Answer every question', null],
  ['Alle Fenster putzen', 'Alle Fenster putzen', null],
  ['Learn every 2 pages', 'Learn every 2 pages', null],
  ['Every 2 weeks', 'Every 2 weeks', null],
];
for (const [text, name, rule] of repeats) {
  const r = parseQuickTask(text, xmas);
  assert.deepEqual(r.routine, rule && { name, ...rule }, text);
  if (!rule) assert.equal(r.title, name, text);
}
console.log(`quick add: ${cases.length + more.length + repeats.length} texts ok`);
