<script>
  // How to prepare a study program file (.json): what's in it, the steps,
  // a prompt to copy into an AI chat, and an example. Shown in the Study setup
  // (first-launch screen and Study → Change setup).
  import Icon from './Icon.svelte';
  import { AI_PROMPT, EXAMPLE_JSON } from '../lib/programFile.js';

  let { open = false } = $props();
  let expanded = $state(open);
  let tab = $state('prompt'); // 'prompt' | 'example'
  let copied = $state('');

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

  const STEPS = [
    'Get your degree’s official study plan as a PDF — the curriculum, module handbook or sample study plan from your university.',
    'Open the AI chat you like (Claude, ChatGPT, Gemini, …), attach the PDF and paste the prompt below.',
    'Save its answer as a file ending in .json (e.g. program.json). Most chats offer a download; otherwise copy the code block into a text editor.',
    'Choose that file here. Daydeck checks it before anything is changed — if something is off you’ll see what.',
  ];
</script>

<div class="rounded-lg ring-1 ring-zinc-800">
  <button
    type="button"
    class="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[13px] text-zinc-200"
    aria-expanded={expanded}
    onclick={() => (expanded = !expanded)}
  >
    <Icon name="book" cls="w-4 h-4 shrink-0 text-indigo-400" />
    <span class="flex-1">How do I make a program file?</span>
    <Icon name={expanded ? 'chevronUp' : 'chevronDown'} cls="w-4 h-4 text-zinc-500" />
  </button>

  {#if expanded}
    <div class="border-t border-zinc-800 px-3 pb-3 pt-2.5 text-xs leading-5 text-zinc-400">
      <p>
        A program file describes your whole degree: its name and total credits, how terms are named and grades counted,
        the <span class="text-zinc-300">module groups</span> with their minimum credits, and every
        <span class="text-zinc-300">course</span> with its group, recommended semester, credits and the term it's offered in.
        Daydeck uses it for the credits progress, the requirement checks and the semester planner.
      </p>

      <ol class="mt-2.5 space-y-1.5">
        {#each STEPS as s, i (i)}
          <li class="flex gap-2">
            <span class="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-indigo-500/20 text-[10px] font-semibold text-indigo-300">{i + 1}</span>
            <span>{s}</span>
          </li>
        {/each}
      </ol>

      <div class="mt-3 flex items-center gap-1 rounded-lg bg-zinc-950/60 p-0.5 text-[12px] w-fit" role="tablist">
        {#each [['prompt', 'Prompt for the AI'], ['example', 'Example file']] as [id, label] (id)}
          <button
            type="button"
            role="tab"
            aria-selected={tab === id}
            class="rounded-md px-2.5 py-1 font-medium {tab === id ? 'seg-on' : 'text-zinc-400 hover:text-zinc-200'}"
            onclick={() => (tab = id)}
          >{label}</button>
        {/each}
      </div>

      <div class="relative mt-2">
        <pre class="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-950/80 p-3 pr-20 font-mono text-[11px] leading-[1.15rem] text-zinc-300">{tab === 'prompt' ? AI_PROMPT : EXAMPLE_JSON}</pre>
        <div class="absolute right-2 top-2 flex gap-1">
          {#if tab === 'example'}
            <button type="button" class="btn btn-ghost !px-2 !py-1 text-[11px] ring-1 ring-zinc-700 bg-zinc-900" onclick={downloadExample}>Download</button>
          {/if}
          <button
            type="button"
            class="btn btn-primary !px-2 !py-1 text-[11px]"
            onclick={() => copy(tab === 'prompt' ? AI_PROMPT : EXAMPLE_JSON, tab)}
          >
            <Icon name={copied === tab ? 'check' : 'compose'} cls="w-3.5 h-3.5" />
            {copied === tab ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      {#if copied === 'failed'}<p class="mt-1 text-[11px] text-rose-400">Couldn't copy — select the text and copy it by hand.</p>{/if}
      <p class="mt-2 text-[11px] leading-4 text-zinc-500">
        Classmates can skip all this: once one of you has a working file, share it (Study → ⚙ → Export program file).
        Check the result in Study afterwards — AI chats sometimes miss a course or a requirement.
      </p>
    </div>
  {/if}
</div>
