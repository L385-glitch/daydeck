// Small notices at the bottom of the screen, rendered by
// components/ToastHost.svelte (mounted once in App.svelte).
//
//   toast('Saved');
//   toast({ text: 'Couldn’t save', error: true });
//   toast({ text: 'Task done', action: { label: 'Undo', run: () => … } });
//
//   // Delete later, so it can be undone: the item disappears from the page
//   // right away; `commit` runs when the notice goes away (or the page is
//   // closed), `undo` puts the item back.
//   deferred({ text: 'Deleted “Milk”', commit: () => api.del(…), undo: () => … });

import { tr } from '../i18n/index.js';
export const toasts = $state({ list: [] });

let seq = 0;
const timers = new Map();

export function dismiss(id) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  toasts.list = toasts.list.filter((t) => t.id !== id);
}

export function toast(opts) {
  const o = typeof opts === 'string' ? { text: opts } : opts;
  const id = ++seq;
  const t = { id, text: o.text, error: !!o.error, action: o.action || null };
  // Newest last; never more than three at once.
  toasts.list = [...toasts.list, t].slice(-3);
  const ms = o.timeout ?? (o.error ? 8000 : o.action ? 6000 : 3500);
  timers.set(
    id,
    setTimeout(() => {
      o.onexpire?.();
      dismiss(id);
    }, ms)
  );
  return id;
}

// Deletions waiting for their notice to expire. Flushed when the page is
// hidden/closed, so a delete is never lost by closing the tab.
const pending = new Map();
const toastOf = new Map(); // deferred key -> toast id

export function deferred({ text, commit, undo, timeout = 6000 }) {
  const key = ++seq;
  const run = () => {
    if (!pending.has(key)) return;
    pending.delete(key);
    Promise.resolve()
      .then(commit)
      .catch((e) => toast({ text: tr('Couldn’t finish: {message}', { message: e.message }), error: true }));
  };
  pending.set(key, run);
  const id = toast({
    text,
    timeout,
    onexpire: run,
    action: {
      label: tr('Undo'),
      run: () => {
        if (!pending.delete(key)) return;
        undo?.();
      },
    },
  });
  toastOf.set(key, id);
}

function flushPending() {
  for (const [key, run] of [...pending.entries()]) {
    run();
    dismiss(toastOf.get(key));
    toastOf.delete(key);
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPending);
  // Another page loads its own copy of the data: finish deletes first, so a
  // deleted item doesn't reappear there.
  window.addEventListener('hashchange', flushPending);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushPending());
}
