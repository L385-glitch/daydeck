<script>
  import { fmtNum } from '../../lib/util.js';

  let { data } = $props();

  const pct = (v, t) => (t ? Math.min(100, Math.round((v / t) * 100)) : 0);
</script>

<div>
  {#if data?.error?.includes('not configured')}
    <div class="py-4 text-center">
      <p class="text-sm text-zinc-400">KalTrack isn't set up yet</p>
      <a href="#/settings" class="mt-1 inline-block text-[11px] text-indigo-300 hover:text-indigo-200">Set it up in Settings →</a>
    </div>
  {:else if data?.error}
    <div class="py-4 text-center">
      <p class="text-sm text-zinc-400">{data.error.includes('PIN') ? 'KalTrack login needed' : 'KalTrack offline'}</p>
      <p class="mt-1 text-[11px] text-zinc-400">{data.error}</p>
    </div>
  {:else if data}
    <div class="space-y-3">
      <div>
        <div class="flex items-baseline justify-between gap-2">
          <span class="text-sm font-medium text-zinc-300">Protein</span>
          <span class="text-sm text-zinc-400">
            <span class="text-lg font-semibold tabular-nums text-zinc-100">{fmtNum(data.protein)}</span>
            {#if data.proteinTarget} / {fmtNum(data.proteinTarget)} g{/if}
            {#if !data.protein}<span class="text-[11px]"> · not logged</span>{/if}
          </span>
        </div>
        <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          <div class="h-full rounded-full bg-rose-400 transition-all" style="width: {pct(data.protein, data.proteinTarget)}%"></div>
        </div>
      </div>
      <div>
        <div class="flex items-baseline justify-between gap-2">
          <span class="text-sm font-medium text-zinc-300">Energy</span>
          <span class="text-sm text-zinc-400">
            <span class="text-lg font-semibold tabular-nums text-zinc-100">{fmtNum(data.kcal)}</span>
            {#if data.kcalTarget} / {fmtNum(data.kcalTarget)} kcal{/if}
            {#if !data.kcal}<span class="text-[11px]"> · not logged</span>{/if}
          </span>
        </div>
        <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          <div class="h-full rounded-full bg-sky-400 transition-all" style="width: {pct(data.kcal, data.kcalTarget)}%"></div>
        </div>
      </div>
      <p class="text-[11px] text-zinc-400" title="Daily totals synced from your KalTrack account">KalTrack · {data.user}</p>
    </div>
  {:else}
    <p class="py-4 text-center text-sm text-zinc-400">Loading…</p>
  {/if}
</div>
