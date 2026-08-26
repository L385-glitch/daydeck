<script>
  let { items, onToggle } = $props();
</script>

<div class="space-y-1">
  {#if items.length === 0}
    <p class="text-sm text-zinc-600 py-2 text-center">List is empty.</p>
  {/if}
  {#each items as s (s.id)}
    <div class="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 -mx-2">
      <button
        type="button"
        class="w-[18px] h-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-emerald-400 cursor-pointer"
        aria-label="Bought"
        onclick={() => onToggle(s)}
      ></button>
      <span class="text-sm text-zinc-300 truncate">{s.title}</span>
      {#if s.note}
        <span class="text-xs text-zinc-500 truncate">· {s.note}</span>
      {/if}
    </div>
  {/each}
</div>
