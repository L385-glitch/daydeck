<script>
  // A task's "why" as a faint line: Thesis ← Finish the bachelor ← Study.
  // Shows the quest's goal and area (the quest itself is usually shown next
  // to it already, so `withQuest` is off by default). Nothing without a goal
  // or area.
  import { whyChain } from '../../lib/direction.svelte.js';

  let { questId = null, withQuest = false, cls = '' } = $props();
  const chain = $derived(whyChain(questId).filter((c) => withQuest || c.kind !== 'quest'));
</script>

{#if chain.length}
  <a href="#/quests/direction" class="inline-flex min-w-0 items-center gap-1 truncate text-[11px] text-zinc-500 hover:text-zinc-300 {cls}" title="Why: {whyChain(questId).map((c) => c.title).join(' ← ')}">
    {#each chain as c, i (c.kind)}
      {#if i}<span class="text-zinc-700" aria-hidden="true">←</span>{/if}
      {#if c.kind === 'area'}<span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {c.color}"></span>{/if}
      <span class="truncate">{c.title}</span>
    {/each}
  </a>
{/if}
