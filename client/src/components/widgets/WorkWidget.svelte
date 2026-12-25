<script>
  // Work on Today: start/stop work without opening the Work page, with
  // today's time and this week against the target. Same words and colours as
  // the Work page ("Start work" green, "Stop work" red), so it doesn't look
  // like the Quests timer. Loads /api/work itself; a block that was never
  // stopped (16 h+) is fixed on the Work page.
  import { loc, tr } from '../../i18n/index.js';
  import { onRefresh } from '../../lib/refresh.js';
  import { api } from '../../lib/api.js';
  import { fmtDuration } from '../../lib/util.js';

  const H = 3600000;
  const STALE_HOURS = 16; // same rule as the Work page

  let data = $state(null);
  let error = $state('');
  let busy = $state(false);
  let nowMs = $state(Date.now());

  $effect(() => {
    const t = setInterval(() => (nowMs = Date.now()), 15_000);
    // Started or stopped on another device: pick it up when the tab comes back.
    const onVis = () => !document.hidden && load();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  });

  async function load() {
    try {
      data = await api.get('/api/work');
      error = '';
    } catch (e) {
      if (!data) error = e.message;
    }
  }
  load();
  $effect(() => onRefresh(load));

  const finishedMs = (blocks) => blocks.reduce((s, b) => (b.stop ? s + (new Date(b.stop) - new Date(b.start)) : s), 0);
  const open = $derived(data?.open_block || null);
  const runningMs = $derived(open ? Math.max(0, nowMs - new Date(open.start).getTime()) : 0);
  const stale = $derived(!!open && runningMs > STALE_HOURS * H);
  const todayDay = $derived(data?.days.find((d) => d.is_today) || null);
  const todayMs = $derived((todayDay ? finishedMs(todayDay.blocks) : 0) + (open && !stale && open.day === data?.today ? runningMs : 0));
  const thisWeek = $derived(data?.weekly?.weeks.find((w) => w.current) || null);
  const weekH = $derived(thisWeek ? thisWeek.logged_hours + (open && !stale && open.day >= thisWeek.monday ? runningMs / H : 0) : 0);
  const targetH = $derived(thisWeek?.target_hours || 0);
  const pct = $derived(targetH > 0 ? Math.min(100, (weekH / targetH) * 100) : 0);
  const since = (iso) => new Date(iso).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });

  async function toggle() {
    if (busy || !data) return;
    if (stale) {
      window.location.hash = '#/work';
      return;
    }
    busy = true;
    try {
      const r = await api.post(open ? '/api/work/stop' : '/api/work/start');
      await load();
      if (r?.queued) error = tr('Offline — it will be saved when the connection is back.');
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }
</script>

{#if !data}
  <p class="py-4 text-center text-xs {error ? 'text-rose-400' : 'text-zinc-600'}">{error || tr('Loading…')}</p>
{:else}
  <div class="flex h-full flex-col gap-3">
    <div class="flex items-end justify-between gap-3">
      <div class="min-w-0">
        <p class="flex items-center gap-1.5 text-[12px] {stale ? 'text-amber-300' : open ? 'text-emerald-300' : 'text-zinc-500'}">
          <span class="relative flex h-2 w-2 shrink-0">
            {#if open && !stale}<span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:animate-none"></span>{/if}
            <span class="relative inline-flex h-2 w-2 rounded-full {stale ? 'bg-amber-400' : open ? 'bg-emerald-400' : 'bg-zinc-600'}"></span>
          </span>
          <span class="truncate">{stale ? tr('Never stopped?') : open ? tr('Working since {since}', { since: since(open.start) }) : tr('Not working')}</span>
        </p>
        <p class="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-zinc-50">
          {fmtDuration(todayMs)} <span class="text-[12px] font-normal text-zinc-500">{tr('today')}</span>
        </p>
      </div>
      <button
        type="button"
        disabled={busy}
        onclick={toggle}
        class="tap shrink-0 rounded-xl px-4 py-2.5 text-[14px] font-semibold text-white transition-colors disabled:opacity-40 {stale
          ? 'bg-amber-500 hover:bg-amber-400'
          : open
            ? 'bg-rose-500 hover:bg-rose-400'
            : 'bg-emerald-500 hover:bg-emerald-400'}"
      >
        {stale ? tr('Set end time') : open ? tr('Stop work') : tr('Start work')}
      </button>
    </div>

    {#if thisWeek && targetH > 0}
      <div class="mt-auto">
        <div class="flex items-baseline justify-between text-[12px]">
          <span class="text-zinc-400">{tr('This week')}</span>
          <span class="tabular-nums text-zinc-300">
            {fmtDuration(weekH * H)} <span class="text-zinc-500">{tr('of {time}', { time: fmtDuration(targetH * H) })}</span>
          </span>
        </div>
        <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(pct)} aria-label={tr('This week\'s hours')}>
          <div class="h-full rounded-full {pct >= 100 ? 'bg-emerald-400' : 'bg-emerald-500/70'}" style="width: {pct}%"></div>
        </div>
        <p class="mt-1 text-[11px] text-zinc-500">
          {weekH >= targetH ? (weekH - targetH >= 1 / 60 ? tr('Target reached · +{time}', { time: fmtDuration((weekH - targetH) * H) }) : tr('Target reached')) : tr('{time} left', { time: fmtDuration((targetH - weekH) * H) })}
        </p>
      </div>
    {:else if thisWeek}
      <p class="mt-auto text-[11px] text-zinc-500">
        {tr('{time} this week ·', { time: fmtDuration(weekH * H) })} <a href="#/work" class="text-zinc-400 underline decoration-zinc-700 hover:text-zinc-200">{tr('set a weekly target')}</a>
      </p>
    {/if}
    {#if error}<p class="text-[11px] text-amber-300/90" role="status">{error}</p>{/if}
  </div>
{/if}
