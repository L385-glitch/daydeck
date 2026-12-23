<script>
  // Quick add: a task from anywhere (⌘K / Ctrl+K, the sidebar, the phone's
  // More sheet). A date at the end of the text becomes the due date
  // (lib/quickDate.js) and is shown before saving; × keeps the text as typed.
  // The dialog stays open after adding, for jotting down several in a row.
  import { untrack } from 'svelte';
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import { api } from '../lib/api.js';
  import { parseQuickTask } from '../lib/quickDate.js';
  import { dueLabel } from '../lib/util.js';

  // onclosed: called when the dialog closes after at least one task was added.
  let { open = $bindable(false), onclosed = () => {} } = $props();

  let text = $state('');
  let ignoreDate = $state(false);
  let saving = $state(false);
  let added = $state([]); // titles added while this dialog was open
  let error = $state('');

  const parsed = $derived(parseQuickTask(text));
  const due = $derived(ignoreDate ? null : parsed.due);
  const title = $derived(ignoreDate ? text.trim() : parsed.title);

  let wasOpen = false;
  $effect(() => {
    if (open && !wasOpen) {
      text = '';
      added = [];
      error = '';
      ignoreDate = false;
    } else if (!open && wasOpen && untrack(() => added.length)) {
      onclosed();
    }
    wasOpen = open;
  });

  function onInput() {
    ignoreDate = false;
    error = '';
  }

  async function submit(e) {
    e.preventDefault();
    if (!title || saving) return;
    saving = true;
    error = '';
    try {
      await api.post('/api/tasks', { title, due });
      added = [{ title, due }, ...added].slice(0, 4);
      text = '';
      ignoreDate = false;
    } catch (err) {
      error = `Couldn’t add it: ${err.message}`;
    } finally {
      saving = false;
    }
  }
</script>

<Modal bind:open title="Quick add task">
  <form onsubmit={submit}>
    <input
      class="input w-full"
      placeholder="e.g. Call the dentist tomorrow"
      bind:value={text}
      oninput={onInput}
      aria-label="Task"
      autocomplete="off"
    />
    <div class="mt-2 flex min-h-7 flex-wrap items-center gap-2 text-xs text-zinc-500">
      {#if text.trim()}
        {#if due}
          <span class="chip flex items-center gap-1 bg-indigo-500/10 text-indigo-200 ring-indigo-500/40">
            <Icon name="calendar" cls="w-3 h-3" /> Due {dueLabel(due)}
            <button type="button" class="-mr-1 ml-0.5 rounded p-0.5 hover:bg-indigo-500/20" aria-label="No date — keep the text as typed" title="No date — keep the text as typed" onclick={() => (ignoreDate = true)}>
              <Icon name="x" cls="w-3 h-3" />
            </button>
          </span>
        {:else}
          <span class="chip bg-zinc-800/50 text-zinc-400 ring-zinc-700">No date</span>
        {/if}
      {:else}
        <span>End with a date — <span class="text-zinc-400">tomorrow 14:00</span>, <span class="text-zinc-400">fri</span>, <span class="text-zinc-400">in 3 days</span>, <span class="text-zinc-400">12.1.</span> — to set when it's due.</span>
      {/if}
    </div>
    {#if error}<p class="mt-2 text-xs text-rose-400" role="alert">{error}</p>{/if}
    {#if added.length}
      <ul class="mt-3 space-y-1 border-t border-zinc-800 pt-3" aria-label="Added">
        {#each added as a, i (i)}
          <li class="flex items-center gap-2 text-[13px] text-zinc-400">
            <Icon name="check" cls="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span class="min-w-0 flex-1 truncate">{a.title}</span>
            {#if a.due}<span class="shrink-0 text-[11px] text-zinc-500">{dueLabel(a.due)}</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    <div class="mt-4 flex items-center justify-end gap-2">
      <a href="#/tasks" class="btn btn-ghost mr-auto text-xs" onclick={() => (open = false)}>All tasks</a>
      <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>{added.length ? 'Done' : 'Cancel'}</button>
      <button type="submit" class="btn btn-primary text-sm" disabled={!title || saving}>{saving ? 'Adding…' : 'Add'}</button>
    </div>
  </form>
</Modal>
