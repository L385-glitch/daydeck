<script>
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { attachDragReorder } from '../lib/dnd.js';

  let {
    page,
    counts,
    theme,
    onThemeToggle,
    navMode = null,
    onNavModeToggle = null,
    onNavigate = null,
    order = [],
    onReorder = null,
    min = false,
    onMinToggle = null,
  } = $props();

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
  class="flex items-center gap-2.5 px-2 mb-8 {min ? 'justify-center' : ''}"
  title="Daydeck"
  onclick={onNavigate}
>
  <div class="w-9 h-9 rounded-xl bg-indigo-500/20 ring-1 ring-indigo-500/40 grid place-items-center text-indigo-400 font-bold shrink-0">D</div>
  {#if !min}<span class="font-semibold text-zinc-100 tracking-tight">Daydeck</span>{/if}
</a>

<nav bind:this={navEl} class="flex flex-col gap-0.5 flex-1">
  {#each order as item (item.id)}
    <a
      data-id={item.id}
      href="#/{item.id}"
      draggable="false"
      title={item.label}
      class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors {min ? 'justify-center' : ''} {page === item.id
        ? 'bg-zinc-800/70 text-zinc-100'
        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}"
      onclick={onNavigate}
    >
      <Icon name={item.icon} cls="w-[18px] h-[18px] shrink-0" />
      {#if !min}
        <span class="flex-1">{item.label}</span>
        {#if counts[item.id] > 0}
          <span class="text-[11px] rounded-full bg-zinc-800 px-1.5 py-0.5 text-zinc-400">{counts[item.id]}</span>
        {/if}
      {/if}
    </a>
  {/each}
</nav>

<div class="flex flex-col gap-0.5 border-t border-zinc-800/60 pt-3 mt-3">
  {#if onMinToggle}
    <button
      type="button"
      onclick={onMinToggle}
      title={min ? 'Expand sidebar' : 'Minimize sidebar'}
      class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 {min ? 'justify-center' : ''}"
    >
      <Icon name={min ? 'chevronRight' : 'chevronLeft'} cls="w-[18px] h-[18px] shrink-0" />
      {#if !min}<span class="flex-1 text-left">Minimize</span>{/if}
    </button>
  {/if}
  {#if navMode}
    <button
      type="button"
      onclick={onNavModeToggle}
      title={navMode === 'sidebar' ? 'Bottom tabs' : 'Sidebar'}
      class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 {min ? 'justify-center' : ''}"
    >
      <Icon name={navMode === 'sidebar' ? 'panelBottom' : 'panelLeft'} cls="w-[18px] h-[18px] shrink-0" />
      {#if !min}{navMode === 'sidebar' ? 'Bottom tabs' : 'Sidebar'}{/if}
    </button>
  {/if}
  <button
    type="button"
    role="switch"
    aria-checked={theme === 'light'}
    aria-label="Appearance: {theme === 'dark' ? 'dark' : 'light'}"
    title="Appearance"
    onclick={onThemeToggle}
    class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 cursor-pointer {min ? 'justify-center' : ''}"
  >
    <Icon name={theme === 'dark' ? 'sun' : 'moon'} cls="w-[18px] h-[18px] shrink-0" />
    {#if !min}
      <span class="flex-1 text-left">Appearance</span>
      <span
        class="relative h-5 w-9 shrink-0 rounded-full ring-1 transition-colors {theme === 'light'
          ? 'bg-indigo-500/80 ring-indigo-500'
          : 'bg-zinc-800 ring-zinc-700'}"
      >
        <span
          class="absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white transition-all {theme === 'light'
            ? 'left-[18px]'
            : 'left-0.5'}"
        ></span>
      </span>
    {/if}
  </button>
  <a
    href="#/settings"
    title="Settings"
    class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 {min ? 'justify-center' : ''}"
    onclick={onNavigate}
  >
    <Icon name="gear" cls="w-[18px] h-[18px] shrink-0" />
    {#if !min}Settings{/if}
  </a>
</div>
