<script>
  import { api } from '../lib/api.js';
  import { fmtTime, fmtDuration } from '../lib/util.js';

  let days = $state([]);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state(null);

  async function load() {
    try {
      days = (await api.get('/api/work')).days;
      error = null;
    } catch (e) {
      error = e.message;
    } finally {
      loading = false;
    }
  }
  load();

  const today = $derived(days.find((d) => d.is_today) || { day: '', is_today: true, blocks: [], working: false });
  const working = $derived(!!today.working);
  const activeStart = $derived(working ? today.blocks[today.blocks.length - 1].start : null);

  /** Sum of the finished blocks of a day (an open block has no known end, so it is not counted). */
  function dayTotal(day) {
    return day.blocks.reduce((sum, b) => (b.stop ? sum + (new Date(b.stop) - new Date(b.start)) : sum), 0);
  }

  function dayLabel(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }

  async function toggle() {
    if (busy) return;
    busy = true;
    try {
      if (working) await api.post('/api/work/stop');
      else await api.post('/api/work/start');
      await load();
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="max-w-2xl">
  <header class="mb-6">
    <h1 class="text-xl font-semibold text-zinc-100">Work</h1>
    <p class="mt-1 text-sm text-zinc-500">Tap when you start and stop — the timestamps are kept for a week.</p>
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
    <div class="space-y-5">
      {#if error}
        <div class="card p-4 text-sm text-rose-300">{error}</div>
      {/if}

      <div class="card p-5">
        <div class="flex items-center justify-between gap-4">
          <div class="min-w-0">
            <p class="text-sm text-zinc-400">
              {#if activeStart}
                Working since {fmtTime(activeStart)}
              {:else}
                Not working
              {/if}
            </p>
            <p class="text-2xl font-semibold text-zinc-100 mt-1 tabular-nums">{fmtDuration(dayTotal(today))} today</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onclick={toggle}
            class="inline-flex items-center justify-center rounded-xl px-5 py-3 text-base font-semibold text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed {working
              ? 'bg-rose-500 hover:bg-rose-400'
              : 'bg-emerald-500 hover:bg-emerald-400'}"
          >
            {working ? 'Stop work' : 'Start work'}
          </button>
        </div>
      </div>

      <section class="card p-4">
        <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Today</h2>
        {#if today.blocks.length}
          <div class="space-y-0.5">
            {#each today.blocks as b, i (i)}
              <div class="flex items-center gap-3 px-2 py-1.5 -mx-2">
                <span class="text-sm tabular-nums text-zinc-200 flex-1">
                  {fmtTime(b.start)} – {b.stop ? fmtTime(b.stop) : '…'}
                </span>
                {#if b.stop}
                  <span class="text-xs text-zinc-500 tabular-nums">{fmtDuration(new Date(b.stop) - new Date(b.start))}</span>
                {:else}
                  <span class="chip ring-emerald-500/30 text-emerald-300 bg-emerald-500/10">in progress</span>
                {/if}
              </div>
            {/each}
          </div>
        {:else}
          <p class="text-sm text-zinc-600 py-2">No work logged yet today.</p>
        {/if}
      </section>

      <section class="card p-4">
        <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Previous days</h2>
        <div class="space-y-0.5">
          {#each days.filter((d) => !d.is_today) as d (d.day)}
            <div class="flex items-center gap-3 px-2 py-1.5 -mx-2">
              <span class="text-sm text-zinc-400 w-24 shrink-0">{dayLabel(d.day)}</span>
              <span class="text-sm tabular-nums text-zinc-300 flex-1 min-w-0 truncate">
                {#if d.blocks.length}
                  {d.blocks.map((b) => `${fmtTime(b.start)}–${b.stop ? fmtTime(b.stop) : '…'}`).join('   ')}
                {:else}
                  <span class="text-zinc-600">—</span>
                {/if}
              </span>
              <span class="text-xs text-zinc-500 tabular-nums w-16 shrink-0 text-right">
                {dayTotal(d) ? fmtDuration(dayTotal(d)) : ''}
              </span>
            </div>
          {/each}
        </div>
      </section>
    </div>
  {/if}
</div>
