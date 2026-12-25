<script>
  // "How Study works". Opens by itself the first time Study is opened on a
  // device (once it's set up), and from the ? button next to Study's settings.
  // The last slide is only there while Quests is on.
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import Slides from './guide/Slides.svelte';
  import { isEnabled } from '../modules/state.svelte.js';

  let { onDone = null, doneLabel = tr('Got it') } = $props();

  const SLIDES = [
    {
      id: 'import',
      title: tr('Your timetable becomes your courses'),
      text: tr('Add your university timetable once and Study creates a course for each lecture. You can also add courses by hand.'),
    },
    {
      id: 'items',
      title: tr('Add exams, deadlines and tasks'),
      text: tr('Use the “Add to Study” widget on your Today page, or open a course and add them there.'),
    },
    {
      id: 'grades',
      title: tr('Enter a grade when you’re done'),
      text: tr('Study works out your average and counts your credits.'),
    },
    ...(isEnabled('quests')
      ? [
          {
            id: 'quests',
            title: tr('Get ready for an exam'),
            text: tr('In Quests, press “Make it a quest” next to an exam. You get a study task, and ▶ to focus on it.'),
          },
        ]
      : []),
  ];

  const COURSES = [
    [tr('Linear Algebra'), '#6366f1'],
    [tr('Statistics'), '#0ea5e9'],
    [tr('Programming'), '#10b981'],
  ];
</script>

<Slides slides={SLIDES} label={tr('How Study works')} {onDone} {doneLabel}>
  {#snippet stage(s)}
    {#if s.id === 'import'}
      <div class="grid grid-cols-[1fr_auto_1.35fr] items-center gap-2.5">
        <div class="rounded-xl bg-zinc-900 p-2.5 ring-1 ring-zinc-700">
          <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300"><Icon name="calendar" cls="w-3.5 h-3.5 shrink-0" /> {tr('Timetable')}</div>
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
      <!-- the "Add to Study" widget on Today, and the entry it adds -->
      <div class="mb-2 flex items-center gap-1.5 text-xs font-medium text-zinc-300"><Icon name="today" cls="w-3.5 h-3.5 text-indigo-300" /> {tr('Today')}</div>
      <div class="rounded-xl bg-zinc-900 p-3 ring-1 ring-indigo-500/60">
        <div class="flex items-center gap-1.5 text-[13px] font-semibold text-zinc-100"><Icon name="plus" cls="w-3.5 h-3.5 text-indigo-300" /> {tr('Add to Study')}</div>
        <div class="mt-2 flex items-center gap-2">
          <span class="min-w-0 flex-1 rounded-lg bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 ring-1 ring-zinc-700"><span class="g-type" style="--d: 400ms">{tr('Final exam')}</span></span>
          <span class="g-press grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-indigo-500 text-white" style="--d: 2000ms"><Icon name="plus" cls="w-3.5 h-3.5" /></span>
        </div>
        <div class="mt-2 flex gap-1.5 text-[11px]">
          {#each [tr('Task'), tr('Deadline'), tr('Exam')] as k (k)}
            <span class="rounded-md px-2 py-0.5 {k === 'Exam' ? 'g-on bg-indigo-500 text-white' : 'bg-zinc-800 text-zinc-400'}" style="--d: 1400ms">{k}</span>
          {/each}
        </div>
      </div>
      <div class="g-in mt-2 flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-[13px] text-zinc-100 ring-1 ring-zinc-700" style="--d: 2600ms">
        <span class="h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-500"></span>
        <span class="flex-1">{tr('Final exam')}</span>
        <span class="text-xs text-amber-300">{tr('in 28 days')}</span>
      </div>
    {:else if s.id === 'grades'}
      <div class="space-y-2">
        {#each [[tr('Linear Algebra'), '5.0'], [tr('Programming'), '5.5']] as [name, grade], i (name)}
          <div class="flex items-center rounded-lg bg-zinc-900 px-3 py-2 text-[13px] text-zinc-100 ring-1 ring-zinc-700">
            <span class="flex-1">{name}</span>
            <span class="g-pop rounded-md bg-emerald-500/15 px-2 py-0.5 font-semibold tabular-nums text-emerald-300" style="--d: {300 + i * 400}ms">{grade}</span>
          </div>
        {/each}
        <div class="grid grid-cols-2 gap-2 pt-1 text-center">
          {#each [[tr('Average'), '5.25'], [tr('Credits'), '12 / 180']] as [label, value], i (label)}
            <div class="g-in rounded-lg bg-zinc-900 py-2 ring-1 ring-indigo-500/50" style="--d: {1200 + i * 250}ms">
              <div class="text-[11px] text-zinc-400">{label}</div>
              <div class="text-lg font-semibold tabular-nums text-zinc-100">{value}</div>
            </div>
          {/each}
        </div>
      </div>
    {:else}
      <div class="flex items-center gap-2 rounded-xl bg-zinc-900 px-3 py-2.5 text-[13px] text-zinc-100 ring-1 ring-zinc-700">
        <span class="flex-1">{tr('Statistics exam')}</span>
        <span class="g-press flex items-center gap-1 rounded-md bg-indigo-500 px-2 py-1 text-[11px] font-medium text-white" style="--d: 700ms"><Icon name="quests" cls="w-3 h-3" /> {tr('Make it a quest')}</span>
      </div>
      <div class="py-1.5 text-center text-zinc-500">↓</div>
      <div class="g-in rounded-xl border-l-[3px] border-indigo-500 bg-zinc-900 p-3 ring-1 ring-zinc-700" style="--d: 1300ms">
        <div class="text-[13px] font-semibold text-zinc-100">{tr('Statistics exam')} <span class="font-normal text-zinc-400">{tr('· ends 20 Jan')}</span></div>
        <div class="g-fly mt-2 flex items-center gap-2 rounded-lg bg-zinc-800/80 px-3 py-2 text-[13px] text-zinc-100" style="--d: 1800ms">
          <span class="flex-1">{tr('Learn the course')}</span><Icon name="play" cls="w-4 h-4 text-indigo-300" />
        </div>
      </div>
    {/if}
  {/snippet}
</Slides>
