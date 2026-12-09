<script>
  // Where FHNW students copy their timetable link, as four short animated
  // steps on a simplified mock of the student portal's "Mein Stundenplan"
  // page (layout only — no FHNW logo or assets): open Mein Stundenplan →
  // Abonnieren → copy the link → paste it here. Plays on its own until a step
  // is picked; with "reduce motion" nothing moves and all steps are listed.
  // Shown by StudyTimetable for templates with calendarGuide: 'fhnw'.
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const STEPS = [
    { title: 'Open “Mein Stundenplan”', text: 'In the FHNW student portal (Mein Studium), under Studierende in the menu on the left.' },
    { title: 'Click “Abonnieren”', text: 'The black button above the calendar, next to “Heute” and “PDF”.' },
    { title: 'Copy the link', text: 'It’s your personal calendar address. Keep it to yourself — anyone with it can see your timetable.' },
    { title: 'Paste it below', text: 'Daydeck adds it as your timetable and imports your courses from it.' },
  ];
  const STEP_MS = 4200;
  const MENU = ['Meine Anmeldungen', 'Meine Noten', 'Meine Notenausweise', 'Mein Stundenplan', 'Meine Dokumente'];
  const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr'];

  let step = $state(0);
  let auto = $state(!reduceMotion);

  $effect(() => {
    if (!auto) return;
    const id = setInterval(() => (step = (step + 1) % STEPS.length), STEP_MS);
    return () => clearInterval(id);
  });

  function pick(i) {
    auto = false;
    step = i;
  }

  // Cursor path per step (percent of the stage): from → to, then a click.
  const CURSOR = [
    { x0: 60, y0: 70, x1: 14, y1: 57 }, // Mein Stundenplan
    { x0: 30, y0: 80, x1: 49, y1: 33 }, // Abonnieren
    { x0: 49, y0: 36, x1: 86, y1: 55 }, // Kopieren
    null,
  ];
</script>

<div class="fhnw rounded-xl ring-1 ring-zinc-800" class:still={reduceMotion}>
  {#if !reduceMotion}
    <!-- the mock page -->
    <div class="relative h-44 overflow-hidden rounded-t-xl bg-zinc-100 text-zinc-800 select-none" aria-hidden="true">
      {#if step < 3}
        <!-- portal header -->
        <div class="flex h-5 items-center gap-2 bg-[#fde70f] px-2 text-[7.5px] font-medium text-zinc-900">
          <span class="font-bold">n|w</span><span class="opacity-80">Mein Studium / Mein Unterricht</span>
        </div>
        <div class="flex h-[calc(100%-1.25rem)]">
          <!-- menu -->
          <div class="w-[30%] bg-white pt-1.5">
            <div class="mb-1 bg-[#fde70f] px-2 py-0.5 text-[7.5px] font-bold">Studierende</div>
            {#each MENU as m, i (m)}
              <div class="px-2 py-[3px] text-[7px] {i === 3 && step >= 1 ? 'bg-zinc-100 font-semibold' : ''} {i === 3 && step === 0 ? 'hl' : ''}">{m}</div>
            {/each}
          </div>
          <!-- page -->
          <div class="flex-1 bg-white/70 px-2.5 pt-2">
            {#if step === 0}
              <div class="mt-6 text-center text-[7px] text-zinc-400">…</div>
            {:else}
              <div class="fadein text-[10px] font-bold">Mein Stundenplan</div>
              <div class="mt-0.5 h-0.5 w-8 bg-[#fde70f]"></div>
              <div class="mt-2 flex items-center gap-1 text-[6.5px]">
                <span class="rounded-sm px-1 py-0.5 ring-1 ring-zinc-400">‹ 14–20 Dez ›</span>
                <span class="rounded-sm bg-zinc-900 px-1 py-0.5 text-white">Heute</span>
                <span class="rounded-sm bg-zinc-900 px-1 py-0.5 text-white {step === 1 ? 'press' : ''}">Abonnieren</span>
                <span class="rounded-sm bg-zinc-900 px-1 py-0.5 text-white">PDF</span>
              </div>
              <div class="mt-1.5 grid grid-cols-5 gap-px text-center text-[6px] text-zinc-500">
                {#each DAYS as d (d)}<div class="bg-white py-0.5">{d}</div>{/each}
                {#each Array(15) as _, i (i)}<div class="h-3.5 bg-white"></div>{/each}
              </div>
              {#if step === 2}
                <!-- the subscribe dialog -->
                <div class="pop absolute left-[38%] top-[40%] w-[52%] rounded-md bg-white p-2 shadow-xl ring-1 ring-zinc-300" style="animation-delay: 150ms">
                  <div class="text-[7.5px] font-semibold">Kalender abonnieren</div>
                  <div class="mt-1 flex items-center gap-1">
                    <span class="flex-1 truncate rounded-sm bg-zinc-100 px-1 py-0.5 font-mono text-[6px] text-zinc-600">https://…/ical/…/stundenplan.ics</span>
                    <span class="press rounded-sm bg-zinc-900 px-1 py-0.5 text-[6px] text-white" style="--press-delay: 1500ms">Kopieren</span>
                  </div>
                  <div class="copied mt-1 text-[6.5px] text-emerald-600">✓ Link kopiert</div>
                </div>
              {/if}
            {/if}
          </div>
        </div>
        {#key step}
          {#if CURSOR[step]}
            {@const c = CURSOR[step]}
            <svg class="cursor absolute h-4 w-4 drop-shadow" style="--x0: {c.x0}%; --y0: {c.y0}%; --x1: {c.x1}%; --y1: {c.y1}%" viewBox="0 0 16 16">
              <path d="M2 1l11 7-5 1 3 5-2 1-3-5-4 3z" fill="#111" stroke="#fff" stroke-width="1" />
            </svg>
            <span class="ripple absolute h-5 w-5 rounded-full bg-indigo-500/40" style="left: calc({c.x1}% - 0.5rem); top: calc({c.y1}% - 0.5rem)"></span>
          {/if}
        {/key}
      {:else}
        <!-- Daydeck side: paste -->
        <div class="flex h-full items-center justify-center bg-zinc-950/90">
          <div class="w-[80%] space-y-2 rounded-lg bg-zinc-900 p-3 ring-1 ring-zinc-800">
            <div class="text-[9px] font-medium text-zinc-300">Timetable link (ICS)</div>
            <div class="relative overflow-hidden rounded-md bg-zinc-950 px-2 py-1.5 font-mono text-[8px] text-zinc-300 ring-1 ring-indigo-500/50">
              <span class="paste inline-block">https://…/ical/…/stundenplan.ics</span>
            </div>
            <div class="flex justify-end">
              <span class="pop rounded-md bg-indigo-500 px-2 py-1 text-[8px] text-white" style="animation-delay: 1200ms">+ Add timetable</span>
            </div>
            <div class="pop text-[8px] text-emerald-300" style="animation-delay: 2000ms">✓ Study imports your courses</div>
          </div>
        </div>
      {/if}
    </div>
  {/if}

  <ol class="space-y-1 p-2.5" aria-label="How to copy your FHNW timetable link">
    {#each STEPS as s, i (i)}
      {@const on = reduceMotion || i === step}
      <li>
        <button
          type="button"
          class="relative flex w-full gap-2.5 overflow-hidden rounded-lg px-2.5 py-1.5 text-left transition-colors {on ? 'bg-zinc-800/60' : 'hover:bg-zinc-800/30'}"
          aria-current={!reduceMotion && i === step ? 'step' : undefined}
          onclick={() => pick(i)}
        >
          <span class="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold {on ? 'bg-indigo-500 text-white' : 'bg-zinc-800 text-zinc-500'}">{i + 1}</span>
          <span class="min-w-0">
            <span class="block text-[13px] {on ? 'text-zinc-100' : 'text-zinc-400'}">{s.title}</span>
            {#if on}<span class="block text-[11.5px] leading-snug text-zinc-500">{s.text}</span>{/if}
          </span>
          {#if auto && i === step}
            {#key step}<span class="bar absolute bottom-0 left-0 h-0.5 bg-indigo-500/70" style="animation-duration: {STEP_MS}ms"></span>{/key}
          {/if}
        </button>
      </li>
    {/each}
  </ol>
</div>

<style>
  .cursor {
    animation: move 1.1s cubic-bezier(0.4, 0, 0.2, 1) 250ms both;
  }
  @keyframes move {
    from { left: var(--x0); top: var(--y0); }
    to { left: var(--x1); top: var(--y1); }
  }
  .ripple {
    opacity: 0;
    animation: ripple 0.6s ease-out 1.45s both;
  }
  @keyframes ripple {
    from { opacity: 0.9; scale: 0.3; }
    to { opacity: 0; scale: 1.6; }
  }
  .hl {
    animation: hl 0.5s ease-out 1.4s both;
  }
  @keyframes hl {
    to { background: rgb(244 244 245); font-weight: 600; }
  }
  .press {
    animation: press 0.3s ease-in-out var(--press-delay, 1.4s) both;
  }
  @keyframes press {
    50% { scale: 0.9; background: #3f3f46; }
  }
  .copied {
    animation: fade 0.3s ease-out 1.9s both;
  }
  .fadein {
    animation: fade 0.3s ease-out both;
  }
  @keyframes fade {
    from { opacity: 0; }
  }
  .pop {
    animation: pop 0.35s cubic-bezier(0.2, 0.8, 0.3, 1.2) both;
  }
  @keyframes pop {
    from { opacity: 0; scale: 0.85; }
  }
  .paste {
    animation: paste 0.5s ease-out 0.5s both;
  }
  @keyframes paste {
    from { opacity: 0; translate: 0 -10px; }
  }
  .bar {
    width: 100%;
    animation-name: bar;
    animation-timing-function: linear;
    animation-fill-mode: both;
    transform-origin: left;
  }
  @keyframes bar {
    from { transform: scaleX(0); }
  }
  .still :global(*) {
    animation: none !important;
  }
</style>
