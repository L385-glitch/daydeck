<script>
  // "How the layers work": a short animated briefing on the four layers of
  // Quests — area → goal → quest → task — with one example board (the same
  // shape as the Direction tab). Each slide lights up one layer; the rest of
  // the board dims. Opens by itself once, before the first area/goal/quest
  // exists, and from the button next to the Quests tabs. CSS-only animations
  // (plus a ticking clock), all stopped by "reduce motion".
  //   0. Four layers         — the board builds from the top down
  //   1. Area                — a part of life + 5-year vision
  //   2. Goal                — this year / semester, columns in the area
  //   3. Quest               — a push of a few weeks; the card grows with tasks
  //   4. Task                — the only thing you focus on; time counts upward
  //   5. Everything optional — what happens without a goal / area / quest
  let { onDone = null, doneLabel = 'Got it' } = $props();

  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const SLIDES = [
    {
      layer: null,
      title: 'Four layers, from years to today',
      text: 'Quests connect where you want to be in a few years with what you do today. Each layer sits inside the one above: areas hold goals, goals hold quests, quests hold tasks. Here is one example, built from the top.',
    },
    {
      layer: 'area',
      title: '1 · Area: a part of your life',
      text: 'Study, Health, Career — the few things that matter most, side by side. Each gets a vision: where you want to be in five years. Areas rarely change.',
    },
    {
      layer: 'goal',
      title: '2 · Goal: what you want to reach this year',
      text: '“Pass the first year”, “Run a half marathon”. A goal lives in an area and usually has a date. Each goal is a column on the Direction board; when it’s reached, mark it achieved.',
    },
    {
      layer: 'quest',
      title: '3 · Quest: a push of a few weeks',
      text: 'The “Linear Algebra exam” quest serves the goal “Pass the first year”. It has a colour, an end date and, if you like, hours per week. Its card grows with the tasks inside it.',
    },
    {
      layer: 'task',
      title: '4 · Task: what you actually do',
      text: 'Tasks are your normal Daydeck tasks — they show on Today too. You only ever focus on a task: press ▶ and the time you spend counts toward its quest, its goal and its area.',
    },
    {
      layer: null,
      title: 'Every link is optional',
      text: 'A quest without a goal sits right in its area (exams land in Study by themselves). A task without a quest is just a task. Start with one area, or with a single quest — you can link things up later.',
    },
  ];

  let slide = $state(0);
  const layer = $derived(SLIDES[slide].layer);
  // A layer's look on this slide: lit (the one explained), dim (the others) or normal.
  // (On the quest slide its tasks stay normal: the card is shown growing.)
  const look = (l) => (layer == null || (layer === 'quest' && l === 'task') ? '' : layer === l ? 'lit' : 'dim');

  // Slide 4: a ticking focus clock (a still 25:00 with reduced motion).
  let secs = $state(0);
  $effect(() => {
    if (slide !== 4 || reduceMotion) return;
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

  // The example. Delays (ms) make slide 0 build top-down.
  const STUDY = '#22c55e';
  const HEALTH = '#f97316';
  const LA = '#6366f1';
  const STATS = '#0ea5e9';
  const RUN = '#f59e0b';
  const build = (ms) => (slide === 0 ? `animation-delay: ${ms}ms` : '');
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="lb select-none outline-none" class:still={reduceMotion} tabindex="0" role="group" aria-roledescription="slides" aria-label="How the layers work" onkeydown={onKey}>
  <!-- the four layers as a legend; the one this slide is about lights up -->
  <div class="mb-2 flex flex-wrap items-center gap-1 text-[10.5px]">
    {#each [['area', 'Area', 'years'], ['goal', 'Goal', 'this year'], ['quest', 'Quest', 'weeks'], ['task', 'Task', 'today']] as [id, label, span], i (id)}
      {#if i}<span class="text-zinc-600">›</span>{/if}
      <span class="rounded-md px-1.5 py-0.5 ring-1 transition-colors {layer === id ? 'bg-indigo-500/15 text-indigo-200 ring-indigo-500/40' : 'text-zinc-500 ring-zinc-800'}">
        {label} <span class="text-zinc-600">· {span}</span>
      </span>
    {/each}
  </div>

  <div class="relative aspect-[16/10] overflow-hidden rounded-xl bg-zinc-950/70 ring-1 ring-zinc-800">
    {#key slide}
      <div class="board absolute inset-0 flex gap-0 p-[3%] fade-in">
        <!-- Area: Study -->
        <div class="area {look('area')} flex w-[64%] flex-col border-l-2 pl-[2.5%] pr-[2%] pop" style="border-color: {STUDY}; {build(100)}">
          <div class="head flex items-center gap-1 text-[10px] font-semibold text-zinc-100">
            <span>🎓</span>Study
            {#if slide === 4}<span class="plus ml-auto" style="animation-delay: 2300ms">+25 min</span>{/if}
          </div>
          <div class="head text-[7.5px] italic leading-tight text-zinc-400">“In 5 years I do research in ML.”</div>

          <div class="mt-[3%] flex flex-1 gap-[3%]">
            <!-- Goal column -->
            <div class="goal {look('goal')} flex w-[64%] flex-col gap-[4%] rounded-md bg-zinc-900/60 p-[3%] ring-1 ring-zinc-800 pop" style={build(500)}>
              <div class="head flex items-center justify-between text-[8.5px] font-medium text-zinc-100">
                <span>◎ Pass the first year</span>
                {#if slide === 4}<span class="plus" style="animation-delay: 1900ms">+25</span>{:else}<span class="text-[7px] text-zinc-500">by Jul</span>{/if}
              </div>
              <!-- Quest card (grows with its tasks) -->
              <div class="quest {look('quest')} rounded-md bg-zinc-900 ring-1 pop" style="--qc: {LA}; {build(900)}">
                <div class="head flex items-center gap-1 border-b border-zinc-800 px-[5%] py-[3%] text-[8.5px] font-medium text-zinc-100">
                  <span class="h-1.5 w-1.5 rounded-full" style="background: {LA}"></span>🧮 Linear Algebra exam
                  {#if slide === 4}<span class="plus ml-auto" style="animation-delay: 1500ms">+25</span>{:else}<span class="ml-auto text-[6.5px] text-zinc-500">14 Jan</span>{/if}
                </div>
                <div class="flex flex-col gap-[3px] p-[4%]">
                  {#each ['Exercise sheet 7', 'Summarise chapter 4', 'Old exam 2024'] as t, i (t)}
                    {@const running = slide === 4 && i === 0}
                    <div class="task {look('task')} flex items-center gap-1 rounded bg-zinc-800/70 px-1 py-[2px] text-[7.5px] text-zinc-300 {slide === 3 ? 'grow' : 'task-fly'} {running ? 'running' : ''}" style={slide === 0 ? `animation-delay: ${1300 + i * 220}ms` : slide === 3 ? `animation-delay: ${600 + i * 500}ms` : ''}>
                      <span class="h-1.5 w-1.5 shrink-0 rounded-sm ring-1 ring-zinc-500"></span>
                      <span class="min-w-0 flex-1 truncate">{t}</span>
                      {#if running}<span class="tabular-nums text-indigo-200">{clock}</span>{:else}<span class="play text-zinc-500">▶</span>{/if}
                    </div>
                  {/each}
                </div>
              </div>
              <div class="quest {look('quest')} rounded-md bg-zinc-900 ring-1 pop" style="--qc: {STATS}; {build(1100)}">
                <div class="head flex items-center gap-1 px-[5%] py-[3%] text-[8.5px] font-medium text-zinc-100">
                  <span class="h-1.5 w-1.5 rounded-full" style="background: {STATS}"></span>📊 Statistics project
                </div>
                <div class="p-[4%] pt-0">
                  <div class="task {look('task')} task-fly flex items-center gap-1 rounded bg-zinc-800/70 px-1 py-[2px] text-[7.5px] text-zinc-300" style={build(2000)}>
                    <span class="h-1.5 w-1.5 shrink-0 rounded-sm ring-1 ring-zinc-500"></span><span class="flex-1 truncate">Clean the data</span><span class="play text-zinc-500">▶</span>
                  </div>
                </div>
              </div>
            </div>
            <!-- A second goal column (just the head) / where loose quests go -->
            <div class="flex flex-1 flex-col gap-[4%]">
              {#if slide === 5}
                <div class="flex flex-col gap-[4%] rounded-md border border-dashed border-zinc-700 p-[5%] pop" style="animation-delay: 300ms">
                  <div class="text-[7.5px] text-zinc-500">No goal</div>
                  <div class="rounded-md bg-zinc-900 px-[6%] py-[5%] text-[8px] text-zinc-200 ring-1" style="--qc: #a855f7; box-shadow: inset 2px 0 0 #a855f7">🎓 Physics exam</div>
                </div>
              {:else}
                <div class="goal {look('goal')} rounded-md bg-zinc-900/60 p-[5%] ring-1 ring-zinc-800 pop" style={build(700)}>
                  <div class="text-[8px] font-medium text-zinc-100">◎ Get into the ML lab</div>
                  <div class="mt-[4%] text-[6.5px] text-zinc-500">by Sep</div>
                </div>
              {/if}
            </div>
          </div>
        </div>

        <!-- Area: Health -->
        <div class="area {look('area')} flex flex-1 flex-col border-l-2 pl-[3%] pop" style="border-color: {HEALTH}; {build(300)}">
          <div class="head flex items-center gap-1 text-[10px] font-semibold text-zinc-100"><span>💪</span>Health</div>
          <div class="head text-[7.5px] italic leading-tight text-zinc-400">“Fit enough to run a marathon.”</div>
          <div class="goal {look('goal')} mt-[5%] flex flex-col gap-[4%] rounded-md bg-zinc-900/60 p-[5%] ring-1 ring-zinc-800 pop" style={build(700)}>
            <div class="head text-[8.5px] font-medium text-zinc-100">◎ Half marathon</div>
            <div class="quest {look('quest')} rounded-md bg-zinc-900 ring-1 pop" style="--qc: {RUN}; {build(1000)}">
              <div class="head flex items-center gap-1 px-[6%] py-[4%] text-[8px] font-medium text-zinc-100">
                <span class="h-1.5 w-1.5 rounded-full" style="background: {RUN}"></span>Base training
              </div>
              <div class="p-[5%] pt-0">
                <div class="task {look('task')} task-fly flex items-center gap-1 rounded bg-zinc-800/70 px-1 py-[2px] text-[7.5px] text-zinc-300" style={build(1900)}>
                  <span class="h-1.5 w-1.5 shrink-0 rounded-sm ring-1 ring-zinc-500"></span><span class="flex-1 truncate">Run 5 km</span><span class="play text-zinc-500">▶</span>
                </div>
              </div>
            </div>
          </div>
          {#if slide === 5}
            <div class="mt-auto rounded bg-zinc-800/50 px-1 py-[2px] text-[7.5px] text-zinc-400 pop" style="animation-delay: 700ms">☐ Buy milk <span class="text-zinc-600">— just a task</span></div>
          {/if}
        </div>
      </div>
    {/key}
  </div>

  <h3 class="mt-4 text-[15px] font-semibold text-zinc-100">{SLIDES[slide].title}</h3>
  <p class="mt-1 min-h-[4.5rem] text-[13px] leading-relaxed text-zinc-400">{SLIDES[slide].text}</p>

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
    <button type="button" class="btn btn-primary px-4 text-sm" onclick={next}>
      {slide < SLIDES.length - 1 ? 'Next' : doneLabel}
    </button>
  </div>
</div>

<style>
  .fade-in { animation: fade 0.35s ease-out both; }
  .pop { animation: pop 0.4s cubic-bezier(0.2, 0.8, 0.3, 1.2) both; }
  @keyframes fade { from { opacity: 0; } }
  @keyframes pop { from { opacity: 0; scale: 0.9; } }
  .task-fly { animation: task-fly 0.5s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
  @keyframes task-fly { from { opacity: 0; transform: translateX(-10px); } }

  /* quest cards: their colour as a left edge */
  .quest { --tw-ring-color: rgb(63 63 70 / 0.8); box-shadow: inset 2px 0 0 var(--qc); }

  /* one layer lit, the others dimmed */
  .board .dim > .head, .board .dim.task { opacity: 0.35; transition: opacity 0.3s; }
  .board .lit { outline: 1.5px solid rgb(129 140 248 / 0.85); outline-offset: 1px; animation: pop 0.4s ease-out both, lit 2.4s ease-out 0.6s infinite; }
  .board .area.lit { outline: none; background: rgb(99 102 241 / 0.06); border-radius: 6px; }
  .board .area.lit > .head { color: rgb(199 210 254); }
  @keyframes lit {
    0% { box-shadow: 0 0 0 0 rgb(99 102 241 / 0.45); }
    70%, 100% { box-shadow: 0 0 0 6px rgb(99 102 241 / 0); }
  }
  .board .quest.lit { box-shadow: inset 2px 0 0 var(--qc); animation: pop 0.4s ease-out both; }

  /* slide 3: the card grows as tasks drop in */
  .grow { animation: grow 0.45s cubic-bezier(0.2, 0.8, 0.3, 1) both; overflow: hidden; }
  @keyframes grow { from { opacity: 0; max-height: 0; padding-block: 0; } to { max-height: 2em; } }

  /* slide 4: the running task, time floating up the chain */
  .running { outline: 1.5px solid rgb(129 140 248); background: rgb(99 102 241 / 0.18); color: rgb(224 231 255); }
  .plus { font-size: 7px; font-weight: 600; color: rgb(165 180 252); animation: plus 0.6s ease-out both; }
  @keyframes plus { from { opacity: 0; transform: translateY(6px); } }

  .still :global(*) { animation: none !important; }
</style>
