// Keyboard shortcuts (ROADMAP Phase 3). Shell.svelte owns the global keys;
// pages register what "new" (N) and "search" (/) mean for them:
//   $effect(() => registerShortcut('new', () => …));
// Shortcuts never fire while typing in a field, with ⌘/Ctrl/Alt held, or
// while a dialog is open.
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
  { keys: ['1', '…', '9'], text: 'Open a tab (in your tab order)' },
  { keys: [','], text: 'Settings' },
  { keys: ['N'], text: 'New item on this page (task, routine, note, course, event)' },
  { keys: ['Ctrl', 'K'], text: 'Quick add a task from anywhere (⌘K on a Mac) — end with a date: “tomorrow”, “fri”, “12.1.”' },
  { keys: ['?'], text: 'This overview' },
  { keys: ['Esc'], text: 'Close a dialog' },
];

export const PAGE_SHORTCUTS = {
  calendar: [
    { keys: ['←', '→'], text: 'Previous / next' },
    { keys: ['T'], text: 'Today' },
    { keys: ['D', 'W', 'M'], text: 'Day / week / month view' },
    { keys: ['N'], text: 'New event' },
  ],
  notes: [
    { keys: ['/'], text: 'Search notes' },
    { keys: ['N'], text: 'New note' },
    { keys: ['Ctrl', 'Alt', 'N'], text: 'New note, also while typing (⌘⌥N on a Mac)' },
  ],
  tasks: [{ keys: ['N'], text: 'Add a task' }],
  routines: [{ keys: ['N'], text: 'Add a routine' }],
  study: [{ keys: ['N'], text: 'Add a course' }],
  quests: [{ keys: ['N'], text: 'New item on this tab (quest, task)' }],
};
