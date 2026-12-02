<script>
  // Today, while a task is being timed: the main tile. The task, why it
  // matters (quest › goal › area), the running clock, Stop and Focus. "Dim the
  // rest" (on by default, remembered on this device) fades the other widgets
  // until you point at one; the widget with the running task stays bright.
  // Replaces the floating timer pill on Today.
  import Icon from './Icon.svelte';
  import { timer, stopTimer, runningSeconds, fmtClock, questById, loadQuests } from '../lib/quests.svelte.js';
  import { loadDirection, whyChain } from '../lib/direction.svelte.js';

  let { calm = $bindable(true) } = $props();

  loadQuests();
  loadDirection();

  let busy = $state(false);
  async function stop() {
    busy = true;
    try {
      await stopTimer();
    } finally {
      busy = false;
    }
  }

  const r = $derived(timer.running);
  const quest = $derived(r ? questById(r.quest_id) : null);
  const chain = $derived(r?.quest_id ? whyChain(r.quest_id) : []);
  const color = $derived(quest?.color || r?.quest_color || '#6366f1');
</script>

{#if r}
  <section class="card dd-running-ring mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 p-4 sm:p-5" style="--dd-ring: {color}" aria-label="Now: focusing" role="status" aria-live="off">
    <div class="min-w-0 flex-1">
      <p class="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Now</p>
      <p class="mt-0.5 truncate text-lg font-semibold text-zinc-100" title={r.title}>{r.title || 'Untitled'}</p>
      {#if chain.length}
        <p class="mt-0.5 flex min-w-0 flex-wrap items-center gap-1 text-[12px] text-zinc-500">
          {#each chain as c, i (c.kind)}
            {#if i}<span class="text-zinc-700">›</span>{/if}
            {#if c.color}<span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {c.color}"></span>{/if}
            <span class="truncate {c.kind === 'quest' ? 'text-zinc-300' : ''}">{c.title}</span>
          {/each}
        </p>
      {/if}
    </div>
    <p class="font-mono text-4xl font-light tabular-nums text-zinc-100 sm:text-5xl">{fmtClock(runningSeconds())}</p>
    <div class="flex items-center gap-2">
      <button type="button" class="btn bg-rose-500 px-4 text-white hover:bg-rose-400" onclick={stop} disabled={busy}><Icon name="stop" cls="w-4 h-4" /> Stop</button>
      <a href="#/quests/focus" class="btn btn-ghost ring-1 ring-zinc-700" title="Open Focus (Pomodoro, task done)"><Icon name="target" cls="w-4 h-4" /> Focus</a>
      <button
        type="button"
        class="btn btn-ghost !px-2.5 text-xs text-zinc-400"
        aria-pressed={calm}
        title={calm ? 'Show the other widgets at full strength' : 'Fade the other widgets while you work'}
        onclick={() => (calm = !calm)}
      ><Icon name={calm ? 'eye' : 'eyeOff'} cls="w-4 h-4" /><span class="hidden sm:inline">{calm ? 'Show everything' : 'Dim the rest'}</span></button>
    </div>
  </section>
{/if}
