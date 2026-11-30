<script>
  // Getting-started tour after the first-launch screen (and Settings → Quick
  // tour): a small card in the corner — not a blocking dialog, so you can try
  // things while it's open — with a short animation per step, and a ring
  // around the real button or sidebar it talks about.
  //   1. Make Today yours        — Edit, move, resize, add widgets
  //   2. Put your sections in order — drag in the sidebar / More → Edit tabs
  //   3. Done                    — where to find this again
  import Icon from './Icon.svelte';
  import { endTour } from '../lib/tour.svelte.js';
  import { PHONE_MAX } from '../lib/util.js';

  let { page = '' } = $props();

  const phone = typeof window !== 'undefined' && window.innerWidth <= PHONE_MAX;
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const STEPS = [
    {
      id: 'today',
      title: 'Make Today yours',
      text: phone
        ? 'Tap Edit at the top of Today. Then drag a widget by its grip to move it, drag its edge to resize it, and tap widgets in the list to add or remove them. Tap Done when it looks right.'
        : 'Click Edit at the top right of Today. Then drag a widget by its grip to move it, drag its right or bottom edge to resize it, and click widgets in the list to add or remove them. Done saves it.',
      target: '[data-tour="today-edit"]',
      page: 'today',
    },
    {
      id: 'nav',
      title: 'Put your sections in order',
      text: phone
        ? 'Tap More, then Edit tabs. The first four sections become the tab bar at the bottom; move the others up or down with the arrows.'
        : 'Drag a section in the sidebar up or down — the order is kept on this device. Sections you switch off in Settings disappear but keep their place.',
      target: phone ? '[data-tour="more"]' : '[data-tour="nav"]',
    },
    {
      id: 'done',
      title: 'You’re set',
      text: 'Sections are switched on and off in Settings. There you can also replay this tour and How Daydeck works — including the Quests tour.',
    },
  ];

  let step = $state(0);
  const cur = $derived(STEPS[step]);

  // ---- the ring around the real thing ----
  let ring = $state(null); // { top, left, width, height }
  $effect(() => {
    const sel = cur.target;
    if (!sel) {
      ring = null;
      return;
    }
    let raf;
    const find = () => {
      const el = [...document.querySelectorAll(sel)].find((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (el) {
        const r = el.getBoundingClientRect();
        const pad = 6;
        const next = { top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
        if (!ring || Object.keys(next).some((k) => Math.abs(next[k] - ring[k]) > 0.5)) ring = next;
      } else if (ring) ring = null;
      raf = requestAnimationFrame(find);
    };
    find();
    return () => cancelAnimationFrame(raf);
  });

  const needsPage = $derived(cur.page && cur.page !== page);

  function next() {
    if (step < STEPS.length - 1) step++;
    else endTour();
  }
</script>

{#if ring}
  <div
    class="tour-ring pointer-events-none fixed z-[60] rounded-xl ring-2 ring-indigo-400"
    class:still={reduceMotion}
    style="top: {ring.top}px; left: {ring.left}px; width: {ring.width}px; height: {ring.height}px"
    aria-hidden="true"
  ></div>
{/if}

<div
  class="tour fixed z-[60] w-auto rounded-2xl bg-zinc-900 p-4 shadow-2xl shadow-black/60 ring-1 ring-zinc-700 {phone ? 'inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+5.5rem)]' : 'bottom-6 right-6 w-[22rem]'}"
  class:still={reduceMotion}
  role="dialog"
  aria-label="Quick tour"
>
  <div class="flex items-center justify-between">
    <span class="text-[11px] font-medium uppercase tracking-wider text-indigo-300">Quick tour · {step + 1} / {STEPS.length}</span>
    <button type="button" class="btn btn-ghost -mr-2 !p-1.5" aria-label="Close the tour" onclick={endTour}><Icon name="x" cls="w-4 h-4" /></button>
  </div>

  <!-- the animation for this step -->
  <div class="relative mt-2 h-32 overflow-hidden rounded-xl bg-zinc-950/70 ring-1 ring-zinc-800">
    {#key step}
      {#if cur.id === 'today'}
        <div class="absolute inset-0 p-2.5 fade-in">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-semibold text-zinc-300">Good morning.</span>
            <span class="edit-btn flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] text-zinc-300 ring-1 ring-zinc-700"><Icon name="edit" cls="w-2.5 h-2.5" /> Edit</span>
          </div>
          <div class="relative mt-2 h-[70%]">
            <!-- widget A and B swap places; C gets wider; D is added -->
            <div class="w-a absolute left-0 top-0 h-[46%] w-[48%] rounded-md bg-indigo-500/25 ring-1 ring-indigo-500/50">
              <span class="grip absolute left-1 top-1 text-[8px] text-indigo-200">⠿</span><span class="ml-4 text-[8.5px] text-indigo-100">Schedule</span>
            </div>
            <div class="w-b absolute left-[52%] top-0 h-[46%] w-[48%] rounded-md bg-zinc-800 ring-1 ring-zinc-700">
              <span class="ml-1.5 text-[8.5px] text-zinc-300">Tasks</span>
            </div>
            <div class="w-c absolute left-0 top-[54%] h-[46%] w-[32%] rounded-md bg-zinc-800 ring-1 ring-zinc-700">
              <span class="ml-1.5 text-[8.5px] text-zinc-300">Routines</span>
              <span class="edge absolute inset-y-1 right-0 w-1 rounded-full bg-indigo-400"></span>
            </div>
            <div class="w-d absolute right-0 top-[54%] h-[46%] w-[30%] rounded-md bg-emerald-500/20 ring-1 ring-emerald-500/50">
              <span class="ml-1.5 text-[8.5px] text-emerald-100">+ Notes</span>
            </div>
          </div>
        </div>
      {:else if cur.id === 'nav'}
        <div class="absolute inset-0 flex fade-in">
          <div class="relative w-[46%] border-r border-zinc-800 bg-zinc-950 px-2 py-2">
            {#each [['today', 'Today'], ['calendar', 'Calendar'], ['tasks', 'Tasks'], ['quests', 'Quests'], ['study', 'Study']] as [icon, label], i (label)}
              <div
                class="nav-item absolute inset-x-2 flex h-[18px] items-center gap-1.5 rounded-md px-1.5 text-[9px] {icon === 'quests' ? 'lifted bg-zinc-800 text-zinc-100' : 'text-zinc-400'} {icon === 'calendar' || icon === 'tasks' ? 'shift' : ''}"
                style="top: {8 + i * 22}px"
              >
                <Icon name={icon} cls="w-3 h-3 shrink-0" />{label}
                {#if icon === 'quests'}<span class="ml-auto text-[8px] text-zinc-500">⠿</span>{/if}
              </div>
            {/each}
          </div>
          <div class="flex flex-1 flex-col items-center justify-center gap-1 px-2 text-center">
            <span class="arrow text-indigo-300"><Icon name="chevronUp" cls="w-4 h-4" /></span>
            <span class="text-[9.5px] leading-tight text-zinc-400">{phone ? 'More → Edit tabs' : 'Drag to reorder'}</span>
          </div>
        </div>
      {:else}
        <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 fade-in">
          <span class="pop grid h-10 w-10 place-items-center rounded-full bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"><Icon name="check" cls="w-5 h-5" /></span>
          <span class="flex items-center gap-1.5 text-[10px] text-zinc-400 pop" style="animation-delay: 250ms"><Icon name="gear" cls="w-3 h-3" /> Settings → Quick tour · How Daydeck works</span>
          {#if !phone}<span class="text-[10px] text-zinc-500 pop" style="animation-delay: 400ms">Press <kbd class="rounded bg-zinc-800 px-1 font-mono text-zinc-300">?</kbd> for keyboard shortcuts</span>{/if}
        </div>
      {/if}
    {/key}
  </div>

  <h3 class="mt-3 text-[15px] font-semibold text-zinc-100">{cur.title}</h3>
  <p class="mt-1 text-[13px] leading-5 text-zinc-400">{cur.text}</p>

  <div class="mt-3 flex items-center gap-2">
    <div class="flex flex-1 gap-1.5">
      {#each STEPS as s, i (s.id)}
        <span class="h-1.5 rounded-full {i === step ? 'w-5 bg-indigo-400' : 'w-1.5 bg-zinc-700'}"></span>
      {/each}
    </div>
    {#if needsPage}
      <a href="#/{cur.page}" class="btn btn-ghost ring-1 ring-zinc-700 text-xs">Open Today</a>
    {/if}
    {#if step > 0}
      <button type="button" class="btn btn-ghost text-xs" onclick={() => step--}>Back</button>
    {/if}
    <button type="button" class="btn btn-primary px-4 text-sm" onclick={next}>{step < STEPS.length - 1 ? 'Next' : 'Done'}</button>
  </div>
</div>

<style>
  /* Only a slide, no fade from invisible: the card must be readable even if
     the animation never runs or never finishes (seen on an iPhone home-screen
     app, where Settings → Quick tour then showed nothing). */
  .tour { animation: rise 0.35s cubic-bezier(0.2, 0.8, 0.3, 1); }
  @keyframes rise { from { transform: translateY(12px); } }
  .tour-ring { animation: ring-pulse 1.6s ease-out infinite; }
  @keyframes ring-pulse {
    0% { box-shadow: 0 0 0 0 rgb(129 140 248 / 0.5); }
    70%, 100% { box-shadow: 0 0 0 10px rgb(129 140 248 / 0); }
  }
  .fade-in { animation: fade 0.3s ease-out both; }
  @keyframes fade { from { opacity: 0; } }
  .pop { animation: pop 0.4s cubic-bezier(0.2, 0.8, 0.3, 1.2) both; }
  @keyframes pop { from { opacity: 0; scale: 0.85; } }

  /* Step 1: Edit glows, A and B swap, C stretches, D pops in — on a 6 s loop. */
  .edit-btn { animation: edit 6s ease-in-out infinite; }
  @keyframes edit {
    0%, 4% { background: transparent; }
    8%, 92% { background: rgb(99 102 241 / 0.2); color: #c7d2fe; }
    100% { background: transparent; }
  }
  .w-a { animation: swap-a 6s ease-in-out infinite; z-index: 2; }
  .w-b { animation: swap-b 6s ease-in-out infinite; }
  @keyframes swap-a {
    0%, 14% { transform: translateX(0); box-shadow: none; }
    18% { box-shadow: 0 8px 20px rgb(0 0 0 / 0.5); }
    32%, 92% { transform: translateX(108%); box-shadow: none; }
    100% { transform: translateX(0); }
  }
  @keyframes swap-b {
    0%, 18% { transform: translateX(0); }
    32%, 92% { transform: translateX(-108%); }
    100% { transform: translateX(0); }
  }
  .w-c { animation: grow 6s ease-in-out infinite; }
  @keyframes grow {
    0%, 40% { width: 32%; }
    56%, 92% { width: 66%; }
    100% { width: 32%; }
  }
  .edge { animation: edge 6s ease-in-out infinite; }
  @keyframes edge {
    0%, 36% { opacity: 0; }
    40%, 58% { opacity: 1; }
    62%, 100% { opacity: 0; }
  }
  .w-d { animation: add 6s ease-in-out infinite; }
  @keyframes add {
    0%, 62% { opacity: 0; transform: scale(0.7); }
    70%, 92% { opacity: 1; transform: scale(1); }
    100% { opacity: 0; }
  }

  /* Step 2: Quests is lifted and dragged above Calendar and Tasks. */
  .lifted { animation: lift 4s ease-in-out infinite; z-index: 2; }
  @keyframes lift {
    0%, 12% { transform: translateY(0); box-shadow: none; }
    18% { box-shadow: 0 6px 16px rgb(0 0 0 / 0.6); }
    46%, 86% { transform: translateY(-44px); box-shadow: none; }
    100% { transform: translateY(0); }
  }
  .shift { animation: shift 4s ease-in-out infinite; }
  @keyframes shift {
    0%, 22% { transform: translateY(0); }
    42%, 86% { transform: translateY(22px); }
    100% { transform: translateY(0); }
  }
  .arrow { display: inline-block; animation: nudge 1.2s ease-in-out infinite; }
  @keyframes nudge { 50% { transform: translateY(-3px); } }

  .still, .still :global(*) { animation: none !important; }
  @media (prefers-reduced-motion: reduce) {
    .tour, .tour :global(*), .tour-ring { animation: none !important; }
  }
</style>
