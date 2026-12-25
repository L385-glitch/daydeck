<script>
  // The one slide player behind every "How … works" guide. A guide only brings
  // its slides and a picture per slide (the `stage` snippet).
  //   slides   [{ id, title, text }] — one idea per slide, text of about 25 words at most
  //   stage    snippet(slide): the picture. Text in it stays at 11 px or more.
  //   label    what the guide is called (for screen readers)
  // The picture and the text area keep their height, so Next never moves.
  // Move with the buttons, the dots, ← → or a swipe.
  //
  // Animation classes for the pictures (see motion.css); each plays once and
  // ends in the finished picture, so "reduce motion" can simply switch them off.
  import { tr } from '../../i18n/index.js';
  import './motion.css';

  let { slides, stage, label, onDone = null, doneLabel = tr('Got it') } = $props();

  let index = $state(0);
  const cur = $derived(slides[index]);
  const last = $derived(index === slides.length - 1);

  function next() {
    if (!last) index++;
    else onDone?.();
  }
  function back() {
    if (index > 0) index--;
  }
  function onKey(e) {
    if (e.key === 'ArrowRight' && !last) next();
    if (e.key === 'ArrowLeft') back();
  }

  // Swipe (mostly sideways, at least 40 px). Never finishes the guide by itself.
  let from = null;
  function onTouchStart(e) {
    from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }
  function onTouchEnd(e) {
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from.x;
    const dy = e.changedTouches[0].clientY - from.y;
    from = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0 && !last) next();
    if (dx > 0) back();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="select-none outline-none"
  tabindex="0"
  role="group"
  aria-roledescription="slides"
  aria-label={label}
  onkeydown={onKey}
  ontouchstart={onTouchStart}
  ontouchend={onTouchEnd}
>
  <div class="guide-stage relative h-56 overflow-hidden rounded-xl bg-zinc-950/70 ring-1 ring-zinc-800 sm:h-64" aria-hidden="true">
    {#key index}
      <div class="absolute inset-0 grid place-items-center p-4">
        <div class="w-full max-w-[21rem]">{@render stage(cur)}</div>
      </div>
    {/key}
  </div>

  <div class="mt-4 min-h-[6.75rem]" aria-live="polite">
    <h3 class="text-base font-semibold text-zinc-100">{cur.title}</h3>
    <p class="mt-1 text-sm leading-6 text-zinc-400">{cur.text}</p>
  </div>

  <div class="mt-3 flex items-center gap-2">
    <div class="-ml-1.5 flex flex-1">
      {#each slides as s, i (s.id)}
        <button
          type="button"
          class="group px-1.5 py-3"
          aria-label={tr('Slide {n} of {n2}: {title}', { n: i + 1, n2: slides.length, title: s.title })}
          aria-current={i === index ? 'step' : undefined}
          onclick={() => (index = i)}
        >
          <span class="block h-1.5 rounded-full transition-all {i === index ? 'w-6 bg-indigo-400' : 'w-1.5 bg-zinc-600 group-hover:bg-zinc-500'}"></span>
        </button>
      {/each}
    </div>
    {#if index > 0}
      <button type="button" class="btn btn-ghost text-sm" onclick={back}>{tr('Back')}</button>
    {/if}
    {#if !last || onDone}
      <button type="button" class="btn btn-primary px-4 text-sm" data-autofocus onclick={next}>{last ? doneLabel : tr('Next')}</button>
    {/if}
  </div>
</div>
