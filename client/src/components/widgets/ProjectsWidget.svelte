<script>
  import { relDay, todayIso } from '../../lib/util.js';

  let { projects } = $props();
  const today = todayIso();
</script>

<div class="space-y-2.5">
  {#if projects.length === 0}
    <p class="text-sm text-zinc-600 py-4 text-center">No active projects.</p>
  {/if}
  {#each projects as p (p.id)}
    <div class="rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 -mx-2">
      <div class="flex items-center gap-2">
        <span class="text-sm text-zinc-200 truncate flex-1">{p.name}</span>
        {#if p.status === 'paused'}
          <span class="chip shrink-0 ring-zinc-700 text-zinc-400 bg-zinc-800/50">paused</span>
        {/if}
        {#if p.due}
          <span class="chip shrink-0 {p.due < today ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">
            {relDay(p.due)}
          </span>
        {/if}
      </div>
      <div class="mt-1.5 flex items-center gap-2">
        <div class="h-1.5 flex-1 rounded-full overflow-hidden bg-zinc-800/60">
          <div class="h-full rounded-full bg-indigo-500" style="width: {p.progress}%"></div>
        </div>
        <span class="text-[11px] text-zinc-400 tabular-nums w-8 text-right shrink-0">{p.progress}%</span>
      </div>
    </div>
  {/each}
</div>
