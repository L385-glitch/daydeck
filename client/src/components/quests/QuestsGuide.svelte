<script>
  // "How Quests works": a quest and its tasks, the timer, the weekly review.
  // Opens from the "?" next to the Quests tabs.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import Slides from '../guide/Slides.svelte';

  let { onDone = null, doneLabel = tr('Got it') } = $props();

  const SLIDES = [
    {
      id: 'quest',
      title: tr('A quest is something you work towards'),
      text: tr('For a few weeks, like passing an exam or finishing your thesis draft. Its tasks go inside.'),
    },
    {
      id: 'timer',
      title: tr('Press ▶ to work on a task'),
      text: tr('A timer runs while you work, and the time counts toward the quest. Not worth timing? Switch “Track time” off for that quest.'),
    },
    {
      id: 'review',
      title: tr('See where your time went'),
      text: tr('Review sums up your week. Forgot the timer? “Log time” adds it afterwards.'),
    },
  ];

  const TASKS = [tr('Exercise sheet 7'), tr('Summarise chapter 4'), tr('Old exam 2024')];
  // Hours per day of the example week, in % of the tallest.
  const WEEK = [55, 80, 35, 100, 60, 25, 10];
</script>

<Slides slides={SLIDES} label={tr('How Quests works')} {onDone} {doneLabel}>
  {#snippet stage(s)}
    {#if s.id === 'quest' || s.id === 'timer'}
      {@const timing = s.id === 'timer'}
      <div class="rounded-xl border-l-[3px] border-indigo-500 bg-zinc-900 p-3.5 ring-1 ring-zinc-700">
        <div class="flex items-baseline justify-between gap-2 text-sm font-semibold text-zinc-100">{tr('Linear Algebra exam')} <span class="text-xs font-normal text-zinc-400">{tr('ends 14 Jan')}</span></div>
        <div class="mt-3 space-y-1.5">
          {#each timing ? TASKS.slice(0, 2) : TASKS as t, i (t)}
            {@const running = timing && i === 0}
            <div class="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-zinc-100 {timing ? '' : 'g-fly'} {running ? 'bg-indigo-500/20 ring-1 ring-indigo-400' : 'bg-zinc-800/80'}" style="--d: {400 + i * 350}ms">
              <span class="h-3.5 w-3.5 shrink-0 rounded ring-1 ring-zinc-500"></span>
              <span class="flex-1">{t}</span>
              {#if running}<span class="g-in font-mono tabular-nums text-indigo-200" style="--d: 1200ms">25:00</span>{/if}
              {#if timing}
                <span class="grid h-6 w-6 place-items-center rounded-full {running ? 'g-press bg-indigo-500 text-white' : 'text-zinc-400'}" style="--d: 700ms"><Icon name="play" cls="w-3 h-3" /></span>
              {/if}
            </div>
          {/each}
        </div>
        {#if timing}
          <div class="mt-3 flex justify-between text-xs text-zinc-400"><span>{tr('This week')}</span><span class="g-in font-semibold text-zinc-100" style="--d: 1500ms">4 h</span></div>
        {/if}
      </div>
    {:else if s.id === 'review'}
      <div class="rounded-xl bg-zinc-900 p-3.5 ring-1 ring-zinc-700">
        <div class="flex items-baseline justify-between text-sm font-semibold text-zinc-100">{tr('This week')} <span class="text-indigo-300">13 h</span></div>
        <div class="mt-3 flex h-24 items-end gap-2.5">
          {#each WEEK as h, i (i)}
            <div class="g-rise flex-1 rounded-t bg-indigo-500" style="height: {h}%; --d: {200 + i * 110}ms"></div>
          {/each}
        </div>
        <div class="mt-1.5 flex gap-2.5 text-center text-xs text-zinc-400">{#each tr('MTWTFSS') as d, i (i)}<span class="flex-1">{d}</span>{/each}</div>
      </div>
    {/if}
  {/snippet}
</Slides>
