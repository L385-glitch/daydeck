// Keyboard shortcuts (ROADMAP Phase 3). Shell.svelte owns the global keys;
// pages register what "new" (N) and "search" (/) mean for them:
//   $effect(() => registerShortcut('new', () => …));
// Shortcuts never fire while typing in a field, with ⌘/Ctrl/Alt held, or
// while a dialog is open.
import { tr } from '../i18n/index.js';
import { anyModalOpen } from './dialog.svelte.js';

const handlers = {};

export function registerShortcut(action, fn) {
  handlers[action] = fn;
  return () => {
    if (handlers[action] === fn) delete handlers[action];
  };
}

/** Run a page's handler; false if the current page has none. */
export function runShortcut(action) {
  const fn = handlers[action];
  if (!fn) return false;
  fn();
  return true;
}

export function isTyping(e) {
  const t = e.target;
  return t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}

/** Should a plain-key shortcut react to this event? */
export function shortcutAllowed(e) {
  return !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e) && !anyModalOpen() && !e.defaultPrevented;
}

// Shown in the "?" overview.
export const GLOBAL_SHORTCUTS = [
  { keys: ['1', '…', '9'], text: tr('Open a tab (in your tab order)') },
  { keys: [','], text: tr('Settings') },
  { keys: ['N'], text: tr('New item on this page (task, routine, note, course, event)') },
  { keys: ['Ctrl', 'K'], text: tr('Quick add a task from anywhere (⌘K on a Mac) — end with a date: “tomorrow”, “fri”, “12.1.”') },
  { keys: ['?'], text: tr('This overview') },
  { keys: ['Esc'], text: tr('Close a dialog') },
];

export const PAGE_SHORTCUTS = {
  calendar: [
    { keys: ['←', '→'], text: tr('Previous / next') },
    { keys: ['T'], text: tr('Today') },
    { keys: ['D', 'W', 'M'], text: tr('Day / week / month view') },
    { keys: ['N'], text: tr('New event') },
  ],
  notes: [
    { keys: ['/'], text: tr('Search notes') },
    { keys: ['N'], text: tr('New note') },
    { keys: ['Ctrl', 'Alt', 'N'], text: tr('New note, also while typing (⌘⌥N on a Mac)') },
  ],
  tasks: [{ keys: ['N'], text: tr('Add a task') }],
  routines: [{ keys: ['N'], text: tr('Add a routine') }],
  study: [{ keys: ['N'], text: tr('Add a course') }],
  quests: [{ keys: ['N'], text: tr('New item on this tab (quest, task)') }],
};
