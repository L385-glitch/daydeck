<script>
  let { data } = $props();

  const pct = (v, t) => (t ? Math.min(100, Math.round((v / t) * 100)) : 0);
</script>

<div>
  {#if data?.error}
    <div class="py-4 text-center">
      <p class="text-sm text-zinc-600">KalTrack offline</p>
      <p class="text-[11px] text-zinc-700 mt-1">{data.error}</p>
    </div>
  {:else if data}
    <div class="space-y-3">
      <div>
        <div class="flex items-baseline justify-between gap-2">
          <span class="text-sm font-medium text-zinc-300">Protein</span>
          <span class="text-sm text-zinc-500">
            <span class="text-lg font-semibold text-zinc-100">{data.protein}</span>
            {#if data.proteinTarget} / {data.proteinTarget} g{/if}
          </span>
        </div>
        <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          <div class="h-full rounded-full bg-rose-400 transition-all" style="width: {pct(data.protein, data.proteinTarget)}%"></div>
        </div>
      </div>
      <div>
        <div class="flex items-baseline justify-between gap-2">
          <span class="text-sm font-medium text-zinc-300">Energy</span>
          <span class="text-sm text-zinc-500">
            <span class="font-semibold text-zinc-200">{data.kcal}</span>
            {#if data.kcalTarget} / {data.kcalTarget} kcal{/if}
          </span>
        </div>
        <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          <div class="h-full rounded-full bg-sky-400 transition-all" style="width: {pct(data.kcal, data.kcalTarget)}%"></div>
        </div>
      </div>
      <p class="text-[11px] text-zinc-600">KalTrack · {data.user}</p>
    </div>
  {:else}
    <p class="text-sm text-zinc-600 py-4 text-center">Loading…</p>
  {/if}
</div>
