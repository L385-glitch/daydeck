<script>
  // "Degree not listed?" → make a program file (.json) yourself, in four steps:
  // get the PDF → give it to an AI chat with our prompt → save the answer →
  // choose the file (the picker sits below this guide). The prompt's copy
  // button is inside its step; prompt and example file sit behind a disclosure.
  // Shown in the Study setup (first-launch screen and Study → Change setup).
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import StepGuide from './guide/StepGuide.svelte';
  import { AI_PROMPT, EXAMPLE_JSON } from '../lib/programFile.js';

  const STEPS = [
    { title: tr('Get your study plan as a PDF'), text: tr('It’s usually on your degree’s page on the university website.') },
    { title: tr('Give it to an AI chat'), text: tr('Attach the PDF in Claude, ChatGPT or Gemini and paste this prompt:') },
    { title: tr('Save the answer as a file'), text: tr('Download the file, or save the code it wrote as program.json.') },
    { title: tr('Choose the file below'), text: tr('Check your courses afterwards. AI chats sometimes miss one.') },
  ];

  let copied = $state('');
  let showExample = $state(false);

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

<StepGuide steps={STEPS} label={tr('How to make a program file')}>
  {#snippet stage(i)}
    {#if i === 0}
      <div class="g-pop relative mx-auto h-28 w-[5.5rem] space-y-2 rounded-md bg-[#fafafa] p-3 shadow-lg">
        {#each [90, 65, 80, 55, 75] as w, k (k)}<div class="g-fill h-1.5 rounded-full bg-[#d4d4d8]" style="width: {w}%; --d: {300 + k * 120}ms"></div>{/each}
        <span class="g-pop absolute -bottom-2 -right-4 rounded bg-rose-500 px-2 py-0.5 text-xs font-bold text-white" style="--d: 900ms">PDF</span>
      </div>
    {:else if i === 1}
      <div class="space-y-2 rounded-lg bg-zinc-900 p-3 text-xs ring-1 ring-zinc-700">
        <div class="g-in ml-auto w-fit rounded-lg bg-indigo-500/30 px-2.5 py-1.5 text-zinc-100" style="--d: 200ms"><span class="mr-1 rounded bg-rose-500 px-1 text-[11px] font-bold text-white">PDF</span> {tr('+ prompt')}</div>
        <div class="g-in w-fit rounded-lg bg-zinc-800 px-2.5 py-1.5 text-zinc-200" style="--d: 1300ms">{tr('Here’s your file:')} <span class="font-mono text-emerald-300">program.json</span></div>
      </div>
    {:else if i === 2}
      <div class="g-in mx-auto flex w-fit items-center gap-2.5 rounded-lg bg-zinc-900 px-4 py-3 text-sm text-zinc-100 ring-1 ring-zinc-700" style="--d: 300ms">
        <span class="font-mono font-bold text-amber-300">{'{ }'}</span> program.json
        <span class="g-pop text-emerald-300" style="--d: 1000ms"><Icon name="check" cls="w-4 h-4" /></span>
      </div>
    {:else}
      <div class="rounded-lg border border-dashed border-zinc-600 px-4 py-4 text-center">
        <div class="g-in mx-auto flex w-fit items-center gap-2 rounded-md bg-zinc-800 px-3 py-1.5 text-[13px] text-zinc-100" style="--d: 400ms"><span class="font-mono text-xs font-bold text-amber-300">{'{ }'}</span> program.json</div>
        <p class="g-in mt-2.5 flex items-center justify-center gap-1 text-xs text-emerald-300" style="--d: 1400ms"><Icon name="check" cls="w-3.5 h-3.5" /> {tr('42 courses found')}</p>
      </div>
    {/if}
  {/snippet}
  {#snippet extra(i)}
    {#if i === 1}
      <div class="flex flex-wrap items-center gap-2 pb-2.5 pl-10 pr-2.5">
        <button type="button" class="btn btn-primary !py-1.5 text-xs" onclick={() => copy(AI_PROMPT, 'prompt')}>
          <Icon name={copied === 'prompt' ? 'check' : 'compose'} cls="w-3.5 h-3.5" />
          {copied === 'prompt' ? tr('Prompt copied') : tr('Copy the prompt')}
        </button>
        {#if copied === 'failed'}<p class="w-full text-xs text-rose-400">{tr('Couldn’t copy. Open “See the prompt” below and copy it by hand.')}</p>{/if}
      </div>
    {/if}
  {/snippet}
</StepGuide>

<button type="button" class="btn btn-ghost mt-1.5 !px-2 !py-1.5 text-xs text-zinc-400" aria-expanded={showExample} onclick={() => (showExample = !showExample)}>
  <Icon name={showExample ? 'chevronUp' : 'chevronDown'} cls="w-3.5 h-3.5" /> {tr('See the prompt and an example file')}
</button>
{#if showExample}
  <div class="mt-1 space-y-3">
    <div>
      <p class="mb-1 text-xs font-medium text-zinc-300">{tr('Prompt')}</p>
      <pre class="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-950/80 p-3 font-mono text-[11px] leading-[1.15rem] text-zinc-300">{AI_PROMPT}</pre>
    </div>
    <div>
      <div class="mb-1 flex items-center gap-1">
        <p class="flex-1 text-xs font-medium text-zinc-300">{tr('Example file')}</p>
        <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs" onclick={downloadExample}>{tr('Download')}</button>
        <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs" onclick={() => copy(EXAMPLE_JSON, 'example')}>{copied === 'example' ? tr('Copied') : tr('Copy')}</button>
      </div>
      <pre class="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-950/80 p-3 font-mono text-[11px] leading-[1.15rem] text-zinc-300">{EXAMPLE_JSON}</pre>
    </div>
  </div>
{/if}
<p class="mt-1.5 px-2 text-xs leading-5 text-zinc-400">{tr('Does a classmate use Daydeck? They can send you their file: Study → ⚙ → Export program file.')}</p>
