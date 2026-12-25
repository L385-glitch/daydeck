<script>
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import { MIN_W, MAX_W, MIN_H, MAX_H } from '../lib/widgets.js';

  let { items, onReorder, onResize, body } = $props();

  const GAP = 16;
  const ROW = 48;

  let gridEl = $state(null);
  const els = {};

  let drag = null;
  let resizing = null;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ---------- drag to reorder ----------

  function startDrag(e, id) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = els[id];
    if (!el) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture unavailable */
    }
    const rect = el.getBoundingClientRect();
    drag = {
      id,
      ox: e.clientX - rect.left,
      oy: e.clientY - rect.top,
      startX: e.clientX,
      startY: e.clientY,
      rect,
      started: false,
      ghost: null,
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragEnd);
  }

  function onDragMove(e) {
    if (!drag) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
      const el = els[drag.id];
      const ghost = el.cloneNode(true);
      ghost.querySelectorAll('.dd-resize').forEach((n) => n.remove());
      const srcBody = el.querySelector('.dd-body');
      const ghostBody = ghost.querySelector('.dd-body');
      if (srcBody && ghostBody) ghostBody.scrollTop = srcBody.scrollTop;
      ghost.classList.add('dd-ghost');
      ghost.style.width = `${drag.rect.width}px`;
      ghost.style.height = `${drag.rect.height}px`;
      document.body.appendChild(ghost);
      el.classList.add('dd-source');
      document.body.classList.add('dd-dragging');
      drag.started = true;
      drag.ghost = ghost;
    }
    drag.ghost.style.left = `${e.clientX - drag.ox}px`;
    drag.ghost.style.top = `${e.clientY - drag.oy}px`;
    reorderUnder(e);
  }

  function reorderUnder(e) {
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const target = under && under.closest ? under.closest('[data-widget]') : null;
    const tid = target ? target.getAttribute('data-widget') : null;
    if (!tid || tid === drag.id) return;
    const ids = items.map((i) => i.id);
    const from = ids.indexOf(drag.id);
    const to = ids.indexOf(tid);
    if (from === -1 || to === -1 || from === to) return;
    const next = ids.slice();
    next.splice(from, 1);
    next.splice(to, 0, drag.id);
    onReorder(next);
  }

  function onDragEnd() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    if (drag) {
      if (drag.ghost) drag.ghost.remove();
      const el = els[drag.id];
      if (el) el.classList.remove('dd-source');
      document.body.classList.remove('dd-dragging');
    }
    drag = null;
  }

  // ---------- edge resize ----------

  function startResize(e, id, dir) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const item = items.find((i) => i.id === id);
    if (!item || !gridEl) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture unavailable */
    }
    const rect = gridEl.getBoundingClientRect();
    resizing = {
      id,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      w0: item.w,
      h0: item.h,
      colW: (rect.width - GAP * 11) / 12,
      rowH: ROW + GAP,
      lastW: item.w,
      lastH: item.h,
    };
    document.body.classList.add('dd-resizing');
    window.addEventListener('pointermove', onResizeMove);
    window.addEventListener('pointerup', onResizeEnd);
    window.addEventListener('pointercancel', onResizeEnd);
  }

  function onResizeMove(e) {
    if (!resizing) return;
    const r = resizing;
    const w = r.dir === 'w' ? clamp(r.w0 + Math.round((e.clientX - r.startX) / r.colW), MIN_W, MAX_W) : r.lastW;
    const h = r.dir === 'h' ? clamp(r.h0 + Math.round((e.clientY - r.startY) / r.rowH), MIN_H, MAX_H) : r.lastH;
    if (w !== r.lastW || h !== r.lastH) {
      r.lastW = w;
      r.lastH = h;
      onResize(r.id, r.dir === 'w' ? { w } : { h });
    }
  }

  function onResizeEnd() {
    window.removeEventListener('pointermove', onResizeMove);
    window.removeEventListener('pointerup', onResizeEnd);
    window.removeEventListener('pointercancel', onResizeEnd);
    document.body.classList.remove('dd-resizing');
    resizing = null;
  }
</script>

<div class="dd-grid" bind:this={gridEl}>
  {#each items as item (item.id)}
    <div
      data-widget={item.id}
      class="dd-item card relative flex min-w-0 flex-col overflow-hidden"
      style="grid-column: span {item.w}; grid-row: span {item.h}; --h: {item.h};"
      bind:this={els[item.id]}
    >
      <header class="flex shrink-0 select-none items-center gap-2 px-4 pb-1 pt-3">
        <button
          type="button"
          class="tap dd-grip -ml-1.5 cursor-grab rounded-md p-1 text-zinc-500 transition-colors hover:bg-zinc-800/60 hover:text-zinc-300"
          aria-label={tr('Drag to move {title}', { title: item.title })}
          onpointerdown={(e) => startDrag(e, item.id)}
        >
          <Icon name="grip" cls="w-4 h-4" />
        </button>
        <Icon name={item.icon} cls="w-4 h-4 shrink-0 text-indigo-400" />
        <h2 class="min-w-0 flex-1 truncate text-[15px] font-medium text-zinc-100">{item.title}</h2>
        {#if item.action}
          <a href={item.action.href} class="tap shrink-0 text-xs text-zinc-400 transition-colors hover:text-zinc-200">{item.action.label}</a>
        {/if}
      </header>
      <div class="dd-body min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {@render body(item)}
      </div>
      <div
        class="dd-resize dd-resize-w"
        role="separator"
        aria-orientation="vertical"
        aria-label={tr('Drag to change {title} width', { title: item.title })}
        onpointerdown={(e) => startResize(e, item.id, 'w')}
      ></div>
      <div
        class="dd-resize dd-resize-h"
        role="separator"
        aria-orientation="horizontal"
        aria-label={tr('Drag to change {title} height', { title: item.title })}
        onpointerdown={(e) => startResize(e, item.id, 'h')}
      ></div>
    </div>
  {/each}
</div>

<style>
  .dd-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    grid-auto-rows: 48px;
    gap: 16px;
  }

  .dd-item {
    min-height: 0;
  }

  .dd-grip {
    touch-action: none;
  }

  .dd-resize {
    position: absolute;
    z-index: 5;
    opacity: 0;
    transition: opacity 0.15s ease;
    touch-action: none;
  }

  .dd-item:hover .dd-resize {
    opacity: 1;
  }

  /* Touch devices have no hover: show the handles always and make them fatter. */
  @media (hover: none) {
    .dd-resize {
      opacity: 0.5;
    }
    .dd-resize-h {
      height: 20px;
    }
    .dd-resize-w {
      width: 20px;
    }
  }

  .dd-resize-w {
    top: 8px;
    bottom: 8px;
    right: 0;
    width: 10px;
    cursor: col-resize;
  }

  .dd-resize-h {
    left: 8px;
    right: 8px;
    bottom: 0;
    height: 10px;
    cursor: row-resize;
  }

  .dd-resize::after {
    content: '';
    position: absolute;
    background: rgb(129 140 248 / 0.6);
    border-radius: 9999px;
    box-shadow: 0 0 0 3px rgb(129 140 248 / 0.15);
  }

  .dd-resize-w::after {
    top: 50%;
    left: 50%;
    width: 3px;
    height: 28px;
    transform: translate(-50%, -50%);
  }

  .dd-resize-h::after {
    top: 50%;
    left: 50%;
    width: 28px;
    height: 3px;
    transform: translate(-50%, -50%);
  }

  :global(.dd-ghost) {
    position: fixed;
    margin: 0;
    z-index: 60;
    pointer-events: none;
    opacity: 0.95;
    transform: rotate(1.2deg) scale(1.02);
    box-shadow: 0 16px 48px rgb(0 0 0 / 0.5);
  }

  :global(.dd-source) {
    opacity: 0.35;
  }

  :global(body.dd-dragging) {
    cursor: grabbing;
    user-select: none;
  }

  :global(body.dd-resizing) {
    user-select: none;
  }

  @media (max-width: 1023px) {
    .dd-grid {
      display: flex;
      flex-direction: column;
    }

    .dd-item {
      /* grid-row spans are ignored in flex layout — drive height from the saved
         row count instead: h rows of 48px + (h-1) gaps of 16px */
      height: calc(var(--h, 5) * 64px - 16px);
      flex-shrink: 0;
    }

    /* On a phone a list widget is only as tall as its content; the saved
       height becomes its maximum (it scrolls beyond that). The schedule is a
       time grid, so it keeps its height. */
    .dd-item:not([data-widget='schedule']) {
      height: auto;
      max-height: calc(var(--h, 5) * 64px - 16px);
    }

    /* width is always full-screen here — only the height handle makes sense */
    .dd-resize-w {
      display: none;
    }

    .dd-resize-h {
      display: block;
      opacity: 0.5;
      height: 20px;
    }
  }
</style>
