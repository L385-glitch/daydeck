<script>
  // The running timer, shown above every Quests tab: what's being timed, for
  // how long, and Stop. Hidden while nothing runs.
  import Icon from '../Icon.svelte';
  import { timer, watchTimer, stopTimer, runningSeconds, fmtClock } from '../../lib/quests.svelte.js';

  let { onchange = () => {} } = $props();
  $effect(() => watchTimer());

  let busy = $state(false);
  async function stop() {
    busy = true;
    try {
      await stopTimer();
      onchange();
    } finally {
      busy = false;
    }
  }
</script>

{#if timer.running}
  {@const r = timer.running}
  <div class="card mb-4 flex items-center gap-3 px-4 py-2.5" role="status" aria-live="off">
    <span class="relative flex h-2.5 w-2.5 shrink-0">
      <span class="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none" style="background: {r.quest_color || '#6366f1'}"></span>
      <span class="relative inline-flex h-2.5 w-2.5 rounded-full" style="background: {r.quest_color || '#6366f1'}"></span>
    </span>
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm text-zinc-100">{r.title || 'Untitled'}</p>
      <p class="truncate text-[11px] text-zinc-500">{r.quest_title ? `${r.quest_icon ? `${r.quest_icon} ` : ''}${r.quest_title}` : 'No quest'}</p>
    </div>
    <span class="font-mono text-lg tabular-nums text-zinc-100">{fmtClock(runningSeconds())}</span>
    <a href="#/quests/focus" class="btn btn-ghost hidden !px-2 text-xs sm:inline-flex" title="Open Focus"><Icon name="target" cls="w-4 h-4" /> Focus</a>
    <button type="button" class="btn bg-rose-500/15 text-rose-200 ring-1 ring-rose-500/30 hover:bg-rose-500/25 !px-2.5 text-xs" onclick={stop} disabled={busy}>
      <Icon name="stop" cls="w-3.5 h-3.5" /> Stop
    </button>
  </div>
{/if}
