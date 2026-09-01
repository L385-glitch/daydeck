<script>
  let { items, onToggle } = $props();
</script>

<div class="space-y-1">
  {#if items.length === 0}
    <p class="py-2 text-center text-sm text-zinc-400">List is empty.</p>
  {/if}
  {#each items as s (s.id)}
    <div class="-mx-2 flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40">
      <button
        type="button"
        class="mt-0.5 h-[18px] w-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-emerald-400 cursor-pointer"
        aria-label="Bought"
        onclick={() => onToggle(s)}
      ></button>
      <div class="min-w-0 flex-1">
        <span class="line-clamp-2 block text-sm leading-snug text-zinc-100" title={s.title}>{s.title}</span>
        {#if s.note}
          <p class="mt-0.5 line-clamp-1 text-[11px] text-zinc-400" title={s.note}>· {s.note}</p>
        {/if}
      </div>
    </div>
  {/each}
</div>
