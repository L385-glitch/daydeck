// What every window needs, as an action on its card: it joins the stack that
// pauses the page's shortcuts, only the top one closes with Escape, Tab stays
// inside, and focus goes back to where it was.
//   <div use:modalLayer={{ onclose, dismissible }}>
import { pushModal, isTopModal } from './dialog.svelte.js';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

export function modalLayer(node, opts = {}) {
  const id = Symbol('modal');
  const before = document.activeElement;
  const pop = pushModal(id);

  function onKey(e) {
    if (!isTopModal(id)) return;
    if (e.key === 'Escape' && opts.dismissible !== false) {
      e.stopPropagation();
      opts.onclose?.();
    } else if (e.key === 'Tab') {
      const items = [...node.querySelectorAll(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
      if (!items.length) return e.preventDefault();
      const at = document.activeElement;
      const last = items[items.length - 1];
      const inside = node.contains(at);
      if (e.shiftKey && (!inside || at === items[0] || at === node)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || at === last)) {
        e.preventDefault();
        items[0].focus();
      }
    }
  }
  window.addEventListener('keydown', onKey, true);
  return {
    update: (next) => (opts = next || {}),
    destroy() {
      window.removeEventListener('keydown', onKey, true);
      pop();
      if (before && typeof before.focus === 'function' && document.contains(before)) before.focus();
    },
  };
}
