<script>
  // Getting-started tour after the first-launch screen (and Settings → Quick
  // tour): a small card in the corner — not a blocking dialog, so you can try
  // things while it's open — with a short animation per step, and a ring
  // around the real button or sidebar it talks about.
  //   1. Arrange your Today page — Edit, then move, resize, add widgets
  //   2. Put your sections in order — drag in the sidebar / More → Edit tabs
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import { endTour } from '../lib/tour.svelte.js';
  import { PHONE_MAX } from '../lib/util.js';

  let { page = '' } = $props();

  const phone = typeof window !== 'undefined' && window.innerWidth <= PHONE_MAX;
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const STEPS = [
    {
      id: 'today',
      title: tr('Arrange your Today page'),
      text: phone
        ? tr('Tap Edit, then drag widgets to move them or drag an edge to resize them. You can add more from the list.')
        : tr('Click Edit, then drag widgets to move them or drag an edge to resize them. You can add more from the list.'),
      target: '[data-tour="today-edit"]',
      page: 'today',
    },
    {
      id: 'nav',
      title: tr('Put your sections in order'),
      text: phone
        ? tr('Tap More, then Edit tabs. The first four sections are the tabs at the bottom.')
        : tr('Drag a section in the sidebar up or down.'),
      target: phone ? '[data-tour="more"]' : '[data-tour="nav"]',
      note: tr('You can replay this tour in Settings.'),
    },
  ];

  // What the picture of step 1 is showing right now (9 s loop, see the CSS).
  const ACTIONS = [tr('Move'), tr('Resize'), tr('Add')];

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
  class="tour fixed z-[60] rounded-2xl bg-zinc-900 p-4 shadow-2xl shadow-black/60 ring-1 ring-zinc-700 {phone ? 'inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+5.5rem)]' : 'bottom-6 right-6 w-[22rem]'}"
  class:still={reduceMotion}
  role="dialog"
  aria-label={tr('Quick tour')}
>
  <div class="flex items-center justify-between">
    <span class="text-xs font-medium text-indigo-300">{tr('Quick tour, {n} of {n2}', { n: step + 1, n2: STEPS.length })}</span>
    <button type="button" class="btn btn-ghost -mr-2 !p-1.5" aria-label={tr('Close the tour')} onclick={endTour}><Icon name="x" cls="w-4 h-4" /></button>
  </div>

  <!-- the animation for this step -->
  <div class="relative mt-2 h-32 overflow-hidden rounded-xl bg-zinc-950/70 ring-1 ring-zinc-800">
    {#key step}
      {#if cur.id === 'today'}
        <div class="absolute inset-0 flex flex-col gap-2 p-3 fade-in" aria-hidden="true">
          <div class="relative h-5 text-xs font-medium text-indigo-200">
            {#each ACTIONS as a, i (a)}<span class="act absolute left-0 top-0" style="animation-delay: {i * 3}s">{a}</span>{/each}
            <span class="absolute right-0 top-0 flex items-center gap-1 text-zinc-300"><Icon name="edit" cls="w-3 h-3" /> {tr('Edit')}</span>
          </div>
          <div class="relative flex-1 text-xs">
            <div class="w-a absolute left-0 top-0 grid h-[45%] w-[48%] place-items-center rounded-lg bg-indigo-500 text-white">{tr('Schedule')}</div>
            <div class="w-b absolute left-[52%] top-0 grid h-[45%] w-[48%] place-items-center rounded-lg bg-zinc-800 text-zinc-300">{tr('Tasks')}</div>
            <div class="w-c absolute left-0 top-[55%] grid h-[45%] place-items-center rounded-lg bg-zinc-800 text-zinc-300">{tr('Routines')}<span class="edge absolute inset-y-1.5 right-1 w-1 rounded-full bg-indigo-400"></span></div>
            <div class="w-d absolute right-0 top-[55%] grid h-[45%] w-[32%] place-items-center rounded-lg bg-emerald-500/25 text-emerald-200">{tr('Notes')}</div>
          </div>
        </div>
      {:else}
        <div class="absolute inset-0 grid place-items-center fade-in" aria-hidden="true">
          <div class="relative h-[104px] w-40">
            {#each [['calendar', tr('Calendar')], ['tasks', tr('Tasks')], ['study', tr('Study')]] as [icon, label], i (label)}
              <div
                class="absolute inset-x-0 flex h-8 items-center gap-2 rounded-lg px-2.5 text-xs {icon === 'study' ? 'lifted bg-indigo-500 text-white' : 'shift bg-zinc-800 text-zinc-300'}"
                style="top: {i * 36}px"
              >
                <Icon name={icon} cls="w-4 h-4 shrink-0" /><span class="flex-1">{label}</span><Icon name="grip" cls="w-3.5 h-3.5 opacity-60" />
              </div>
            {/each}
          </div>
        </div>
      {/if}
    {/key}
  </div>

  <div class="min-h-[5.75rem]" aria-live="polite">
    <h3 class="mt-3 text-base font-semibold text-zinc-100">{cur.title}</h3>
    <p class="mt-1 text-sm leading-5 text-zinc-400">{cur.text}{#if cur.note}<span class="mt-1 block text-xs">{cur.note}</span>{/if}</p>
  </div>

  <div class="mt-3 flex items-center gap-2">
    <div class="flex flex-1 gap-1.5">
      {#each STEPS as s, i (s.id)}
        <span class="h-1.5 rounded-full {i === step ? 'w-5 bg-indigo-400' : 'w-1.5 bg-zinc-700'}"></span>
      {/each}
    </div>
    {#if needsPage}
      <a href="#/{cur.page}" class="btn btn-ghost ring-1 ring-zinc-700 text-xs">{tr('Open Today')}</a>
    {/if}
    {#if step > 0}
      <button type="button" class="btn btn-ghost text-xs" onclick={() => step--}>{tr('Back')}</button>
    {/if}
    <button type="button" class="btn btn-primary px-4 text-sm" onclick={next}>{step < STEPS.length - 1 ? tr('Next') : tr('Done')}</button>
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

  /* Step 1, a 9 s loop with one action at a time: 0–3 s Schedule moves to the
     right, 3–6 s Routines gets wider, 6–9 s Notes is added. */
  .act { opacity: 0; animation: act 9s linear infinite; }
  @keyframes act {
    0%, 32% { opacity: 1; }
    33.3%, 100% { opacity: 0; }
  }
  .w-a { animation: swap-a 9s ease-in-out infinite; z-index: 2; }
  .w-b { animation: swap-b 9s ease-in-out infinite; }
  @keyframes swap-a {
    0%, 8% { transform: none; }
    11% { transform: scale(1.04); box-shadow: 0 8px 20px rgb(0 0 0 / 0.5); }
    22%, 97% { transform: translateX(108.4%); box-shadow: none; }
    100% { transform: none; }
  }
  @keyframes swap-b {
    0%, 11% { transform: none; }
    22%, 97% { transform: translateX(-108.4%); }
    100% { transform: none; }
  }
  .w-c { width: 64%; animation: grow 9s ease-in-out infinite; }
  @keyframes grow {
    0%, 40% { width: 32%; }
    54%, 97% { width: 64%; }
    100% { width: 32%; }
  }
  .edge { animation: edge 9s linear infinite; }
  @keyframes edge {
    0%, 33% { opacity: 0; }
    36%, 58% { opacity: 1; }
    62%, 100% { opacity: 0; }
  }
  .w-d { animation: add 9s ease-in-out infinite; }
  @keyframes add {
    0%, 70% { opacity: 0; transform: scale(0.7); }
    76%, 97% { opacity: 1; transform: none; }
    100% { opacity: 0; }
  }

  /* Step 2: Study is dragged to the top. */
  .lifted { animation: lift 5s ease-in-out infinite; z-index: 2; }
  @keyframes lift {
    0%, 15% { transform: none; }
    22% { transform: scale(1.04); box-shadow: 0 6px 16px rgb(0 0 0 / 0.6); }
    50%, 94% { transform: translateY(-72px); box-shadow: none; }
    100% { transform: none; }
  }
  .shift { animation: shift 5s ease-in-out infinite; }
  @keyframes shift {
    0%, 26% { transform: none; }
    48%, 94% { transform: translateY(36px); }
    100% { transform: none; }
  }

  .still, .still :global(*) { animation: none !important; }
  @media (prefers-reduced-motion: reduce) {
    .tour, .tour :global(*), .tour-ring { animation: none !important; }
  }
</style>
