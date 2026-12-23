<script>
  // The one dialog shell (ROADMAP Phase 3 "consistent dialogs"): backdrop,
  // centered card (bottom sheet on phones), title + close button, Escape and
  // backdrop click close it, focus moves in on open and back on close. Only
  // the top-most modal reacts to Escape (see lib/dialog.svelte.js).
  import Icon from './Icon.svelte';
  import { pushModal, isTopModal } from '../lib/dialog.svelte.js';

  let {
    open = $bindable(false),
    title = '',
    size = 'md', // 'sm' | 'md' | 'lg'
    onclose = null, // called instead of just closing (e.g. to resolve a promise)
    dismissible = true, // backdrop click / Escape close it
    children,
    footer = null,
  } = $props();

  const id = Symbol('modal');
  let card = $state(null);
  const WIDTH = { sm: 'sm:max-w-sm', md: 'sm:max-w-md', lg: 'sm:max-w-lg' };

  function close() {
    if (onclose) onclose();
    else open = false;
  }

  $effect(() => {
    if (!open) return;
    const before = document.activeElement;
    const pop = pushModal(id);
    // Focus the first field (or the card) once it is rendered.
    queueMicrotask(() => {
      const first = card?.querySelector('[data-autofocus]') || card?.querySelector('[autofocus], input:not([type=hidden]):not([disabled]), select, textarea, button:not([data-close])');
      (first || card)?.focus();
    });
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissible && isTopModal(id)) {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      pop();
      if (before && typeof before.focus === 'function' && document.contains(before)) before.focus();
    };
  });
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
    role="presentation"
    onclick={(e) => dismissible && e.target === e.currentTarget && close()}
  >
    <div
      bind:this={card}
      class="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-zinc-900 p-5 shadow-2xl ring-1 ring-zinc-800 outline-none sm:rounded-2xl {WIDTH[size] || WIDTH.md}"
      style="padding-bottom: max(1.25rem, env(safe-area-inset-bottom, 0px))"
      role="dialog"
      aria-modal="true"
      aria-label={title || undefined}
      tabindex="-1"
    >
      {#if title}
        <div class="mb-4 flex items-center justify-between gap-3">
          <h2 class="text-[15px] font-semibold text-zinc-100">{title}</h2>
          {#if dismissible}
            <button type="button" class="btn btn-ghost -mr-2 !p-1.5" onclick={close} aria-label="Close" data-close><Icon name="x" cls="w-4 h-4" /></button>
          {/if}
        </div>
      {/if}
      {@render children?.()}
      {#if footer}
        <div class="mt-5 flex flex-wrap items-center justify-end gap-2">{@render footer()}</div>
      {/if}
    </div>
  </div>
{/if}
