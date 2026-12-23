<script>
  // "How Quests works". Opens by itself once, before the first area, goal or
  // quest exists, and from the button next to the Quests tabs. It starts with
  // the part you use every day (a quest, its tasks, the timer); areas and goals
  // come last, because they're optional.
  import Icon from '../Icon.svelte';
  import Slides from '../guide/Slides.svelte';

  let { onDone = null, doneLabel = 'Got it' } = $props();

  const SLIDES = [
    {
      id: 'quest',
      title: 'A quest is a goal for the next few weeks',
      text: 'For example, passing an exam or finishing your thesis draft. Put the tasks for it inside.',
    },
    {
      id: 'timer',
      title: 'Press ▶ to work on a task',
      text: 'A timer runs while you work, and the time counts toward the quest.',
    },
    {
      id: 'review',
      title: 'See where your time went',
      text: 'Calendar shows what you worked on, Review sums up your week. Forgot the timer? Add the time in Calendar.',
    },
    {
      id: 'layers',
      title: 'Connect it to something bigger',
      text: 'In Direction, a quest can belong to a goal for this year, and a goal to an area of your life. This is optional.',
    },
  ];

  const TASKS = ['Exercise sheet 7', 'Summarise chapter 4', 'Old exam 2024'];
  // Hours per day of the example week, in % of the tallest.
  const WEEK = [55, 80, 35, 100, 60, 25, 10];
  const LAYERS = [
    ['Area', 'Study', 'years'],
    ['Goal', 'Pass the first year', 'this year'],
    ['Quest', 'Linear Algebra exam', 'weeks'],
    ['Task', 'Exercise sheet 7', 'today'],
  ];
</script>

<Slides slides={SLIDES} label="How Quests works" {onDone} {doneLabel}>
  {#snippet stage(s)}
    {#if s.id === 'quest' || s.id === 'timer'}
      {@const timing = s.id === 'timer'}
      <div class="rounded-xl border-l-[3px] border-indigo-500 bg-zinc-900 p-3.5 ring-1 ring-zinc-700">
        <div class="flex items-baseline justify-between gap-2 text-sm font-semibold text-zinc-100">Linear Algebra exam <span class="text-xs font-normal text-zinc-400">ends 14 Jan</span></div>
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
          <div class="mt-3 flex justify-between text-xs text-zinc-400"><span>This week</span><span>4 h of 6 h</span></div>
          <div class="mt-1 h-2 overflow-hidden rounded-full bg-zinc-800"><div class="g-fill h-full w-2/3 rounded-full bg-indigo-500" style="--d: 1500ms"></div></div>
        {/if}
      </div>
    {:else if s.id === 'review'}
      <div class="rounded-xl bg-zinc-900 p-3.5 ring-1 ring-zinc-700">
        <div class="flex items-baseline justify-between text-sm font-semibold text-zinc-100">This week <span class="text-indigo-300">13 h</span></div>
        <div class="mt-3 flex h-24 items-end gap-2.5">
          {#each WEEK as h, i (i)}
            <div class="g-rise flex-1 rounded-t bg-indigo-500" style="height: {h}%; --d: {200 + i * 110}ms"></div>
          {/each}
        </div>
        <div class="mt-1.5 flex gap-2.5 text-center text-xs text-zinc-400">{#each 'MTWTFSS' as d, i (i)}<span class="flex-1">{d}</span>{/each}</div>
      </div>
    {:else}
      <div class="space-y-1.5">
        {#each LAYERS as [layer, example, span], i (layer)}
          <div
            class="g-in flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] ring-1 {i >= 2 ? 'bg-indigo-500/15 ring-indigo-500/50' : 'bg-zinc-900 ring-zinc-700'}"
            style="margin-left: {i * 12}px; --d: {300 + (3 - i) * 400}ms"
          >
            <span class="w-10 shrink-0 text-xs font-medium text-indigo-300">{layer}</span>
            <span class="flex-1 whitespace-nowrap text-zinc-100">{example}</span>
            <span class="whitespace-nowrap text-xs text-zinc-400">{span}</span>
          </div>
        {/each}
      </div>
    {/if}
  {/snippet}
</Slides>
