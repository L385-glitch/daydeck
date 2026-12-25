<script>
  // "Do this, then that": a numbered list with a picture of the current step.
  // It plays through on its own until a step is picked or it's paused; with
  // "reduce motion" it waits for a tap. All steps stay readable the whole time
  // and nothing changes height, so a form below it never moves.
  //   steps    [{ title, text }]
  //   stage    snippet(index): the picture of a step
  //   extra    snippet(index): a control inside a step (optional)
  import { tr } from '../../i18n/index.js';
  import './motion.css';
  import Icon from '../Icon.svelte';

  let { steps, stage, label, extra = null } = $props();

  const STEP_MS = 5000;
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let step = $state(0);
  let playing = $state(!reduceMotion);

  $effect(() => {
    if (!playing) return;
    const id = setInterval(() => (step = (step + 1) % steps.length), STEP_MS);
    return () => clearInterval(id);
  });

  function pick(i) {
    playing = false;
    step = i;
  }
</script>

<div class="overflow-hidden rounded-xl ring-1 ring-zinc-800">
  <div class="relative bg-zinc-950/70">
    <div class="guide-stage h-48 overflow-hidden select-none" aria-hidden="true">
      {#key step}
        <div class="grid h-full place-items-center p-4">
          <div class="w-full max-w-[16rem]">{@render stage(step)}</div>
        </div>
      {/key}
    </div>
    {#if !reduceMotion}
      <button
        type="button"
        class="tap absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-full bg-zinc-900/90 text-zinc-300 ring-1 ring-zinc-700 hover:text-zinc-100"
        aria-label={playing ? tr('Pause the animation') : tr('Play the animation')}
        onclick={() => (playing = !playing)}
      >
        {#if playing}
          <span class="flex gap-[3px]"><span class="h-2.5 w-[3px] rounded-sm bg-current"></span><span class="h-2.5 w-[3px] rounded-sm bg-current"></span></span>
        {:else}
          <Icon name="play" cls="w-3.5 h-3.5" />
        {/if}
      </button>
    {/if}
  </div>

  <ol class="space-y-0.5 border-t border-zinc-800 p-2" aria-label={label}>
    {#each steps as s, i (i)}
      {@const on = i === step}
      <li class="rounded-lg transition-colors {on ? 'bg-zinc-800/60' : ''}">
        <button
          type="button"
          class="flex w-full gap-2.5 rounded-lg px-2.5 py-2 text-left {on ? '' : 'hover:bg-zinc-800/30'}"
          aria-current={on ? 'step' : undefined}
          onclick={() => pick(i)}
        >
          <span class="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold {on ? 'bg-indigo-500 text-white' : 'bg-zinc-800 text-zinc-400'}">{i + 1}</span>
          <span class="min-w-0">
            <span class="block text-sm leading-5 text-zinc-100">{s.title}</span>
            {#if s.text}<span class="mt-0.5 block text-xs leading-[1.1rem] text-zinc-400">{s.text}</span>{/if}
          </span>
        </button>
        {@render extra?.(i)}
      </li>
    {/each}
  </ol>
</div>
