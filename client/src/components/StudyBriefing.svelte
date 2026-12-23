<script>
  // "How Study works". Opens by itself the first time Study is opened on a
  // device (once it's set up), and from the ? button next to Study's settings.
  // The last slide is only there while Quests is on.
  import Icon from './Icon.svelte';
  import Slides from './guide/Slides.svelte';
  import { isEnabled } from '../modules/state.svelte.js';

  let { onDone = null, doneLabel = 'Got it' } = $props();

  const SLIDES = [
    {
      id: 'import',
      title: 'Your timetable becomes your courses',
      text: 'Add your university timetable once and Study creates a course for each lecture. You can also add courses by hand.',
    },
    {
      id: 'items',
      title: 'Add exams and deadlines',
      text: 'Open a course and add what’s due. It also shows up on Today and in your calendar.',
    },
    {
      id: 'grades',
      title: 'Enter a grade when you’re done',
      text: 'Study works out your average and counts your credits.',
    },
    ...(isEnabled('quests')
      ? [
          {
            id: 'quests',
            title: 'Get ready for an exam',
            text: 'Press “Make it a quest” on an exam in Tasks or Quests. You get a study task with a timer.',
          },
        ]
      : []),
  ];

  const COURSES = [
    ['Linear Algebra', '#6366f1'],
    ['Statistics', '#0ea5e9'],
    ['Programming', '#10b981'],
  ];
</script>

<Slides slides={SLIDES} label="How Study works" {onDone} {doneLabel}>
  {#snippet stage(s)}
    {#if s.id === 'import'}
      <div class="grid grid-cols-[1fr_auto_1.35fr] items-center gap-2.5">
        <div class="rounded-xl bg-zinc-900 p-2.5 ring-1 ring-zinc-700">
          <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300"><Icon name="calendar" cls="w-3.5 h-3.5 shrink-0" /> Timetable</div>
          <div class="mt-2 grid grid-cols-3 gap-1">
            {#each [0, 1, 2, 1, 2, 0] as c, i (i)}
              <div class="h-7 rounded" style="background: {COURSES[c][1]}99"></div>
            {/each}
          </div>
        </div>
        <Icon name="chevronRight" cls="w-5 h-5 text-zinc-500" />
        <div class="space-y-1.5">
          {#each COURSES as [name, color], i (name)}
            <div class="g-fly flex items-center gap-2 rounded-lg bg-zinc-900 px-2.5 py-2 text-[13px] text-zinc-100 ring-1 ring-zinc-700" style="--d: {500 + i * 350}ms">
              <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {color}"></span><span class="whitespace-nowrap">{name}</span>
            </div>
          {/each}
        </div>
      </div>
    {:else if s.id === 'items'}
      <div class="rounded-xl bg-zinc-900 p-3.5 ring-1 ring-zinc-700">
        <div class="flex items-center gap-2 text-sm font-semibold text-zinc-100"><span class="h-2.5 w-2.5 rounded-full bg-indigo-500"></span>Linear Algebra</div>
        <div class="mt-3 space-y-2">
          {#each [['Project report', 'Deadline', 'in 5 days'], ['Final exam', 'Exam', 'in 28 days']] as [what, kind, when], i (what)}
            <div class="g-in flex items-center gap-2 rounded-lg bg-zinc-800/80 px-3 py-2 text-[13px] text-zinc-100" style="--d: {400 + i * 500}ms">
              <span class="flex-1">{what}</span>
              <span class="rounded bg-zinc-700/70 px-1.5 py-0.5 text-[11px] text-zinc-300">{kind}</span>
              <span class="text-xs text-amber-300">{when}</span>
            </div>
          {/each}
          <div class="rounded-lg border border-dashed border-zinc-600 px-3 py-1.5 text-xs text-zinc-400">+ Add</div>
        </div>
      </div>
    {:else if s.id === 'grades'}
      <div class="space-y-2">
        {#each [['Linear Algebra', '5.0'], ['Programming', '5.5']] as [name, grade], i (name)}
          <div class="flex items-center rounded-lg bg-zinc-900 px-3 py-2 text-[13px] text-zinc-100 ring-1 ring-zinc-700">
            <span class="flex-1">{name}</span>
            <span class="g-pop rounded-md bg-emerald-500/15 px-2 py-0.5 font-semibold tabular-nums text-emerald-300" style="--d: {300 + i * 400}ms">{grade}</span>
          </div>
        {/each}
        <div class="grid grid-cols-2 gap-2 pt-1 text-center">
          {#each [['Average', '5.25'], ['Credits', '12 / 180']] as [label, value], i (label)}
            <div class="g-in rounded-lg bg-zinc-900 py-2 ring-1 ring-indigo-500/50" style="--d: {1200 + i * 250}ms">
              <div class="text-[11px] text-zinc-400">{label}</div>
              <div class="text-lg font-semibold tabular-nums text-zinc-100">{value}</div>
            </div>
          {/each}
        </div>
      </div>
    {:else}
      <div class="flex items-center gap-2 rounded-xl bg-zinc-900 px-3 py-2.5 text-[13px] text-zinc-100 ring-1 ring-zinc-700">
        <span class="flex-1">Statistics exam</span>
        <span class="g-press flex items-center gap-1 rounded-md bg-indigo-500 px-2 py-1 text-[11px] font-medium text-white" style="--d: 700ms"><Icon name="quests" cls="w-3 h-3" /> Make it a quest</span>
      </div>
      <div class="py-1.5 text-center text-zinc-500">↓</div>
      <div class="g-in rounded-xl border-l-[3px] border-indigo-500 bg-zinc-900 p-3 ring-1 ring-zinc-700" style="--d: 1300ms">
        <div class="text-[13px] font-semibold text-zinc-100">Statistics exam <span class="font-normal text-zinc-400">· ends 20 Jan</span></div>
        <div class="g-fly mt-2 flex items-center gap-2 rounded-lg bg-zinc-800/80 px-3 py-2 text-[13px] text-zinc-100" style="--d: 1800ms">
          <span class="flex-1">Learn the course</span><Icon name="play" cls="w-4 h-4 text-indigo-300" />
        </div>
      </div>
    {/if}
  {/snippet}
</Slides>
