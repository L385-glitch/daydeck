<script>
  // "Degree not found?" → how to make a program file (.json) yourself, as four
  // short animated steps: get the PDF → ask an AI chat (prompt to copy) → save
  // the answer as .json → choose it here. Steps play on their own (about 4 s
  // each) until the user picks one; with "reduce motion" nothing moves and
  // all four are listed. The example file sits behind a disclosure.
  // Shown in the Study setup (first-launch screen and Study → Change setup).
  import Icon from './Icon.svelte';
  import { AI_PROMPT, EXAMPLE_JSON } from '../lib/programFile.js';

  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const STEPS = [
    { title: 'Get your study plan as a PDF', text: 'The official curriculum, module handbook or sample study plan — usually on your degree’s page on the university website.' },
    { title: 'Ask an AI chat to convert it', text: 'Open Claude, ChatGPT or Gemini, attach the PDF and paste the prompt below.' },
    { title: 'Save the answer as a .json file', text: 'Download the file it makes, or copy its code block into a text editor and save it as program.json.' },
    { title: 'Choose that file below', text: 'Daydeck checks it before anything changes. Afterwards, look over your courses in Study — AI chats sometimes miss one.' },
  ];
  const STEP_MS = 4200;

  let step = $state(0);
  let auto = $state(!reduceMotion);
  let copied = $state('');
  let showExample = $state(false);

  $effect(() => {
    if (!auto) return;
    const id = setInterval(() => (step = (step + 1) % STEPS.length), STEP_MS);
    return () => clearInterval(id);
  });

  function pick(i) {
    auto = false;
    step = i;
  }

  // navigator.clipboard only exists on secure origins (https / localhost);
  // a NAS reached over plain http needs the old way.
  async function copy(text, what) {
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      /* fall back below */
    }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    copied = ok ? what : 'failed';
    setTimeout(() => (copied = ''), 2500);
  }

  function downloadExample() {
    const url = URL.createObjectURL(new Blob([EXAMPLE_JSON], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'daydeck-program-example.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

<div class="pfg rounded-xl ring-1 ring-zinc-800" class:still={reduceMotion}>
  <div class="grid gap-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
    <!-- the animated picture of the current step -->
    {#if !reduceMotion}
      <div class="relative flex h-36 items-center justify-center overflow-hidden rounded-t-xl bg-zinc-950/60 sm:h-auto sm:min-h-44 sm:rounded-l-xl sm:rounded-tr-none" aria-hidden="true">
        {#key step}
          {#if step === 0}
            <div class="flex items-end gap-3">
              <div class="doc pop relative h-24 w-[4.5rem] rounded-md bg-zinc-100 p-2 shadow-lg">
                <div class="space-y-1.5">
                  {#each [90, 70, 80, 55, 75, 60] as w, i (i)}
                    <div class="line h-1 rounded-full bg-zinc-300" style="width: {w}%; animation-delay: {300 + i * 120}ms"></div>
                  {/each}
                </div>
                <span class="pop absolute -bottom-2 -right-2 rounded bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white" style="animation-delay: 1100ms">PDF</span>
              </div>
              <span class="pop mb-1 text-[11px] text-zinc-400" style="animation-delay: 1500ms">Study plan</span>
            </div>
          {:else if step === 1}
            <div class="w-[85%] max-w-60 space-y-1.5 rounded-lg bg-zinc-900 p-2.5 ring-1 ring-zinc-800">
              <div class="pop ml-auto flex w-fit items-center gap-1 rounded-md bg-zinc-800 px-1.5 py-1 text-[9.5px] text-zinc-300" style="animation-delay: 150ms">
                <span class="rounded bg-rose-500 px-1 text-[8px] font-bold text-white">PDF</span> study-plan.pdf
              </div>
              <div class="pop ml-auto w-[80%] rounded-md bg-indigo-500/25 px-2 py-1.5" style="animation-delay: 600ms">
                <div class="type h-1 w-full rounded-full bg-indigo-200/70" style="animation-delay: 750ms"></div>
                <div class="type mt-1 h-1 w-3/4 rounded-full bg-indigo-200/70" style="animation-delay: 1150ms"></div>
              </div>
              <div class="pop w-[75%] rounded-md bg-zinc-800 px-2 py-1.5 font-mono text-[9px] leading-tight text-emerald-300" style="animation-delay: 1900ms">
                {'{ "program": …,'}<br />&nbsp;&nbsp;{'"courses": [ … ] }'}
              </div>
            </div>
          {:else if step === 2}
            <div class="flex flex-col items-center gap-2">
              <Icon name="chevronDown" cls="drop w-6 h-6 text-indigo-300" />
              <div class="pop flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 ring-1 ring-zinc-700" style="animation-delay: 700ms">
                <span class="grid h-8 w-7 place-items-center rounded bg-amber-500/20 font-mono text-[10px] font-bold text-amber-300">{'{ }'}</span>
                <span class="text-[12px] text-zinc-200">program<span class="text-amber-300">.json</span></span>
              </div>
            </div>
          {:else}
            <div class="relative w-[80%] max-w-56 rounded-lg border border-dashed border-zinc-600 px-3 py-4 text-center">
              <p class="text-[10.5px] text-zinc-500">Choose a program file</p>
              <div class="land mx-auto mt-2 flex w-fit items-center gap-1.5 rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200">
                <span class="font-mono text-[9px] font-bold text-amber-300">{'{ }'}</span> program.json
              </div>
              <p class="pop mt-2 flex items-center justify-center gap-1 text-[11px] text-emerald-300" style="animation-delay: 1500ms">
                <Icon name="check" cls="w-3.5 h-3.5" /> 42 courses · 8 groups
              </p>
            </div>
          {/if}
        {/key}
      </div>
    {/if}

    <!-- the steps -->
    <ol class="space-y-1 p-2.5" aria-label="How to make a program file">
      {#each STEPS as s, i (i)}
        {@const on = reduceMotion || i === step}
        <li>
          <button
            type="button"
            class="relative flex w-full gap-2.5 overflow-hidden rounded-lg px-2.5 py-2 text-left transition-colors {on ? 'bg-zinc-800/60' : 'hover:bg-zinc-800/30'}"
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

  <div class="flex flex-wrap items-center gap-2 border-t border-zinc-800 px-3 py-2.5">
    <button type="button" class="btn btn-primary !py-1.5 text-xs" class:glow={!reduceMotion && step === 1} onclick={() => copy(AI_PROMPT, 'prompt')}>
      <Icon name={copied === 'prompt' ? 'check' : 'compose'} cls="w-3.5 h-3.5" />
      {copied === 'prompt' ? 'Prompt copied' : 'Copy the prompt for the AI'}
    </button>
    <button type="button" class="btn btn-ghost !py-1.5 text-xs text-zinc-400" aria-expanded={showExample} onclick={() => (showExample = !showExample)}>
      {showExample ? 'Hide' : 'Show'} an example file
    </button>
    {#if copied === 'failed'}<p class="w-full text-[11px] text-rose-400">Couldn't copy — open the example below and copy by hand, or try again.</p>{/if}
  </div>

  {#if showExample}
    <div class="relative px-3 pb-3">
      <pre class="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-950/80 p-3 pr-20 font-mono text-[11px] leading-[1.15rem] text-zinc-300">{EXAMPLE_JSON}</pre>
      <div class="absolute right-5 top-2 flex gap-1">
        <button type="button" class="btn btn-ghost !px-2 !py-1 text-[11px] ring-1 ring-zinc-700 bg-zinc-900" onclick={downloadExample}>Download</button>
        <button type="button" class="btn btn-primary !px-2 !py-1 text-[11px]" onclick={() => copy(EXAMPLE_JSON, 'example')}>
          <Icon name={copied === 'example' ? 'check' : 'compose'} cls="w-3.5 h-3.5" />{copied === 'example' ? 'Copied' : 'Copy'}
        </button>
      </div>
      <details class="mt-2 text-[11px] text-zinc-500">
        <summary class="cursor-pointer hover:text-zinc-300">Show the prompt</summary>
        <pre class="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-950/80 p-3 font-mono text-[11px] leading-[1.15rem] text-zinc-300">{AI_PROMPT}</pre>
      </details>
    </div>
  {/if}
  <p class="px-3 pb-3 text-[11px] leading-4 text-zinc-500">
    Once one classmate has a working file, the others can skip this: share it from Study → ⚙ → Export program file.
  </p>
</div>

<style>
  .pop {
    animation: pop 0.4s cubic-bezier(0.2, 0.8, 0.3, 1.2) both;
  }
  /* `scale`, not `transform`, so Tailwind's translate utilities still apply. */
  @keyframes pop {
    from { opacity: 0; scale: 0.85; }
  }
  .line,
  .type {
    animation: grow 0.5s ease-out both;
    transform-origin: left;
  }
  @keyframes grow {
    from { transform: scaleX(0); }
  }
  .pfg :global(.drop) {
    animation: drop 0.9s ease-in 2 both;
  }
  @keyframes drop {
    from { opacity: 0; translate: 0 -14px; }
    60% { opacity: 1; }
    to { translate: 0 6px; opacity: 0.4; }
  }
  .land {
    animation: land 0.8s cubic-bezier(0.2, 0.8, 0.3, 1.1) 300ms both;
  }
  @keyframes land {
    from { opacity: 0; translate: 0 -28px; scale: 1.08; }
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
  .glow {
    animation: glow 1.6s ease-in-out infinite;
  }
  @keyframes glow {
    50% { box-shadow: 0 0 0 4px rgb(99 102 241 / 0.25); }
  }
  .still :global(*) {
    animation: none !important;
  }
</style>
