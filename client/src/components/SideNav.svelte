<script>
  import { tr } from '../i18n/index.js';
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { attachDragReorder } from '../lib/dnd.js';

  // rail     = desktop hover sidebar: a strip of icons that the shell widens
  //            on hover. Icons keep their place and labels fade in, so
  //            nothing jumps while it opens.
  // expanded = (rail only) the shell has it open right now.
  let {
    page,
    counts,
    navMode = null,
    onNavModeToggle = null,
    onNavigate = null,
    onQuickAdd = null,
    onFeedback = null,
    feedbackDot = false,
    order = [],
    onReorder = null,
    rail = false,
    expanded = true,
  } = $props();

  const showLabels = $derived(!rail || expanded);
  const quickKey = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Ctrl K';
  // In rail mode icons sit at a fixed x (centered in the 4rem strip); labels
  // are always rendered and only fade, so the row never re-flows.
  const itemPad = $derived(rail ? 'px-[15px]' : 'px-3');
  const labelCls = $derived(`transition-opacity duration-150 ${showLabels ? 'opacity-100' : 'opacity-0'}`);

  let navEl;
  onMount(() => {
    if (!navEl || !onReorder) return;
    return attachDragReorder(navEl, {
      getIds: () => order.map((i) => i.id),
      onReorder,
      axis: 'vertical',
    });
  });
</script>

<a
  href="#/today"
  class="flex items-center gap-2.5 mb-8 {rail ? 'px-[6px]' : 'px-2'}"
  title="Daydeck"
  onclick={onNavigate}
>
  <div class="w-9 h-9 rounded-xl bg-indigo-500/20 ring-1 ring-indigo-500/40 grid place-items-center text-indigo-400 font-bold shrink-0">D</div>
  <span class="font-semibold text-zinc-100 tracking-tight {labelCls}">Daydeck</span>
</a>

{#if onQuickAdd}
  <button
    type="button"
    onclick={onQuickAdd}
    title={tr('Quick add task ({quickKey})', { quickKey })}
    class="mb-3 flex items-center gap-3 rounded-lg {itemPad} py-2 text-sm text-zinc-300 ring-1 ring-zinc-800 hover:bg-zinc-900 hover:text-zinc-100"
  >
    <Icon name="plus" cls="w-[18px] h-[18px] shrink-0 text-indigo-400" />
    <span class="flex-1 text-left {labelCls}">{tr('Quick add')}</span>
    {#if showLabels}<kbd class="hidden rounded bg-zinc-800 px-1 font-mono text-[10px] text-zinc-500 md:inline {labelCls}">{quickKey}</kbd>{/if}
  </button>
{/if}

<nav bind:this={navEl} class="flex flex-col gap-0.5 flex-1" data-tour="nav">
  {#each order as item (item.id)}
    <a
      data-id={item.id}
      href="#/{item.id}"
      draggable="false"
      title={showLabels ? undefined : item.label}
      class="relative flex items-center gap-3 rounded-lg {itemPad} py-2 text-sm transition-colors {page === item.id
        ? 'bg-zinc-800/70 text-zinc-100'
        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}"
      onclick={onNavigate}
    >
      <Icon name={item.icon} cls="w-[18px] h-[18px] shrink-0" />
      <span class="flex-1 {labelCls}">{item.label}</span>
      {#if counts[item.id] > 0}
        {#if showLabels}
          <span class="text-[11px] rounded-full bg-zinc-800 px-1.5 py-0.5 text-zinc-400">{counts[item.id]}</span>
        {:else}
          <!-- collapsed rail: a dot on the icon instead of the number -->
          <span class="absolute left-[30px] top-1.5 h-1.5 w-1.5 rounded-full bg-indigo-400"></span>
        {/if}
      {/if}
    </a>
  {/each}
</nav>

<div class="flex flex-col gap-0.5 border-t border-zinc-800/60 pt-3 mt-3">
  {#if navMode}
    <button
      type="button"
      onclick={onNavModeToggle}
      title={navMode === 'sidebar' ? tr('Bottom tabs') : tr('Sidebar')}
      class="flex items-center gap-3 rounded-lg {itemPad} py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
    >
      <Icon name={navMode === 'sidebar' ? 'panelBottom' : 'panelLeft'} cls="w-[18px] h-[18px] shrink-0" />
      <span class={labelCls}>{navMode === 'sidebar' ? tr('Bottom tabs') : tr('Sidebar')}</span>
    </button>
  {/if}
  {#if onFeedback}
    <button
      type="button"
      onclick={onFeedback}
      title={showLabels ? undefined : tr('Send feedback')}
      class="flex items-center gap-3 rounded-lg {itemPad} py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
    >
      <span class="relative shrink-0">
        <Icon name="message" cls="w-[18px] h-[18px]" />
        {#if feedbackDot}<span class="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-blue-500 ring-2 ring-zinc-950" aria-label={tr('New')}></span>{/if}
      </span>
      <span class={labelCls}>{tr('Feedback')}</span>
    </button>
  {/if}
  <a
    href="#/settings"
    title={showLabels ? undefined : tr('Settings')}
    class="flex items-center gap-3 rounded-lg {itemPad} py-2 text-sm transition-colors {page === 'settings'
      ? 'bg-zinc-800/70 text-zinc-100'
      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}"
    onclick={onNavigate}
  >
    <Icon name="gear" cls="w-[18px] h-[18px] shrink-0" />
    <span class={labelCls}>{tr('Settings')}</span>
  </a>
</div>
