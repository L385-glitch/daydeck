<script>
  // "How Quests works": five short animated slides about the Quests section.
  // Shown on the first-launch screen when Quests is picked, and from
  // How Daydeck works ("Quests in detail"). CSS-only animations (plus a ticking
  // clock), all stopped by "reduce motion".
  //   1. From the top       — area & vision → goal → quest → task; Next up
  //   2. Quests              — tasks join a quest, its progress fills
  //   3. Plan, then focus    — plan focus time over your (untouched) calendar
  //   4. Time gets logged    — blocks in the log, calendar underneath
  //   5. Look back weekly    — hours per day, and whether the week was on course
  import Icon from './Icon.svelte';

  let { onDone = null, doneLabel = 'Continue' } = $props();

  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const TABS = [
    ['home', 'Home', 'sun'],
    ['plan', 'Plan', 'grid'],
    ['calendar', 'Calendar', 'calendar'],
    ['focus', 'Focus', 'target'],
    ['quests', 'Quests', 'quests'],
    ['direction', 'Direction', 'compass'],
    ['review', 'Review', 'checklist'],
  ];

  const SLIDES = [
    {
      tabs: ['direction'],
      title: 'Start from where you want to be',
      text: 'In Direction you pick a few areas of life and write where you want to be in five years. Break each into goals for this year, goals into quests, quests into tasks. “Next up” then ranks your to-do list by what matters most — a close deadline still jumps the queue. “Start from the top” walks you through it.',
    },
    {
      tabs: ['quests'],
      title: 'A quest is a push of a few weeks',
      text: 'A thesis draft, a training block, a language course. It serves a goal, gets a colour and — if you like — hours per week. Your normal tasks join it, and its card shows this week’s hours, the trend and what’s left.',
    },
    {
      tabs: ['home', 'plan', 'focus'],
      title: 'Plan focus time, then focus',
      text: 'Plan lies on top of your calendar: drag tasks onto a time to plan when you work on them. Your calendar and the tasks’ own dates stay exactly as they are. Home lists today with a ▶ on each, and Focus is a big clock — a stopwatch, or Pomodoro rounds.',
    },
    {
      tabs: ['calendar'],
      title: 'Every minute you spend gets logged',
      text: 'Each timer run lands in the Calendar tab as a block in its quest’s colour, with your calendar’s events greyed out underneath — so you see what got done when. Forgot the timer? Click an empty slot and log it.',
    },
    {
      tabs: ['review'],
      title: 'Look back once a week',
      text: 'Review shows the week in columns — hours per day, per quest and per area, and the last weeks with a 3-week average. “On course” tells you how much of your time served a goal, and which goals have no next step yet.',
    },
  ];

  let slide = $state(0);
  const on = (id) => SLIDES[slide].tabs.includes(id);

  // Slide 3: a clock that ticks (a still 25:00 with reduced motion).
  let secs = $state(0);
  $effect(() => {
    if (slide !== 2 || reduceMotion) return;
    secs = 0;
    const t = setInterval(() => (secs = (secs + 1) % 3600), 1000);
    return () => clearInterval(t);
  });
  const clock = $derived(reduceMotion ? '25:00' : `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`);

  function next() {
    if (slide < SLIDES.length - 1) slide++;
    else onDone?.();
  }
  function onKey(e) {
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft' && slide > 0) slide--;
  }

  const Q = [
    { c: '#6366f1', name: 'Thesis', icon: '🎓' },
    { c: '#10b981', name: 'Fitness', icon: '💪' },
    { c: '#f59e0b', name: 'Spanish', icon: '🇪🇸' },
  ];
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="qi select-none outline-none" class:still={reduceMotion} tabindex="0" role="group" aria-roledescription="slides" aria-label="How Quests works" onkeydown={onKey}>
  <!-- the six tabs; the ones this slide is about light up -->
  <div class="mb-2 flex flex-wrap gap-1">
    {#each TABS as [id, label, icon] (id)}
      <span class="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] ring-1 transition-colors {on(id) ? 'bg-indigo-500/15 text-indigo-200 ring-indigo-500/40' : 'text-zinc-500 ring-zinc-800'}">
        <Icon name={icon} cls="w-3 h-3" />{label}
      </span>
    {/each}
  </div>

  <div class="relative aspect-[16/10] overflow-hidden rounded-xl bg-zinc-950/70 ring-1 ring-zinc-800">
    {#key slide}
      {#if slide === 0}
        <!-- the chain, top down: area & vision → goal → quest → tasks; then Next up -->
        <div class="absolute inset-0 flex items-center gap-[4%] px-[5%] fade-in">
          <div class="flex w-[56%] flex-col items-stretch gap-1">
            <div class="pop rounded-lg bg-zinc-900 px-2 py-1.5 ring-1 ring-emerald-500/40" style="animation-delay: 150ms">
              <div class="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-100"><span class="h-2 w-2 rounded-full bg-emerald-500"></span>🎓 Study</div>
              <div class="mt-0.5 text-[8px] italic leading-tight text-zinc-400">“In 5 years I do research in ML.”</div>
            </div>
            <span class="chain-arrow pop" style="animation-delay: 600ms">↓</span>
            <div class="pop ml-[8%] rounded-lg bg-zinc-900 px-2 py-1 ring-1 ring-zinc-700" style="animation-delay: 750ms">
              <div class="flex items-center justify-between gap-1 text-[9.5px] text-zinc-100"><span>◎ Finish the bachelor</span><span class="text-[7.5px] text-zinc-500">by Jul</span></div>
            </div>
            <span class="chain-arrow pop ml-[8%]" style="animation-delay: 1150ms">↓</span>
            <div class="pop ml-[16%] rounded-lg bg-zinc-900 px-2 py-1 ring-1 ring-indigo-500/50" style="animation-delay: 1300ms">
              <div class="flex items-center gap-1.5 text-[9.5px] text-zinc-100"><span class="h-1.5 w-1.5 rounded-full bg-indigo-500"></span>Thesis draft</div>
            </div>
            <span class="chain-arrow pop ml-[16%]" style="animation-delay: 1700ms">↓</span>
            <div class="ml-[24%] flex flex-col gap-0.5">
              {#each ['Outline chapter 3', 'Read two papers'] as t, i (t)}
                <div class="task-fly rounded bg-zinc-800/70 px-1.5 py-0.5 text-[8.5px] text-zinc-300" style="animation-delay: {1850 + i * 250}ms">{t}</div>
              {/each}
            </div>
          </div>
          <div class="pop flex-1 rounded-lg bg-zinc-900 p-2 ring-1 ring-zinc-800" style="animation-delay: 2500ms">
            <div class="text-[7.5px] font-semibold uppercase tracking-wider text-zinc-500">Next up</div>
            {#each [['Hand in form', 'due today', '#f59e0b'], ['Outline chapter 3', 'Thesis ← Study', '#6366f1'], ['Run 5 km', 'Running ← Health', '#10b981']] as [t, why, c], i (t)}
              <div class="write mt-1 flex items-start gap-1" style="animation-delay: {2800 + i * 350}ms">
                <span class="mt-0.5 w-2 shrink-0 text-right text-[7.5px] text-zinc-600">{i + 1}</span>
                <span class="mt-0.5 h-3 w-0.5 shrink-0 rounded-full" style="background: {c}"></span>
                <span class="min-w-0">
                  <span class="block truncate text-[8.5px] text-zinc-200">{t}</span>
                  <span class="block truncate text-[7px] {i === 0 ? 'text-amber-300' : 'text-zinc-500'}">{why}</span>
                </span>
              </div>
            {/each}
          </div>
        </div>
      {:else if slide === 1}
        <!-- a quest card; tasks fly in and join it; the bars fill -->
        <div class="absolute inset-0 flex items-center justify-center gap-[5%] px-[5%] fade-in">
          <div class="flex w-[34%] flex-col gap-1.5">
            {#each ['Outline chapter 3', 'Read two papers', 'Write methods', 'Meet supervisor'] as t, i (t)}
              <div class="task-fly flex items-center gap-1.5 rounded-md bg-zinc-800/70 px-2 py-1 text-[9.5px] text-zinc-300 ring-1 ring-zinc-700/60" style="animation-delay: {300 + i * 450}ms">
                <span class="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-zinc-600"></span>
                <span class="truncate">{t}</span>
                <span class="dot ml-auto h-1.5 w-1.5 shrink-0 rounded-full" style="animation-delay: {700 + i * 450}ms"></span>
              </div>
            {/each}
          </div>
          <svg viewBox="0 0 40 10" class="h-3 w-[8%] shrink-0" aria-hidden="true"><path d="M1 5h34m-4-4 4 4-4 4" class="flow" /></svg>
          <div class="quest-card relative w-[44%] overflow-hidden rounded-xl bg-zinc-900 p-2.5 ring-1 ring-zinc-700 pop" style="animation-delay: 100ms">
            <span class="absolute inset-y-0 left-0 w-1 bg-indigo-500"></span>
            <div class="flex items-center gap-1.5">
              <span class="grid h-6 w-6 place-items-center rounded-lg bg-indigo-500/20 text-xs">🎓</span>
              <div>
                <div class="text-[11px] font-semibold text-zinc-100">Thesis</div>
                <div class="text-[8.5px] text-zinc-500">42 days left · 10 h / week</div>
              </div>
            </div>
            <div class="mt-2 flex justify-between text-[8.5px] text-zinc-500"><span>Tasks</span><span>2 / 4 done</span></div>
            <div class="mt-0.5 h-1.5 overflow-hidden rounded-full bg-zinc-800"><div class="fill h-full rounded-full bg-indigo-500" style="--to: 50%; animation-delay: 2.2s"></div></div>
            <div class="mt-1.5 flex justify-between text-[8.5px] text-zinc-500"><span>This week</span><span>6.5 h / 10 h</span></div>
            <div class="mt-0.5 h-1.5 overflow-hidden rounded-full bg-zinc-800"><div class="fill h-full rounded-full bg-indigo-500" style="--to: 65%; animation-delay: 2.6s"></div></div>
          </div>
        </div>
      {:else if slide === 2}
        <!-- the plan grid over the (grey, untouched) calendar: a task slides from the list into a slot; then the focus clock runs -->
        <div class="absolute inset-0 flex gap-[3%] p-[4%] fade-in">
          <div class="relative grid flex-1 grid-cols-5 gap-px overflow-hidden rounded-lg bg-zinc-800/60 ring-1 ring-zinc-800">
            {#each ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as d, i (d)}
              <div class="relative bg-zinc-950/80">
                <div class="py-0.5 text-center text-[8px] {i === 0 ? 'text-today font-semibold' : 'text-zinc-500'}">{d}</div>
                {#if i === 1}<div class="absolute inset-x-0.5 top-[22%] h-[16%] rounded bg-zinc-600/30 text-[7.5px] text-zinc-400 px-0.5">Lecture</div>{/if}
                {#if i === 3}<div class="absolute inset-x-0.5 top-[55%] h-[20%] rounded bg-zinc-600/30 text-[7.5px] text-zinc-400 px-0.5">Work</div>{/if}
                {#if i === 2}<div class="absolute inset-x-0.5 top-[40%] h-[22%] rounded bg-emerald-500/30 text-[7.5px] text-emerald-100 px-0.5 ring-1 ring-emerald-500/50 pop" style="animation-delay: 500ms">Gym</div>{/if}
              </div>
            {/each}
            <!-- the dragged task lands in Monday morning, as planned focus time -->
            <div class="drag-in absolute left-[0.5%] top-[30%] w-[19%] rounded bg-indigo-500/35 px-1 py-0.5 text-[7.5px] font-medium text-indigo-50 ring-1 ring-indigo-400/70">Write methods</div>
            <div class="pointer-events-none absolute inset-x-0 bottom-0 bg-zinc-950/80 py-0.5 text-center text-[7px] text-zinc-500">🔒 your calendar stays untouched</div>
          </div>
          <div class="flex w-[34%] flex-col gap-[6%]">
            <div class="rounded-lg bg-zinc-900 p-1.5 ring-1 ring-zinc-800">
              <div class="text-[7.5px] font-semibold uppercase tracking-wider text-zinc-500">Next 7 days</div>
              <div class="leave mt-1 rounded bg-zinc-800 px-1 py-0.5 text-[8px] text-zinc-300">Write methods</div>
              <div class="mt-0.5 rounded bg-zinc-800 px-1 py-0.5 text-[8px] text-zinc-400">Read two papers</div>
            </div>
            <div class="focus flex flex-1 flex-col items-center justify-center rounded-lg bg-zinc-900 ring-1 ring-zinc-800">
              <div class="text-[7.5px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Focusing</div>
              <div class="font-mono text-[18px] font-light tabular-nums text-zinc-100">{clock}</div>
              <div class="mt-0.5 flex items-center gap-1 rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[8px] text-rose-200"><Icon name="stop" cls="w-2.5 h-2.5" /> Stop</div>
            </div>
          </div>
        </div>
      {:else if slide === 3}
        <!-- the time log fills up over the greyed-out calendar; the week total climbs toward the target -->
        <div class="absolute inset-0 flex flex-col gap-[4%] p-[4%] fade-in">
          <div class="relative grid flex-1 grid-cols-5 gap-px overflow-hidden rounded-lg bg-zinc-800/60 ring-1 ring-zinc-800">
            {#each [0, 1, 2, 3, 4] as d (d)}
              <div class="relative bg-zinc-950/80">
                {#if d === 1}<div class="absolute inset-x-0.5 top-[60%] h-[16%] rounded bg-zinc-600/25 px-0.5 text-[7px] text-zinc-500">Lecture</div>{/if}
                {#if d === 3}<div class="absolute inset-x-0.5 top-[64%] h-[18%] rounded bg-zinc-600/25 px-0.5 text-[7px] text-zinc-500">Work</div>{/if}
              </div>
            {/each}
            {#each [[0, 12, 22, 0], [0, 48, 14, 1], [1, 20, 30, 0], [2, 8, 16, 2], [2, 58, 20, 1], [3, 30, 26, 0], [4, 15, 18, 2], [4, 50, 22, 0]] as [day, top, h, q], i (i)}
              <div
                class="block-in absolute rounded px-0.5 text-[7px] font-medium text-white/90 ring-1"
                style="left: calc({day * 20}% + 2px); width: calc(20% - 4px); top: {top}%; height: {h}%; background: {Q[q].c}55; --tw-ring-color: {Q[q].c}aa; animation-delay: {300 + i * 260}ms"
              >{Q[q].name}</div>
            {/each}
          </div>
          <div class="flex items-center gap-[3%] text-[9px] text-zinc-400">
            {#each Q as q, i (q.name)}
              <span class="flex items-center gap-1 pop" style="animation-delay: {2400 + i * 150}ms"><span class="h-1.5 w-1.5 rounded-full" style="background: {q.c}"></span>{q.name}</span>
            {/each}
            <div class="ml-auto flex w-[34%] items-center gap-1.5">
              <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800"><div class="fill h-full rounded-full bg-indigo-400" style="--to: 72%; animation-delay: 2.6s"></div></div>
              <span class="tabular-nums text-zinc-300">13 h / 18 h</span>
            </div>
          </div>
        </div>
      {:else}
        <!-- the review: hours per day rise as columns; "On course" fills in -->
        <div class="absolute inset-0 flex gap-[4%] p-[4%] fade-in">
          <div class="flex flex-1 flex-col rounded-lg bg-zinc-900 p-2 ring-1 ring-zinc-800">
            <div class="text-[9px] font-semibold text-zinc-300">Time on quests <span class="ml-1 text-zinc-500">13 h of 18 h</span></div>
            <div class="mt-auto flex h-[70%] items-end gap-[6%]">
              {#each [55, 80, 35, 90, 60, 20, 10] as h, i (i)}
                <div class="flex h-full flex-1 flex-col justify-end">
                  <div class="bar rounded-t-sm bg-indigo-500/80" style="--h: {h}%; animation-delay: {200 + i * 140}ms"></div>
                  <div class="mt-0.5 text-center text-[7px] text-zinc-500">{'MTWTFSS'[i]}</div>
                </div>
              {/each}
            </div>
          </div>
          <div class="flex w-[40%] flex-col gap-[5%]">
            <div class="rounded-lg bg-zinc-900 p-2 ring-1 ring-zinc-800">
              <div class="text-[8px] font-semibold uppercase tracking-wider text-zinc-500">On course</div>
              <div class="mt-1 text-[9px] text-zinc-300"><span class="text-[13px] font-semibold text-indigo-300">72%</span> served a goal</div>
              <div class="mt-1 flex h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div class="fill h-full bg-indigo-400" style="--to: 72%; animation-delay: 1.4s"></div>
                <div class="h-full flex-1 bg-zinc-700"></div>
              </div>
            </div>
            <div class="flex flex-1 flex-col justify-center gap-1 rounded-lg bg-amber-500/10 px-2 ring-1 ring-amber-500/30 pop" style="animation-delay: 2.4s">
              <span class="text-[8px] leading-tight text-amber-200">No next step yet:</span>
              <span class="text-[8.5px] leading-tight text-amber-100">◎ Learn Italian</span>
            </div>
          </div>
        </div>
      {/if}
    {/key}
  </div>

  <div class="mt-4 min-h-[7.5rem]">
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
  .fade-in { animation: fade 0.35s ease-out both; }
  .pop { animation: pop 0.4s cubic-bezier(0.2, 0.8, 0.3, 1.2) both; }
  @keyframes fade { from { opacity: 0; } }
  @keyframes pop { from { opacity: 0; scale: 0.85; } }

  /* 1: tasks fly toward the card, get the quest's dot; bars fill */
  .task-fly { animation: task-fly 0.6s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
  @keyframes task-fly { from { opacity: 0; transform: translateX(-14px); } }
  .dot { background: var(--dd-zinc-700); animation: dot 0.4s ease-out both; }
  @keyframes dot { to { background: var(--dd-indigo-500); } }
  .fill { width: 0; animation: fill 1.1s cubic-bezier(0.3, 0.7, 0.3, 1) both; }
  @keyframes fill { to { width: var(--to); } }
  .quest-card { outline: 0 solid rgb(99 102 241 / 0.35); animation: pop 0.45s ease-out both, glow 2.6s ease-out 2.2s infinite; }
  @keyframes glow {
    0% { outline-width: 0; outline-color: rgb(99 102 241 / 0.4); }
    70%, 100% { outline-width: 8px; outline-color: rgb(99 102 241 / 0); }
  }
  .flow {
    fill: none; stroke: var(--dd-zinc-600); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round;
    stroke-dasharray: 4 3; animation: dash 0.9s linear infinite;
  }
  @keyframes dash { to { stroke-dashoffset: -14; } }

  /* 2: the task leaves the list and lands in the grid; the focus card lights up */
  .leave { animation: leave 3.6s ease-in-out 0.6s infinite both; }
  @keyframes leave {
    0%, 8% { opacity: 1; }
    20%, 80% { opacity: 0.25; }
    100% { opacity: 1; }
  }
  .drag-in { animation: drag-in 3.6s ease-in-out 0.6s infinite both; }
  @keyframes drag-in {
    0%, 8% { opacity: 0; transform: translate(420%, -60%) rotate(4deg); }
    14% { opacity: 1; }
    34%, 82% { opacity: 1; transform: translate(0, 0) rotate(0); }
    100% { opacity: 0; transform: translate(0, 0); }
  }
  .focus { animation: focus-on 3.6s ease-in-out 0.6s infinite both; }
  @keyframes focus-on {
    0%, 34% { box-shadow: inset 0 0 0 1px var(--dd-zinc-800); }
    44%, 86% { box-shadow: inset 0 0 0 1px rgb(99 102 241 / 0.6); }
    100% { box-shadow: inset 0 0 0 1px var(--dd-zinc-800); }
  }

  /* 3: blocks appear one by one */
  .block-in { animation: block-in 0.45s cubic-bezier(0.2, 0.8, 0.3, 1.2) both; transform-origin: top; }
  @keyframes block-in { from { opacity: 0; transform: scaleY(0.2); } }

  /* 1: the chain's arrows */
  .chain-arrow { display: block; height: 0.7rem; line-height: 0.7rem; font-size: 9px; color: var(--dd-zinc-600); padding-left: 0.6rem; }

  /* 5: bars rise; (Next up rows on slide 1 use .write) */
  .bar { height: 0; animation: bar 0.7s cubic-bezier(0.3, 0.7, 0.3, 1) both; }
  @keyframes bar { to { height: var(--h); } }
  .write { animation: write 0.5s ease-out both; }
  @keyframes write { from { opacity: 0; clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }

  /* Reduce motion: the end state, no loops. */
  .still :global(*) { animation: none !important; }
  .still .fill { width: var(--to); }
  .still .bar { height: var(--h); }
  .still .drag-in { opacity: 1; }
  @media (prefers-reduced-motion: reduce) {
    .qi :global(*) { animation: none !important; }
    .qi .fill { width: var(--to); }
    .qi .bar { height: var(--h); }
    .qi .drag-in { opacity: 1; }
  }
</style>
