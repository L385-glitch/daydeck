<script>
  // "How Daydeck works": three short animated slides. Step 1 of the
  // first-launch screen, and Settings → How Daydeck works.
  //   1. Sections   — the app is made of sections; optional ones switch on/off.
  //   2. Today      — every section feeds the Today page.
  //   3. Connected  — calendar → study → tasks → reminders; one place for data.
  // Animations are CSS/SMIL only and stop with "reduce motion".
  import Icon from './Icon.svelte';
  import { MODULES } from '../modules/index.js';

  let { onDone = null, doneLabel = 'Continue' } = $props();

  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let slide = $state(0);
  const SLIDES = [
    {
      title: 'Daydeck is made of sections',
      text: 'Calendar, Tasks, Routines and Study are always there. Work, Health and Notes are optional: switch them on when you need them. Switching one off only hides it — nothing is deleted.',
    },
    {
      title: 'Everything lands on Today',
      text: 'Today is your start page. It pulls the day together from every section — your schedule, due tasks, routines, exams, hours, notes — as widgets you can move and resize.',
    },
    {
      title: 'The sections work together',
      text: 'Courses come from your university calendar, exams and deadlines become tasks, and anything due reaches you as a reminder. All data lives in one place — your server or this computer — so browser, phone and desktop show the same.',
    },
  ];

  // Slide 2: the sections around Today (viewBox 320 × 200).
  const HUB = { calendar: [52, 42], tasks: [160, 22], routines: [268, 42], study: [36, 128], work: [108, 182], health: [212, 182], notes: [284, 128] };
  const hubNodes = MODULES.filter((m) => HUB[m.id]).map((m, i) => ({ ...m, x: HUB[m.id][0], y: HUB[m.id][1], i }));
  const CX = 160;
  const CY = 104;

  // Slide 1: the mini app's tabs; Work is the one being switched on and off.
  const railMods = MODULES.filter((m) => ['today', 'calendar', 'tasks', 'routines', 'study', 'work'].includes(m.id));

  function next() {
    if (slide < SLIDES.length - 1) slide++;
    else onDone?.();
  }
  function onKey(e) {
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft' && slide > 0) slide--;
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="hiw select-none outline-none" class:still={reduceMotion} tabindex="0" role="group" aria-roledescription="slides" aria-label="How Daydeck works" onkeydown={onKey}>
  <div class="relative aspect-[16/10] overflow-hidden rounded-xl bg-zinc-950/70 ring-1 ring-zinc-800">
    {#key slide}
      {#if slide === 0}
        <!-- Mini app: a sidebar of tabs + the Sections card with a toggle. -->
        <div class="absolute inset-0 flex fade-in">
          <div class="flex w-[22%] flex-col items-center gap-[6%] border-r border-zinc-800 bg-zinc-950 py-[5%]">
            <div class="grid h-[9%] aspect-square place-items-center rounded-lg bg-indigo-500/20 text-[10px] font-bold text-indigo-400 ring-1 ring-indigo-500/40">D</div>
            {#each railMods as m, i (m.id)}
              <div
                class="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-zinc-400 pop {m.id === 'work' ? 'work-tab' : ''} {m.id === 'today' ? 'bg-zinc-800/70 text-zinc-100' : ''}"
                style="animation-delay: {i * 120}ms"
              >
                <Icon name={m.nav.icon} cls="w-3.5 h-3.5 shrink-0" />
                <span class="hidden text-[10px] sm:inline">{m.nav.label}</span>
              </div>
            {/each}
          </div>
          <div class="flex-1 p-[5%]">
            <div class="text-[11px] font-semibold text-zinc-300">Sections</div>
            <div class="mt-2 grid grid-cols-2 gap-1.5">
              {#each MODULES.filter((m) => m.id !== 'today') as m, i (m.id)}
                <div
                  class="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[10px] ring-1 pop {m.core ? 'text-zinc-400 ring-zinc-800' : m.id === 'work' ? 'work-card text-zinc-200' : 'text-zinc-500 ring-zinc-800'}"
                  style="animation-delay: {300 + i * 90}ms"
                >
                  <Icon name={m.nav.icon} cls="w-3 h-3 shrink-0" />
                  <span class="flex-1 truncate">{m.nav.label}</span>
                  {#if m.core}
                    <span class="text-[8px] text-zinc-600">always</span>
                  {:else}
                    <span class="switch {m.id === 'work' ? 'switch-anim' : ''}"><span></span></span>
                  {/if}
                </div>
              {/each}
            </div>
            <div class="pointer-events-none mt-3 flex items-center gap-1.5 text-[9.5px] text-zinc-500 pop" style="animation-delay: 1100ms">
              <Icon name="check" cls="w-3 h-3 text-emerald-400" /> Off = hidden, not deleted
            </div>
          </div>
        </div>
      {:else if slide === 1}
        <svg viewBox="0 0 320 200" class="absolute inset-0 h-full w-full fade-in" aria-hidden="true">
          {#each hubNodes as n (n.id)}
            <line x1={n.x} y1={n.y} x2={CX} y2={CY} class="hub-line {n.core ? '' : 'opt'}" />
            {#if !reduceMotion}
              <circle r="2.6" class="hub-dot {n.core ? '' : 'opt'}">
                <animateMotion dur="2.4s" repeatCount="indefinite" begin="{(n.i * 0.35).toFixed(2)}s" path="M{n.x},{n.y} L{CX},{CY}" />
                <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.15;0.8;1" dur="2.4s" repeatCount="indefinite" begin="{(n.i * 0.35).toFixed(2)}s" />
              </circle>
            {/if}
          {/each}
        </svg>
        <!-- Nodes as HTML on top, positioned in the same 320 × 200 space. -->
        {#each hubNodes as n (n.id)}
          <div
            class="absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full bg-zinc-900 px-2 py-1 text-[10px] ring-1 pop {n.core ? 'text-zinc-300 ring-zinc-700' : 'text-zinc-500 ring-zinc-800'}"
            style="left: {(n.x / 320) * 100}%; top: {(n.y / 200) * 100}%; animation-delay: {n.i * 80}ms"
          >
            <Icon name={n.nav.icon} cls="w-3 h-3" />{n.nav.label}
          </div>
        {/each}
        <div
          class="today-card absolute w-[34%] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-zinc-900 p-2 ring-1 ring-indigo-500/50"
          style="left: {(CX / 320) * 100}%; top: {(CY / 200) * 100}%"
        >
          <div class="flex items-center gap-1 text-[10px] font-semibold text-indigo-300"><Icon name="today" cls="w-3 h-3" /> Today</div>
          <div class="mt-1.5 grid grid-cols-3 gap-1">
            {#each [0, 1, 2, 3, 4, 5] as k (k)}
              <div class="widget h-2.5 rounded-sm bg-zinc-800" style="animation-delay: {600 + k * 250}ms"></div>
            {/each}
          </div>
        </div>
      {:else}
        <div class="absolute inset-0 flex flex-col justify-center gap-[9%] px-[5%] fade-in">
          <!-- calendar → study → tasks → reminder -->
          <div class="flex items-center justify-between">
            {#each [['calendar', 'Calendar', 'your uni feed'], ['study', 'Study', 'courses, exams'], ['tasks', 'Tasks', 'deadlines'], ['bell', 'Reminder', 'when due']] as [icon, label, sub], i (label)}
              {#if i > 0}
                <svg viewBox="0 0 40 10" class="h-3 w-[9%] shrink-0" aria-hidden="true"><path d="M1 5h34m-4-4 4 4-4 4" class="flow" style="animation-delay: {i * 250}ms" /></svg>
              {/if}
              <div class="flex flex-col items-center gap-1 pop" style="animation-delay: {i * 250}ms">
                <div class="grid h-9 w-9 place-items-center rounded-xl ring-1 {icon === 'bell' ? 'bell bg-amber-500/10 text-amber-300 ring-amber-500/40' : 'bg-zinc-900 text-zinc-300 ring-zinc-700'}">
                  <Icon name={icon} cls="w-4 h-4" />
                </div>
                <span class="text-[10px] font-medium text-zinc-300">{label}</span>
                <span class="-mt-1 text-[9px] text-zinc-500">{sub}</span>
              </div>
            {/each}
          </div>
          <!-- one place for the data, every device in sync -->
          <div class="flex items-center justify-center gap-[3%]">
            <div class="flex gap-3 text-zinc-400 pop" style="animation-delay: 900ms">
              <div class="flex flex-col items-center gap-0.5"><Icon name="laptop" cls="w-4 h-4" /><span class="text-[9px]">Browser</span></div>
              <div class="flex flex-col items-center gap-0.5"><Icon name="phone" cls="w-4 h-4" /><span class="text-[9px]">Phone</span></div>
            </div>
            <svg viewBox="0 0 40 6" class="h-1.5 w-[12%]" aria-hidden="true"><path d="M1 3h38" class="sync" /></svg>
            <div class="flex flex-col items-center gap-0.5 pop" style="animation-delay: 1100ms">
              <div class="grid h-9 w-9 place-items-center rounded-xl bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/40"><Icon name="server" cls="w-4 h-4" /></div>
              <span class="text-[9px] text-zinc-400">Your data</span>
            </div>
            <svg viewBox="0 0 40 6" class="h-1.5 w-[12%]" aria-hidden="true"><path d="M39 3H1" class="sync" /></svg>
            <div class="flex flex-col items-center gap-0.5 text-zinc-400 pop" style="animation-delay: 1300ms">
              <Icon name="panelLeft" cls="w-4 h-4" /><span class="text-[9px]">Desktop app</span>
            </div>
          </div>
        </div>
      {/if}
    {/key}
  </div>

  <div class="mt-4 min-h-[6.5rem]">
    <h3 class="text-[15px] font-semibold text-zinc-100">{SLIDES[slide].title}</h3>
    <p class="mt-1 text-sm leading-6 text-zinc-400">{SLIDES[slide].text}</p>
  </div>

  <div class="mt-3 flex items-center gap-3">
    <div class="flex flex-1 gap-1.5">
      {#each SLIDES as s, i (i)}
        <button
          type="button"
          class="h-1.5 rounded-full transition-all {i === slide ? 'w-6 bg-indigo-400' : 'w-1.5 bg-zinc-700 hover:bg-zinc-600'}"
          aria-label="Slide {i + 1}: {s.title}"
          aria-current={i === slide ? 'step' : undefined}
          onclick={() => (slide = i)}
        ></button>
      {/each}
    </div>
    {#if slide > 0}
      <button type="button" class="btn btn-ghost text-xs" onclick={() => slide--}>Back</button>
    {/if}
    {#if slide < SLIDES.length - 1 || onDone}
      <button type="button" class="btn btn-primary px-4 text-sm" onclick={next}>
        {slide < SLIDES.length - 1 ? 'Next' : doneLabel}
      </button>
    {/if}
  </div>
</div>

<style>
  .fade-in {
    animation: fade 0.35s ease-out both;
  }
  .pop {
    animation: pop 0.4s cubic-bezier(0.2, 0.8, 0.3, 1.2) both;
  }
  @keyframes fade {
    from { opacity: 0; }
  }
  /* `scale`, not `transform`: Tailwind's -translate-* use the separate
     `translate` property, so centered nodes stay centered while popping. */
  @keyframes pop {
    from { opacity: 0; scale: 0.85; }
  }

  /* Slide 1: Work switches on, its tab appears; then off again. */
  .switch {
    position: relative;
    width: 16px;
    height: 9px;
    border-radius: 999px;
    background: var(--dd-zinc-700);
    flex-shrink: 0;
  }
  .switch span {
    position: absolute;
    top: 1px;
    left: 1px;
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--dd-zinc-300);
  }
  .switch-anim {
    animation: switch-bg 4s ease-in-out 1.2s infinite;
  }
  .switch-anim span {
    animation: switch-knob 4s ease-in-out 1.2s infinite;
  }
  .work-card {
    animation: pop 0.4s cubic-bezier(0.2, 0.8, 0.3, 1.2) both, work-card 4s ease-in-out 1.2s infinite;
    box-shadow: inset 0 0 0 1px var(--dd-zinc-800);
  }
  .work-tab {
    animation: work-tab 4s ease-in-out 1.2s infinite both;
  }
  @keyframes switch-bg {
    0%, 8%, 62%, 100% { background: var(--dd-zinc-700); }
    16%, 54% { background: var(--dd-indigo-500); }
  }
  @keyframes switch-knob {
    0%, 8%, 62%, 100% { transform: translateX(0); }
    16%, 54% { transform: translateX(7px); }
  }
  @keyframes work-card {
    0%, 8%, 62%, 100% { box-shadow: inset 0 0 0 1px var(--dd-zinc-800); background: transparent; }
    16%, 54% { box-shadow: inset 0 0 0 1px rgb(99 102 241 / 0.5); background: rgb(99 102 241 / 0.1); }
  }
  @keyframes work-tab {
    0%, 12%, 66%, 100% { opacity: 0; transform: translateX(-6px); }
    20%, 58% { opacity: 1; transform: translateX(0); }
  }

  /* Slide 2 */
  .hub-line {
    stroke: var(--dd-zinc-700);
    stroke-width: 1;
  }
  .hub-line.opt {
    stroke-dasharray: 3 3;
    stroke: var(--dd-zinc-800);
  }
  .hub-dot {
    fill: var(--dd-indigo-400);
  }
  .hub-dot.opt {
    fill: var(--dd-zinc-500);
  }
  /* outline, not box-shadow: the ring-1 utility is a box-shadow */
  .today-card {
    outline: 0 solid rgb(99 102 241 / 0.35);
    animation: pop 0.45s ease-out both, glow 2.4s ease-out 0.6s infinite;
  }
  .widget {
    animation: widget 0.3s ease-out both;
  }
  @keyframes widget {
    from { opacity: 0; transform: scaleX(0.3); }
    to { background: var(--dd-zinc-700); }
  }
  @keyframes glow {
    0% { outline-width: 0; outline-color: rgb(99 102 241 / 0.4); }
    70%, 100% { outline-width: 8px; outline-color: rgb(99 102 241 / 0); }
  }

  /* Slide 3 */
  .flow {
    fill: none;
    stroke: var(--dd-zinc-600);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-dasharray: 4 3;
    animation: dash 0.9s linear infinite;
  }
  .sync {
    fill: none;
    stroke: var(--dd-indigo-400);
    stroke-width: 1.5;
    stroke-dasharray: 3 4;
    opacity: 0.7;
    animation: dash 1.2s linear infinite;
  }
  @keyframes dash {
    to { stroke-dashoffset: -14; }
  }
  .bell {
    animation: pop 0.4s ease-out 0.75s both, ring 2.4s ease-in-out 1.4s infinite;
  }
  @keyframes ring {
    0%, 20%, 100% { transform: rotate(0); }
    4% { transform: rotate(12deg); }
    8% { transform: rotate(-10deg); }
    12% { transform: rotate(6deg); }
    16% { transform: rotate(-3deg); }
  }

  /* Reduce motion: show the end state, no loops. */
  .still :global(*) {
    animation: none !important;
  }
  .still .work-tab {
    opacity: 1;
  }
  @media (prefers-reduced-motion: reduce) {
    .hiw :global(*) {
      animation: none !important;
    }
  }
</style>
