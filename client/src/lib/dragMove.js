// Svelte action for dragging calendar events.
//
// Mouse/pen: a drag starts after the pointer moves 4px. Touch: press and hold
// for 350 ms first (so swiping still scrolls the page). A finished drag never
// also counts as a click. Escape cancels.
//
//   use:dragMove={{ enabled, onStart, onMove({ dx, dy, x, y }), onEnd({ dx, dy, x, y }), onCancel }}
export function dragMove(node, options) {
  let o = options || {};
  let st = null; // { id, x, y, type, active }
  let holdTimer = null;
  let swallowClick = false;

  function down(e) {
    if (!o.enabled || e.button > 0 || st) return;
    st = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, active: false, last: { dx: 0, dy: 0, x: e.clientX, y: e.clientY } };
    if (e.pointerType === 'touch') {
      holdTimer = setTimeout(() => st && activate(), 350);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
  }

  function activate() {
    st.active = true;
    try {
      node.setPointerCapture(st.id);
    } catch {
      /* pointer already gone */
    }
    document.body.style.userSelect = 'none';
    navigator.vibrate?.(8);
    o.onStart?.();
  }

  function move(e) {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x;
    const dy = e.clientY - st.y;
    if (!st.active) {
      if (st.type === 'touch') {
        if (Math.hypot(dx, dy) > 8) finish(); // it's a scroll, not a hold
        return;
      }
      if (Math.hypot(dx, dy) < 4) return;
      activate();
    }
    e.preventDefault();
    st.last = { dx, dy, x: e.clientX, y: e.clientY };
    o.onMove?.(st.last);
  }

  function up(e) {
    if (!st || e.pointerId !== st.id) return;
    const active = st.active;
    const last = { dx: e.clientX - st.x, dy: e.clientY - st.y, x: e.clientX, y: e.clientY };
    finish();
    if (active) {
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 0);
      o.onEnd?.(last);
    }
  }

  function cancel() {
    const active = st?.active;
    finish();
    if (active) o.onCancel?.();
  }

  function key(e) {
    if (e.key === 'Escape' && st?.active) {
      e.stopPropagation();
      cancel();
    }
  }

  function finish() {
    clearTimeout(holdTimer);
    st = null;
    document.body.style.userSelect = '';
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key);
  }

  function click(e) {
    if (swallowClick) {
      e.stopPropagation();
      e.preventDefault();
    }
  }

  // While a touch drag is active, the page must not scroll.
  function touchmove(e) {
    if (st?.active) e.preventDefault();
  }

  node.addEventListener('pointerdown', down);
  node.addEventListener('click', click, true);
  node.addEventListener('touchmove', touchmove, { passive: false });
  node.addEventListener('contextmenu', (e) => st && e.preventDefault());

  return {
    update(n) {
      o = n || {};
    },
    destroy() {
      finish();
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('click', click, true);
      node.removeEventListener('touchmove', touchmove);
    },
  };
}
