<script>
  // Focusing on a quest, on every page but the focus view itself: a small bar
  // with the quest and the clock, so it isn't forgotten while you're elsewhere.
  // Tap → the focus view; ■ stops it. In a Pomodoro break it shows the break.
  // Phones: top center (the bottom belongs to the tab bar and notices);
  // larger screens: bottom right.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import { pomodoro, pomodoroLeft, onBreak, setPomodoro } from '../../lib/pomodoro.svelte.js';
  import { timer, watchTimer, stopTimer, runningSeconds, fmtClock } from '../../lib/quests.svelte.js';

  $effect(() => watchTimer());

  const isFocusView = () => /^#\/quests(\/home)?(\?|$)/.test(window.location.hash || '');
  let hidden = $state(isFocusView());
  $effect(() => {
    const onHash = () => (hidden = isFocusView());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });
  const r = $derived(timer.running);
  const resting = $derived(!r && onBreak());
  const color = $derived(resting ? '#10b981' : r?.quest_color || '#6366f1');
  const title = $derived(resting ? (pomodoro.current.phase === 'ready' ? tr('Break over') : tr('Break')) : r?.quest_title || r?.title || tr('Untitled'));
  const clock = $derived(r?.source === 'quiet' ? '' : fmtClock(resting || pomodoro.current?.phase === 'focus' ? pomodoroLeft() : runningSeconds()));

  let busy = $state(false);
  async function stop() {
    busy = true;
    try {
      if (r) await stopTimer();
      setPomodoro(null);
    } finally {
      busy = false;
    }
  }
</script>

{#if (r || resting) && !hidden}
  <div
    class="fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)_+_0.35rem)] z-40 flex max-w-[calc(100vw-5rem)] -translate-x-1/2 items-center gap-1 rounded-full bg-zinc-900/95 py-1 pl-3 pr-1 shadow-xl ring-1 ring-zinc-700/80 backdrop-blur md:left-auto md:right-5 md:top-auto md:bottom-5 md:translate-x-0"
    role="status"
    aria-live="off"
  >
    <a href="#/quests/home" class="flex min-w-0 items-center gap-2" title={tr('Open the focus view')}>
      <span class="relative flex h-2 w-2 shrink-0">
        <span class="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none" style="background: {color}"></span>
        <span class="relative inline-flex h-2 w-2 rounded-full" style="background: {color}"></span>
      </span>
      <span class="max-w-[10rem] truncate text-[12.5px] text-zinc-200 sm:max-w-[14rem]">{title}</span>
      <span class="font-mono text-[12.5px] tabular-nums text-zinc-100">{clock}</span>
    </a>
    <button
      type="button"
      class="tap ml-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-rose-300 hover:bg-rose-500/20"
      aria-label={tr('Stop focusing')}
      title={tr('Stop')}
      onclick={stop}
      disabled={busy}
    >
      <Icon name="stop" cls="w-3.5 h-3.5" />
    </button>
  </div>
{/if}
