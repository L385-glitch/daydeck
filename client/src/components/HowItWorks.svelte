<script>
  // "How Daydeck works": three slides. Step 1 of the first-launch screen, and
  // Settings → How Daydeck works. Only what you need before the first use;
  // Study, Calendar and Quests explain themselves when you open them.
  import Icon from './Icon.svelte';
  import Slides from './guide/Slides.svelte';

  let { onDone = null, doneLabel = 'Continue' } = $props();

  const SLIDES = [
    {
      id: 'today',
      title: 'Your whole day on one page',
      text: 'Today brings your schedule, tasks and routines together. It’s the page you start on.',
    },
    {
      id: 'once',
      title: 'Add it once, see it everywhere',
      text: 'An exam you add in Study also shows up on Today and in your calendar. Daydeck can remind you when it’s due.',
    },
    {
      id: 'sections',
      title: 'Use only what you need',
      text: 'Work and Notes are optional. You can switch them on or off at any time, and nothing gets deleted.',
    },
  ];

  const DAY = [
    ['calendar', 'Lecture', '10:15'],
    ['tasks', 'Hand in essay', 'due today'],
    ['routines', 'Stretch', '10 min'],
  ];
  const PLACES = [
    ['today', 'Today'],
    ['calendar', 'Calendar'],
    ['bell', 'Reminder'],
  ];
</script>

<Slides slides={SLIDES} label="How Daydeck works" {onDone} {doneLabel}>
  {#snippet stage(s)}
    {#if s.id === 'today'}
      <div class="rounded-xl bg-zinc-900 p-3.5 ring-1 ring-zinc-700">
        <div class="flex items-center gap-2 text-sm font-semibold text-zinc-100"><Icon name="today" cls="w-4 h-4 text-indigo-400" /> Today</div>
        <div class="mt-3 space-y-2">
          {#each DAY as [icon, what, when], i (what)}
            <div class="g-fly flex items-center gap-2.5 rounded-lg bg-zinc-800/80 px-3 py-2 text-[13px] text-zinc-100" style="--d: {300 + i * 350}ms">
              <Icon name={icon} cls="w-4 h-4 text-indigo-300" />
              <span class="flex-1">{what}</span>
              <span class="text-xs text-zinc-400">{when}</span>
            </div>
          {/each}
        </div>
      </div>
    {:else if s.id === 'once'}
      <div class="g-pop mx-auto w-fit rounded-xl bg-zinc-900 px-4 py-2.5 ring-1 ring-indigo-500/60" style="--d: 150ms">
        <div class="flex items-center gap-1.5 text-xs text-zinc-400"><Icon name="study" cls="w-3.5 h-3.5" /> Study</div>
        <div class="mt-0.5 text-sm font-semibold text-zinc-100">Statistics exam, 20 Jan</div>
      </div>
      <svg viewBox="0 0 300 44" class="mx-auto block h-11 w-full text-zinc-600" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M150 4v36M150 4C150 26 50 18 50 40M150 4c0 22 100 14 100 36" /></svg>
      <div class="grid grid-cols-3 gap-2">
        {#each PLACES as [icon, label], i (label)}
          <div class="g-in flex flex-col items-center gap-1.5 rounded-xl bg-zinc-900 px-1 py-2.5 text-xs font-medium text-zinc-200 ring-1 ring-zinc-700" style="--d: {700 + i * 300}ms">
            <Icon name={icon} cls="w-5 h-5 {icon === 'bell' ? 'text-amber-300' : 'text-indigo-300'}" />{label}
          </div>
        {/each}
      </div>
    {:else}
      <div class="space-y-2">
        {#each [['work', 'Work', true], ['notes', 'Notes', false]] as [icon, label, on] (label)}
          <div class="flex items-center gap-3 rounded-xl bg-zinc-900 px-4 py-3 text-sm font-medium ring-1 {on ? 'text-zinc-100 ring-indigo-500/50' : 'text-zinc-400 ring-zinc-700'}">
            <Icon name={icon} cls="w-5 h-5 {on ? 'text-indigo-300' : ''}" />
            <span class="flex-1">{label}</span>
            <span class="relative h-5 w-[34px] rounded-full {on ? 'g-on bg-indigo-500' : 'bg-zinc-700'}" style="--d: 800ms">
              <span class="absolute top-0.5 h-4 w-4 rounded-full bg-white {on ? 'g-knob right-0.5' : 'left-0.5 opacity-70'}" style="--d: 800ms"></span>
            </span>
          </div>
        {/each}
      </div>
    {/if}
  {/snippet}
</Slides>
