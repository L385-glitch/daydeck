<script>
  // "How Study works": a short animated briefing. Opens by itself the first
  // time Study is opened on a device, and from the ? button next to Study's
  // settings. With Quests on, a last slide shows how an exam becomes a quest.
  //   0. One place         — courses with tasks, deadlines, exams, grades
  //   1. From the timetable — Calendar accounts → "Study" on the university calendar
  //   2. Exams & deadlines  — on a course or the Study widget; Coming up, Today, calendar
  //   3. Grades & progress  — grade, average, credits, planner
  //   4. (Quests on) Exams become quests — "Make it a quest" → goal + learn task → ▶
  // CSS-only animations, stopped by "reduce motion".
  import { isEnabled } from '../modules/state.svelte.js';

  let { onDone = null, doneLabel = 'Got it' } = $props();

  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const questsOn = isEnabled('quests');

  const SLIDES = [
    {
      id: 'place',
      title: 'Your studies in one place',
      text: 'Every course with its tasks, deadlines, exams and grade. Overview shows what’s coming up; Courses, Grades and Planner go into the details.',
    },
    {
      id: 'import',
      title: 'Courses come from your timetable',
      text: 'Add your university timetable as a calendar, then press “Study” next to it (Calendar → Calendar accounts). Study turns its lectures into courses. No timetable? Add courses by hand.',
    },
    {
      id: 'items',
      title: 'Exams, deadlines and tasks',
      text: 'Open a course and add what’s due — or use the Study widget on Today. Everything with a date shows in “Coming up”, on Today and in your calendar, with the days left.',
    },
    {
      id: 'grades',
      title: 'Grades and progress',
      text: 'Enter a grade when a course is done: Study keeps your average and credits up to date, and the Planner lays out your semesters.',
    },
    ...(questsOn
      ? [
          {
            id: 'quests',
            title: 'Exams become quests',
            text: 'In Quests, your upcoming exams wait under “Exams to plan” (Direction) and on the Quests tab. “Make it a quest” — it ends on the exam day, joins the goal “Pass all exams this semester” and starts with a “Learn the course” task: press ▶ and you’re studying.',
          },
        ]
      : []),
  ];

  let slide = $state(0);
  const cur = $derived(SLIDES[slide]);
  function next() {
    if (slide < SLIDES.length - 1) slide++;
    else onDone?.();
  }
  function onKey(e) {
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft' && slide > 0) slide--;
  }
  const COURSES = [
    ['Linear Algebra', '#6366f1'],
    ['Statistics I', '#0ea5e9'],
    ['Programming', '#10b981'],
  ];
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="sb select-none outline-none" class:still={reduceMotion} tabindex="0" role="group" aria-roledescription="slides" aria-label="How Study works" onkeydown={onKey}>
  <div class="relative aspect-[16/10] overflow-hidden rounded-xl bg-zinc-950/70 ring-1 ring-zinc-800">
    {#key slide}
      <div class="absolute inset-0 p-[4%] fade-in">
        {#if cur.id === 'place'}
          <div class="flex h-full flex-col gap-[3%]">
            <div class="flex gap-1 self-start rounded-md bg-zinc-900 p-0.5 ring-1 ring-zinc-800">
              {#each ['Overview', 'Courses', 'Grades', 'Planner'] as t, i (t)}
                <span class="tab rounded px-1.5 py-0.5 text-[7.5px] {i === 0 ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500'}" style="animation-delay: {i * 120}ms">{t}</span>
              {/each}
            </div>
            <div class="grid flex-1 grid-cols-3 gap-[3%]">
              {#each COURSES as [n, c], i (n)}
                <div class="pop flex flex-col gap-[6%] rounded-lg bg-zinc-900 p-[6%] ring-1 ring-zinc-800" style="animation-delay: {300 + i * 200}ms; box-shadow: inset 0 2px 0 {c}">
                  <div class="text-[8.5px] font-semibold text-zinc-100">{n}</div>
                  {#each [['Exercise sheet 7', 'Task'], ['Project report', 'Deadline'], ['Exam', 'Exam']].slice(0, 3 - (i === 2 ? 1 : 0)) as [t, k], j (t)}
                    <div class="slide-in flex items-center gap-1 rounded bg-zinc-800/70 px-1 py-[3px] text-[7px] text-zinc-300" style="animation-delay: {700 + i * 200 + j * 120}ms">
                      <span class="min-w-0 flex-1 truncate">{t}</span>
                      <span class="rounded px-0.5 text-[6px] {k === 'Exam' ? 'bg-amber-500/15 text-amber-300' : k === 'Deadline' ? 'bg-rose-500/15 text-rose-300' : 'text-zinc-500'}">{k}</span>
                    </div>
                  {/each}
                  <div class="mt-auto text-[7px] text-zinc-500">{i === 0 ? 'Grade 5.0' : i === 1 ? 'running' : 'Grade 5.5'}</div>
                </div>
              {/each}
            </div>
          </div>
        {:else if cur.id === 'import'}
          <!-- the calendar row's Study button → courses appear -->
          <div class="flex h-full gap-[4%]">
            <div class="flex w-[48%] flex-col gap-[4%] self-center rounded-lg bg-zinc-900 p-[4%] ring-1 ring-zinc-700">
              <div class="text-[8px] font-semibold text-zinc-200">Calendar accounts · Calendars</div>
              {#each [['Personal', '#6366f1', false], ['Uni timetable', '#22c55e', true]] as [n, c, uni] (n)}
                <div class="flex items-center gap-1.5 rounded bg-zinc-800/60 px-1.5 py-1">
                  <span class="h-2.5 w-2.5 rounded-full" style="background: {c}"></span>
                  <span class="flex-1 text-[8px] text-zinc-200">{n}</span>
                  <span class="rounded px-1 py-0.5 text-[7px] {uni ? 'study-on' : 'text-zinc-500 ring-1 ring-zinc-700'}">📖 Study</span>
                </div>
              {/each}
              <div class="ok text-[7px] text-indigo-300" style="animation-delay: 1300ms">Study imports your courses from “Uni timetable”</div>
            </div>
            <div class="flex flex-1 flex-col justify-center gap-[5%]">
              <div class="text-[8px] font-semibold text-zinc-300">Study → Courses</div>
              {#each COURSES as [n, c], i (n)}
                <div class="fly flex items-center gap-1.5 rounded-md bg-zinc-900 px-2 py-1.5 ring-1 ring-zinc-800" style="animation-delay: {1600 + i * 250}ms">
                  <span class="h-2 w-2 rounded-full" style="background: {c}"></span><span class="text-[8.5px] text-zinc-100">{n}</span>
                </div>
              {/each}
            </div>
          </div>
        {:else if cur.id === 'items'}
          <div class="flex h-full gap-[4%]">
            <div class="flex w-[52%] flex-col gap-[4%] rounded-lg bg-zinc-900 p-[4%] ring-1 ring-zinc-800" style="box-shadow: inset 0 2px 0 #6366f1">
              <div class="text-[9px] font-semibold text-zinc-100">Linear Algebra</div>
              {#each [['Exercise sheet 7', 'Task', 'Fri'], ['Project report', 'Deadline', '12 Dec'], ['Exam', 'Exam', '20 Jan']] as [t, k, d], i (t)}
                <div class="slide-in flex items-center gap-1 rounded bg-zinc-800/70 px-1.5 py-1 text-[7.5px] text-zinc-200" style="animation-delay: {200 + i * 300}ms">
                  <span class="flex-1">{t}</span>
                  <span class="rounded px-1 text-[6.5px] {k === 'Exam' ? 'bg-amber-500/15 text-amber-300' : k === 'Deadline' ? 'bg-rose-500/15 text-rose-300' : 'text-zinc-500'}">{k}</span>
                  <span class="text-[6.5px] text-zinc-500">{d}</span>
                </div>
              {/each}
              <div class="mt-auto rounded border border-dashed border-zinc-700 px-1.5 py-1 text-[7.5px] text-zinc-500">+ Add a task, deadline or exam</div>
            </div>
            <div class="flex flex-1 flex-col gap-[4%]">
              {#each [['Coming up', 'Exam · Linear Algebra', 'in 48 days'], ['Today', 'Exercise sheet 7', 'due Fri'], ['Calendar', 'Exam 09:00–11:00', '20 Jan']] as [where, what, when], i (where)}
                <div class="pop rounded-md bg-zinc-900 px-2 py-1.5 ring-1 ring-zinc-800" style="animation-delay: {1200 + i * 300}ms">
                  <div class="text-[6.5px] font-semibold uppercase tracking-wider text-zinc-500">{where}</div>
                  <div class="flex items-center text-[8px] text-zinc-200"><span class="flex-1">{what}</span><span class="text-[7px] text-amber-300/90">{when}</span></div>
                </div>
              {/each}
            </div>
          </div>
        {:else if cur.id === 'grades'}
          <div class="flex h-full gap-[4%]">
            <div class="flex w-[55%] flex-col justify-center gap-[5%]">
              {#each [['Linear Algebra', 5.0], ['Programming', 5.5], ['Statistics I', 4.5]] as [n, g], i (n)}
                <div class="flex items-center gap-1.5 text-[8px] text-zinc-200">
                  <span class="w-[42%] truncate">{n}</span>
                  <div class="h-2 flex-1 overflow-hidden rounded-full bg-zinc-800"><div class="bar h-full rounded-full bg-emerald-500/80" style="--w: {((g - 1) / 5) * 100}%; animation-delay: {300 + i * 250}ms"></div></div>
                  <span class="w-5 text-right tabular-nums text-zinc-300">{g.toFixed(1)}</span>
                </div>
              {/each}
            </div>
            <div class="flex flex-1 flex-col justify-center gap-[6%]">
              <div class="pop rounded-lg bg-zinc-900 p-[6%] text-center ring-1 ring-zinc-800" style="animation-delay: 1200ms"><div class="text-[7px] uppercase tracking-wider text-zinc-500">Average</div><div class="text-[16px] font-semibold tabular-nums text-zinc-100">5.0</div></div>
              <div class="pop rounded-lg bg-zinc-900 p-[6%] text-center ring-1 ring-zinc-800" style="animation-delay: 1450ms"><div class="text-[7px] uppercase tracking-wider text-zinc-500">Credits</div><div class="text-[16px] font-semibold tabular-nums text-zinc-100">18 <span class="text-[8px] text-zinc-500">/ 180</span></div></div>
            </div>
          </div>
        {:else}
          <!-- exam → quest under the semester goal, with the learn task and ▶ -->
          <div class="flex h-full items-center gap-[4%]">
            <div class="pop flex w-[34%] flex-col gap-[6%] rounded-lg border border-dashed border-zinc-600 p-[5%]" style="animation-delay: 100ms">
              <div class="text-[7px] font-semibold uppercase tracking-wider text-zinc-500">Exams to plan</div>
              <div class="text-[8.5px] text-zinc-100">🎓 Exam (Linear Algebra)</div>
              <div class="text-[7px] text-zinc-500">in 48 days</div>
              <div class="press rounded bg-indigo-500/20 px-1.5 py-1 text-center text-[7.5px] text-indigo-200 ring-1 ring-indigo-500/40" style="animation-delay: 900ms">✨ Make it a quest</div>
            </div>
            <div class="arrow text-[14px] text-zinc-500" style="animation-delay: 1200ms">→</div>
            <div class="fly flex flex-1 flex-col gap-[4%] rounded-lg bg-zinc-900/60 p-[3%] ring-1 ring-zinc-800" style="animation-delay: 1400ms">
              <div class="text-[6.5px] font-semibold uppercase tracking-wider text-zinc-500">Goal</div>
              <div class="text-[8.5px] font-semibold text-zinc-100">◎ Pass all exams this semester</div>
              <div class="rounded-md bg-zinc-900 p-[4%] ring-1 ring-zinc-800" style="box-shadow: inset 2px 0 0 #6366f1">
                <div class="text-[6.5px] font-semibold uppercase tracking-wider text-zinc-500">Quest · ends 20 Jan</div>
                <div class="text-[8.5px] font-semibold text-zinc-100">Linear Algebra exam</div>
                <div class="run mt-1 flex items-center gap-1 rounded bg-zinc-800/80 px-1.5 py-1 text-[7.5px] text-zinc-200" style="animation-delay: 2300ms">
                  <span class="h-1.5 w-1.5 rounded-sm ring-1 ring-zinc-500"></span><span class="flex-1">Learn the course (Linear Algebra)</span><span class="play text-indigo-300">▶</span>
                </div>
              </div>
            </div>
          </div>
        {/if}
      </div>
    {/key}
  </div>

  <h3 class="mt-4 text-[15px] font-semibold text-zinc-100">{cur.title}</h3>
  <p class="mt-1 min-h-[4.5rem] text-[13px] leading-relaxed text-zinc-400">{cur.text}</p>

  <div class="mt-3 flex items-center gap-3">
    <div class="flex flex-1 gap-1.5">
      {#each SLIDES as s, i (s.id)}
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
    <button type="button" class="btn btn-primary px-4 text-sm" onclick={next}>{slide < SLIDES.length - 1 ? 'Next' : doneLabel}</button>
  </div>
</div>

<style>
  .fade-in { animation: fade 0.35s ease-out both; }
  .pop { animation: pop 0.45s cubic-bezier(0.2, 0.8, 0.3, 1.2) both; }
  .slide-in { animation: slide-in 0.45s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
  .tab { animation: fade 0.3s ease-out both; }
  .ok { animation: fade 0.4s ease-out both; }
  @keyframes fade { from { opacity: 0; } }
  @keyframes pop { from { opacity: 0; scale: 0.92; } }
  @keyframes slide-in { from { opacity: 0; transform: translateX(-8px); } }

  /* the Study button switches on */
  .study-on { animation: study-on 0.5s ease-out 0.7s both; color: rgb(199 210 254); }
  @keyframes study-on {
    from { background: transparent; box-shadow: 0 0 0 1px rgb(63 63 70); color: rgb(113 113 122); }
    to { background: rgb(99 102 241 / 0.2); box-shadow: 0 0 0 1px rgb(129 140 248 / 0.7), 0 0 10px rgb(99 102 241 / 0.4); color: rgb(199 210 254); }
  }
  /* courses fly into Study */
  .fly { animation: fly 0.55s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
  @keyframes fly { from { opacity: 0; transform: translateX(-24px) scale(0.95); } }
  /* grade bars fill */
  .bar { width: var(--w); animation: bar 0.8s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
  @keyframes bar { from { width: 0; } }
  /* exam → quest */
  .press { animation: press 0.4s ease-out both; }
  @keyframes press {
    0% { transform: scale(1); }
    50% { transform: scale(0.92); filter: brightness(1.4); }
    100% { transform: scale(1); }
  }
  .arrow { animation: fade 0.4s ease-out both; }
  .run { animation: fade 0.4s ease-out both, run 1.8s ease-in-out 2.8s infinite; }
  @keyframes run {
    0%, 100% { box-shadow: 0 0 0 1px rgb(99 102 241 / 0.6); }
    50% { box-shadow: 0 0 0 1px rgb(129 140 248), 0 0 10px rgb(99 102 241 / 0.5); }
  }

  .still :global(*) { animation: none !important; }
</style>
