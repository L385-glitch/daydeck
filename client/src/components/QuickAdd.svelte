<script>
  // Quick add: a task from anywhere (⌘K / Ctrl+K, the sidebar, the phone's
  // More sheet). A date, time or repeat in the text counts
  // (lib/quickDate.js) and is shown before saving; "Not a date" keeps the text as
  // typed. With a repeat it becomes a routine.
  // The dialog stays open after adding, for jotting down several in a row.
  import { tr } from '../i18n/index.js';
  import { untrack } from 'svelte';
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import { addTyped, repeatText } from '../lib/routines.js';
  import { parseQuickTask } from '../lib/quickDate.js';
  import WhenLabel from './WhenLabel.svelte';
  import { whenLabel } from '../lib/util.js';

  // onclosed: called when the dialog closes after at least one task was added.
  let { open = $bindable(false), onclosed = () => {} } = $props();

  let text = $state('');
  let ignoreDate = $state(false);
  let saving = $state(false);
  let added = $state([]); // titles added while this dialog was open
  let error = $state('');

  const parsed = $derived(ignoreDate ? { title: text.trim(), due: null, routine: null } : parseQuickTask(text));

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
    if (!parsed.title || saving) return;
    saving = true;
    error = '';
    try {
      const typed = parsed;
      await addTyped(typed, {}, false); // the list below says it
      added = [typed, ...added].slice(0, 4);
      text = '';
      ignoreDate = false;
    } catch (err) {
      error = tr('Couldn’t add it: {message}', { message: err.message });
    } finally {
      saving = false;
    }
  }
</script>

<Modal bind:open title={tr('Quick add task')}>
  <form onsubmit={submit}>
    <input
      class="input w-full"
      placeholder={tr('e.g. Call the dentist tomorrow')}
      bind:value={text}
      oninput={onInput}
      aria-label={tr('Task')}
      autocomplete="off"
    />
    <div class="mt-2 flex min-h-8 flex-wrap items-center gap-2 text-[13px] text-zinc-400">
      {#if text.trim()}
        {#if parsed.due || parsed.routine}
          <WhenLabel due={parsed.due} routine={parsed.routine} onclear={() => (ignoreDate = true)} />
        {:else}
          <span>{tr('No date')}</span>
        {/if}
      {:else}
        <span>{tr('You can write the date too: “tomorrow 14:00”, “6 Jan”, “every Monday”, in English or German.')}</span>
      {/if}
    </div>
    {#if error}<p class="mt-2 text-xs text-rose-400" role="alert">{error}</p>{/if}
    {#if added.length}
      <ul class="mt-3 space-y-1 border-t border-zinc-800 pt-3" aria-label={tr('Added')}>
        {#each added as a, i (i)}
          <li class="flex items-center gap-2 text-[13px] text-zinc-400">
            <Icon name="check" cls="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span class="min-w-0 flex-1 truncate">{a.routine?.name || a.title}</span>
            {#if a.routine}<span class="shrink-0 text-[12px] text-zinc-500">{tr('Routine: {repeat}', { repeat: repeatText(a.routine) })}</span>
            {:else if a.due}<span class="shrink-0 text-[12px] text-zinc-500">{whenLabel(a.due)}</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    <div class="mt-4 flex items-center justify-end gap-2">
      <a href="#/tasks" class="btn btn-ghost mr-auto text-xs" onclick={() => (open = false)}>{tr('All tasks')}</a>
      <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>{added.length ? tr('Done') : tr('Cancel')}</button>
      <button type="submit" class="btn btn-primary text-sm" disabled={!parsed.title || saving}>{saving ? tr('Adding…') : tr('Add')}</button>
    </div>
  </form>
</Modal>
