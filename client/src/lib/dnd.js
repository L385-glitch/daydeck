// Pointer-based drag-to-reorder for a list of items.
// - Mouse: press and move an item to drag it.
// - Touch: press and hold an item (~220ms) to "lift" it, then drag. A quick
//   swipe still scrolls normally (the drag is cancelled if the finger moves
//   before the hold completes).
//
// Items are plain elements inside `container` that carry a `data-id` attribute.
// The helper uses event delegation on the container, so it keeps working as the
// list re-renders. It calls `onReorder(newIds)` live while dragging and expects
// the list to re-render in that order.
//
// Returns a cleanup function that removes all listeners.

const MOVE_THRESHOLD = 6; // px of movement before a mouse drag starts
const CANCEL_SLOP = 12; // px of movement that cancels a pending touch lift
const LONG_PRESS_MS = 220; // hold duration to lift a touch drag

export function attachDragReorder(container, { getIds, onReorder, axis = 'vertical' }) {
  const isVert = axis === 'vertical';
  let drag = null; // { id, pointerId, startX, startY, lifted, moved, isTouch }
  let longPressTimer = null;
  let suppressClick = false;

  const itemElFor = (id) => container.querySelector(`[data-id="${id}"]`);

  function clearTimer() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function lift() {
    if (!drag) return;
    drag.lifted = true;
    itemElFor(drag.id)?.classList.add('dd-dragging');
    try {
      navigator.vibrate && navigator.vibrate(10);
    } catch {
      /* ignore */
    }
  }

  function endDrag() {
    if (!drag) return;
    itemElFor(drag.id)?.classList.remove('dd-dragging');
    if (drag.moved) suppressClick = true;
    clearTimer();
    drag = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
  }

  // Where should the dragged item land? Count how many of the *other* items the
  // pointer is past (by their midpoint) and insert the dragged id there.
  function computeNewOrder(clientX, clientY) {
    const ids = getIds();
    const others = ids.filter((id) => id !== drag.id);
    const pos = isVert ? clientY : clientX;
    let k = 0;
    for (const id of others) {
      const el = itemElFor(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const mid = isVert ? r.top + r.height / 2 : r.left + r.width / 2;
      if (pos > mid) k++;
    }
    const next = [...others];
    next.splice(k, 0, drag.id);
    return next;
  }

  function onPointerDown(e) {
    if (drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target.closest ? e.target.closest('[data-id]') : null;
    if (!target || !container.contains(target)) return;
    const id = target.getAttribute('data-id');
    if (!id) return;

    drag = {
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lifted: false,
      moved: false,
      isTouch: e.pointerType === 'touch',
    };
    if (drag.isTouch) {
      longPressTimer = setTimeout(() => {
        if (drag && !drag.moved) lift();
      }, LONG_PRESS_MS);
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);

    if (!drag.lifted) {
      if (drag.isTouch) {
        // Moved before the hold completed -> it's a scroll, not a drag.
        if (dist > CANCEL_SLOP) endDrag();
        return;
      }
      if (dist > MOVE_THRESHOLD) lift();
      else return;
    }

    drag.moved = true;
    if (e.cancelable) e.preventDefault();
    const next = computeNewOrder(e.clientX, e.clientY);
    const cur = getIds();
    if (next.join('\u0000') !== cur.join('\u0000')) onReorder(next);
  }

  function onPointerUp() {
    endDrag();
  }

  function onPointerCancel() {
    endDrag();
  }

  // Stop the page/nav from scrolling while a touch drag is active.
  function onTouchMove(e) {
    if (drag && drag.lifted && e.cancelable) e.preventDefault();
  }

  // The tabs are <a> links; without this, mousedown+move starts the browser's
  // native link drag, which fires pointercancel and kills the pointer events.
  function onDragStart(e) {
    e.preventDefault();
  }

  // Swallow the click that follows a drag so the link doesn't navigate.
  function onClickCapture(e) {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }
  }

  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('touchmove', onTouchMove, { passive: false });
  container.addEventListener('dragstart', onDragStart);
  container.addEventListener('click', onClickCapture, true);

  return function cleanup() {
    clearTimer();
    endDrag();
    container.removeEventListener('pointerdown', onPointerDown);
    container.removeEventListener('touchmove', onTouchMove);
    container.removeEventListener('dragstart', onDragStart);
    container.removeEventListener('click', onClickCapture, true);
  };
}
