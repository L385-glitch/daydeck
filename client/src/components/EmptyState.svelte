<script>
  // What a section shows while it has nothing in it yet (ROADMAP Phase 3):
  // an icon, what the section is for, the one action that fills it, and
  // optionally a link to the related setup. `compact` for Today widgets.
  //   action / secondary: { label, onclick } or { label, href }
  import Icon from './Icon.svelte';

  let { icon = 'plus', title, text = '', action = null, secondary = null, compact = false } = $props();
</script>

<div class="flex flex-col items-center text-center {compact ? 'px-2 py-4' : 'px-4 py-10'}">
  <div class="grid place-items-center rounded-2xl bg-zinc-800/60 text-zinc-400 ring-1 ring-zinc-700/60 {compact ? 'h-9 w-9' : 'h-12 w-12'}">
    <Icon name={icon} cls={compact ? 'w-4 h-4' : 'w-5 h-5'} />
  </div>
  <p class="font-medium text-zinc-200 {compact ? 'mt-2 text-[13px]' : 'mt-3 text-sm'}">{title}</p>
  {#if text}
    <p class="mt-1 max-w-sm leading-5 text-zinc-500 {compact ? 'text-[11.5px]' : 'text-xs'}">{text}</p>
  {/if}
  {#if action || secondary}
    <div class="flex flex-wrap items-center justify-center gap-2 {compact ? 'mt-2.5' : 'mt-4'}">
      {#if action}
        {#if action.href}
          <a class="btn btn-primary {compact ? '!px-2.5 !py-1 text-[11.5px]' : 'text-xs'}" href={action.href}>{action.label}</a>
        {:else}
          <button type="button" class="btn btn-primary {compact ? '!px-2.5 !py-1 text-[11.5px]' : 'text-xs'}" onclick={action.onclick}>{action.label}</button>
        {/if}
      {/if}
      {#if secondary}
        {#if secondary.href}
          <a class="btn btn-ghost ring-1 ring-zinc-700 {compact ? '!px-2.5 !py-1 text-[11.5px]' : 'text-xs'}" href={secondary.href}>{secondary.label}</a>
        {:else}
          <button type="button" class="btn btn-ghost ring-1 ring-zinc-700 {compact ? '!px-2.5 !py-1 text-[11.5px]' : 'text-xs'}" onclick={secondary.onclick}>{secondary.label}</button>
        {/if}
      {/if}
    </div>
  {/if}
</div>
