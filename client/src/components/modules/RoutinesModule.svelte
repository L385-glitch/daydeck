<script>
  import Icon from '../../components/Icon.svelte';

  let { routines, onToggle } = $props();
</script>

<div class="space-y-1">
  {#if routines.length === 0}
    <p class="text-sm text-zinc-600 py-4 text-center">No routines set for today.</p>
  {/if}
  {#each routines as r (r.id)}
    <button
      type="button"
      class="w-full flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-zinc-800/40 -mx-2 cursor-pointer text-left"
      onclick={() => onToggle(r)}
    >
      <span
        class="w-5 h-5 shrink-0 rounded-full grid place-items-center ring-1 transition-colors {r.done
          ? 'bg-emerald-500/20 ring-emerald-500/60 text-emerald-400'
          : 'ring-zinc-700 text-transparent'}"
      >
        <Icon name="check" cls="w-3 h-3" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="text-sm {r.done ? 'text-zinc-500 line-through' : 'text-zinc-200'} block truncate">{r.name}</span>
      </span>
      {#if r.streak > 0}
        <span class="chip ring-orange-500/30 text-orange-300 bg-orange-500/10">{r.streak}d</span>
      {/if}
    </button>
  {/each}
</div>
