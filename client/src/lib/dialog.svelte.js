// In-app replacements for the browser's confirm() / prompt(), rendered by
// components/DialogHost.svelte (mounted once in App.svelte), plus the stack
// that lets only the top-most modal react to Escape.
//
//   if (!(await confirmDialog({ title, message, confirmLabel, danger: true }))) return;
//   const url = await promptDialog({ title: 'Link address', value: 'https://' }); // null = cancelled

import { tr } from '../i18n/index.js';
export const dialog = $state({ current: null }); // { kind, title, message, confirmLabel, cancelLabel, danger, value, placeholder, resolve }

function open(kind, opts) {
  // A second request while one is open: the first one is answered "cancel".
  dialog.current?.resolve(dialog.current.kind === 'prompt' ? null : false);
  return new Promise((resolve) => {
    dialog.current = {
      kind,
      title: opts.title || (kind === 'prompt' ? tr('Enter a value') : tr('Are you sure?')),
      message: opts.message || '',
      confirmLabel: opts.confirmLabel || 'OK',
      cancelLabel: opts.cancelLabel || tr('Cancel'),
      danger: !!opts.danger,
      value: opts.value ?? '',
      placeholder: opts.placeholder || '',
      resolve: (v) => {
        dialog.current = null;
        resolve(v);
      },
    };
  });
}

/** Resolves true (confirmed) or false. */
export const confirmDialog = (opts = {}) => open('confirm', opts);
/** Resolves the entered text, or null if cancelled. */
export const promptDialog = (opts = {}) => open('prompt', opts);

// ---- modal stack (Escape closes only the top one) ----------------------------------
const stack = [];
export function pushModal(id) {
  stack.push(id);
  return () => {
    const i = stack.lastIndexOf(id);
    if (i >= 0) stack.splice(i, 1);
  };
}
export const isTopModal = (id) => stack[stack.length - 1] === id;
/** Is any modal (or confirm/prompt) open? Plain-key shortcuts pause then. */
export const anyModalOpen = () => stack.length > 0 || !!dialog.current;
