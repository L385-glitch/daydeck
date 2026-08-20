<script>
  import { fmtTime } from '../../lib/util.js';

  let { events } = $props();
</script>

<div class="space-y-1">
  {#if events.length === 0}
    <p class="text-sm text-zinc-600 py-4 text-center">Nothing scheduled today.</p>
  {/if}
  {#each events as ev (ev.uid + ev.start)}
    <div class="flex gap-3 rounded-lg px-2 py-2 hover:bg-zinc-800/40 -mx-2">
      <div class="w-12 shrink-0 text-right">
        {#if ev.all_day}
          <span class="chip ring-indigo-500/30 text-indigo-300 bg-indigo-500/10">all day</span>
        {:else}
          <span class="text-xs font-medium text-zinc-300">{fmtTime(ev.start)}</span>
        {/if}
      </div>
      <div class="min-w-0">
        <p class="text-sm text-zinc-200 truncate flex items-center gap-1.5">
          <span class="w-1.5 h-1.5 rounded-full shrink-0" style="background: {ev.calendar_color || '#818cf8'}"></span>
          {ev.title}
        </p>
        {#if ev.location}
          <p class="text-xs text-zinc-500 truncate">{ev.location}</p>
        {/if}
      </div>
    </div>
  {/each}
</div>
