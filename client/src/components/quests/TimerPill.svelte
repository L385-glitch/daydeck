<script>
  // The running Quests timer, outside the Quests section: a small pill so a
  // timer started on Today, in Quests or on another device isn't forgotten while
  // you're on another page. Tap → the timer card in Quests; ■ stops it.
  // Phones: top center (the bottom belongs to the tab bar and notices);
  // larger screens: bottom right.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import { pomodoro, pomodoroLeft } from '../../lib/pomodoro.svelte.js';
  import { timer, watchTimer, stopTimer, runningSeconds, fmtClock } from '../../lib/quests.svelte.js';

  $effect(() => watchTimer());

  let busy = $state(false);
  async function stop() {
    busy = true;
    try {
      await stopTimer();
    } finally {
      busy = false;
    }
  }
</script>

{#if timer.running}
  {@const r = timer.running}
  <div
    class="fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)_+_0.35rem)] z-40 flex max-w-[calc(100vw-5rem)] -translate-x-1/2 items-center gap-1 rounded-full bg-zinc-900/95 py-1 pl-3 pr-1 shadow-xl ring-1 ring-zinc-700/80 backdrop-blur md:left-auto md:right-5 md:top-auto md:bottom-5 md:translate-x-0"
    role="status"
    aria-live="off"
  >
    <a href="#/quests/home" class="flex min-w-0 items-center gap-2" title={tr('Open the timer')}>
      <span class="relative flex h-2 w-2 shrink-0">
        <span class="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none" style="background: {r.quest_color || '#6366f1'}"></span>
        <span class="relative inline-flex h-2 w-2 rounded-full" style="background: {r.quest_color || '#6366f1'}"></span>
      </span>
      <span class="max-w-[10rem] truncate text-[12.5px] text-zinc-200 sm:max-w-[14rem]">{r.title || tr('Untitled')}</span>
      <span class="font-mono text-[12.5px] tabular-nums text-zinc-100">{fmtClock(pomodoro.current?.phase === 'focus' ? pomodoroLeft() : runningSeconds())}</span>
    </a>
    <button
      type="button"
      class="tap ml-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-rose-300 hover:bg-rose-500/20"
      aria-label={tr('Stop the timer')}
      title={tr('Stop')}
      onclick={stop}
      disabled={busy}
    >
      <Icon name="stop" cls="w-3.5 h-3.5" />
    </button>
  </div>
{/if}
