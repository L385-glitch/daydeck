<script>
  // "How Quests works": a quest and its tasks, focusing on it, the weekly review.
  // Opens from the "?" next to the Quests tabs.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import Slides from '../guide/Slides.svelte';

  let { onDone = null, doneLabel = tr('Got it') } = $props();

  const SLIDES = [
    {
      id: 'quest',
      title: tr('A quest is something you work towards'),
      text: tr('For a few weeks, like passing an exam or finishing your thesis draft. Its tasks and routines go inside.'),
    },
    {
      id: 'focus',
      title: tr('Press ▶ to focus on it'),
      text: tr('Then only this quest is left, with what there is to tick off. The time counts toward it. Only want to tick things off? Switch “Track time” off for that quest.'),
    },
    {
      id: 'review',
      title: tr('See how your week went'),
      text: tr('Review shows your time and your routines. Forgot to press ▶? “Log time” adds it afterwards.'),
    },
  ];

  const TASKS = [tr('Exercise sheet 7'), tr('Summarise chapter 4'), tr('Flash cards')];
  // Hours per day of the example week, in % of the tallest.
  const WEEK = [55, 80, 35, 100, 60, 25, 10];
  const DONE = [1, 1, 0, 1, 1, 1, 0]; // its routine
</script>

<Slides slides={SLIDES} label={tr('How Quests works')} {onDone} {doneLabel}>
  {#snippet stage(s)}
    {#if s.id === 'quest' || s.id === 'focus'}
      {@const focusing = s.id === 'focus'}
      <div class="rounded-xl border-l-[3px] border-indigo-500 bg-zinc-900 p-3.5 ring-1 ring-zinc-700">
        <div class="flex items-center justify-between gap-2 text-sm font-semibold text-zinc-100">
          {tr('Linear Algebra exam')}
          {#if focusing}
            <span class="flex items-center gap-2.5"><span class="g-in font-mono font-normal tabular-nums text-indigo-200" style="--d: 1200ms">25:00</span><span class="g-press grid h-7 w-7 place-items-center rounded-full bg-indigo-500 text-white" style="--d: 500ms"><Icon name="play" cls="w-3 h-3" /></span></span>
          {:else}<span class="text-xs font-normal text-zinc-400">{tr('ends 14 Jan')}</span>{/if}
        </div>
        <div class="mt-3 space-y-1.5">
          {#each TASKS as t, i (t)}
            {@const done = focusing && i === 0}
            <div class="g-fly flex items-center gap-2.5 rounded-lg bg-zinc-800/80 px-3 py-2 text-[13px] text-zinc-100" style="--d: {(focusing ? 1300 : 400) + i * 350}ms">
              <span class="grid h-4 w-4 shrink-0 place-items-center rounded-full ring-1 {done ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/70' : 'ring-zinc-500'}">{#if done}<Icon name="check" cls="w-2.5 h-2.5" />{/if}</span>
              <span class="flex-1 {done ? 'text-zinc-500 line-through' : ''}">{t}</span>
              {#if i === 2}<span class="chip bg-indigo-500/10 text-indigo-200 ring-indigo-500/30">{tr('Routine')}</span>{/if}
            </div>
          {/each}
        </div>
      </div>
    {:else if s.id === 'review'}
      <div class="rounded-xl bg-zinc-900 p-3.5 ring-1 ring-zinc-700">
        <div class="flex items-baseline justify-between text-sm font-semibold text-zinc-100">{tr('This week')} <span class="text-indigo-300">13 h</span></div>
        <div class="mt-3 flex h-24 items-end gap-2.5">
          {#each WEEK as h, i (i)}
            <div class="g-rise flex-1 rounded-t bg-indigo-500" style="height: {h}%; --d: {200 + i * 110}ms"></div>
          {/each}
        </div>
        <div class="mt-2 flex gap-2.5">{#each DONE as d, i (i)}<span class="g-in flex flex-1 justify-center" style="--d: {900 + i * 90}ms"><span class="h-2.5 w-2.5 rounded-full {d ? 'bg-emerald-500' : 'ring-1 ring-zinc-600'}"></span></span>{/each}</div>
        <div class="mt-1.5 flex gap-2.5 text-center text-xs text-zinc-400">{#each tr('MTWTFSS') as d, i (i)}<span class="flex-1">{d}</span>{/each}</div>
      </div>
    {/if}
  {/snippet}
</Slides>
