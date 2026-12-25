<script>
  // "?" overview of the keyboard shortcuts: global ones + the current page's.
  import { tr } from '../i18n/index.js';
  import Modal from './Modal.svelte';
  import { GLOBAL_SHORTCUTS, PAGE_SHORTCUTS } from '../lib/shortcuts.js';

  let { open = $bindable(false), page = '', pageLabel = '' } = $props();
  const pageKeys = $derived(PAGE_SHORTCUTS[page] || []);
</script>

{#snippet rows(list)}
  <dl class="space-y-1.5">
    {#each list as s (s.text)}
      <div class="flex items-center gap-3 text-[13px]">
        <dt class="flex w-28 shrink-0 flex-wrap gap-1">
          {#each s.keys as k (k)}
            {#if k === '…'}<span class="text-zinc-600">…</span>{:else}<kbd class="min-w-[1.5rem] rounded-md bg-zinc-800 px-1.5 py-0.5 text-center font-mono text-[11.5px] text-zinc-200 ring-1 ring-zinc-700">{k}</kbd>{/if}
          {/each}
        </dt>
        <dd class="text-zinc-400">{s.text}</dd>
      </div>
    {/each}
  </dl>
{/snippet}

<Modal bind:open title={tr('Keyboard shortcuts')}>
  <h3 class="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{tr('Everywhere')}</h3>
  {@render rows(GLOBAL_SHORTCUTS)}
  {#if pageKeys.length}
    <h3 class="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{pageLabel || tr('This page')}</h3>
    {@render rows(pageKeys)}
  {/if}
  <p class="mt-5 text-[11px] text-zinc-600">{tr('Shortcuts pause while you type in a field or a dialog is open.')}</p>
</Modal>
