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
for (const [text, title, due] of cases) assert.deepEqual(parseQuickTask(text, now), { title, due }, text);
console.log(`quick add: ${cases.length} texts ok`);
