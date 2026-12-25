<script>
  // End a quest (completed or archived) and decide what happens to its open
  // tasks: move them to another quest, keep them without a quest, or delete them.
  import { tr } from '../../i18n/index.js';
  import { untrack } from 'svelte';
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import { quests } from '../../lib/quests.svelte.js';

  let { open = $bindable(false), quest = null, onsaved = () => {} } = $props();

  let status = $state('completed');
  let mode = $state('unassign');
  let moveTo = $state(null);
  let error = $state('');
  let saving = $state(false);

  const others = $derived(quests.list.filter((q) => q.status === 'active' && q.id !== quest?.id));
  const openCount = $derived(quest?.open_tasks || 0);

  $effect(() => {
    if (!open) return;
    status = 'completed';
    mode = 'unassign';
    moveTo = untrack(() => others[0]?.id ?? null);
    error = '';
  });

  async function save() {
    saving = true;
    error = '';
    try {
      await api.post(`/api/quests/${quest.id}/end`, { status, open_tasks: openCount ? mode : 'unassign', move_to: moveTo });
      open = false;
      onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  const radio = 'flex items-start gap-2.5 rounded-lg px-3 py-2 ring-1 cursor-pointer text-sm';
</script>

<Modal bind:open title={quest ? tr('End “{title}”', { title: quest.title }) : tr('End quest')}>
  <div class="flex flex-col gap-4">
    <div class="grid grid-cols-2 gap-2">
      {#each [['completed', tr('Completed'), tr('You did it')], ['archived', tr('Archived'), tr('Stopped or put away')]] as [v, label, hint] (v)}
        <label class="{radio} {status === v ? 'bg-indigo-500/10 ring-indigo-500/40' : 'ring-zinc-800'}">
          <input type="radio" class="mt-1 accent-indigo-500" bind:group={status} value={v} />
          <span><span class="block text-zinc-200">{label}</span><span class="block text-xs text-zinc-500">{hint}</span></span>
        </label>
      {/each}
    </div>

    {#if openCount}
      <div>
        <p class="mb-2 text-sm text-zinc-400">{openCount === 1 ? tr('It still has 1 open task. What should happen to it?') : tr('It still has {openCount} open tasks. What should happen to them?', { openCount })}</p>
        <div class="flex flex-col gap-1.5">
          <label class="{radio} {mode === 'move' ? 'bg-indigo-500/10 ring-indigo-500/40' : 'ring-zinc-800'} {others.length ? '' : 'opacity-50'}">
            <input type="radio" class="mt-1 accent-indigo-500" bind:group={mode} value="move" disabled={!others.length} />
            <span class="flex-1">
              <span class="block text-zinc-200">{tr('Move to another quest')}</span>
              {#if mode === 'move'}
                <select class="input mt-2 w-full" bind:value={moveTo} aria-label={tr('Move to')}>
                  {#each others as q (q.id)}<option value={q.id}>{q.icon ? `${q.icon} ` : ''}{q.title}</option>{/each}
                </select>
              {:else if !others.length}
                <span class="block text-xs text-zinc-500">{tr('No other active quest')}</span>
              {/if}
            </span>
          </label>
          <label class="{radio} {mode === 'unassign' ? 'bg-indigo-500/10 ring-indigo-500/40' : 'ring-zinc-800'}">
            <input type="radio" class="mt-1 accent-indigo-500" bind:group={mode} value="unassign" />
            <span><span class="block text-zinc-200">{tr('Keep them without a quest')}</span><span class="block text-xs text-zinc-500">{tr('They stay in Tasks')}</span></span>
          </label>
          <label class="{radio} {mode === 'delete' ? 'bg-rose-500/10 ring-rose-500/40' : 'ring-zinc-800'}">
            <input type="radio" class="mt-1 accent-rose-500" bind:group={mode} value="delete" />
            <span><span class="block text-zinc-200">{tr('Delete them')}</span><span class="block text-xs text-zinc-500">{tr('Their logged time stays. Study entries that are also in your calendar are only unlinked.')}</span></span>
          </label>
        </div>
      </div>
    {/if}
    <p class="text-xs text-zinc-500">{tr('The quest, its finished tasks and its logged time stay in your history. You can reopen it any time.')}</p>
    {#if error}<p class="text-sm text-rose-400">{error}</p>{/if}
  </div>
  {#snippet footer()}
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>{tr('Cancel')}</button>
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving || (mode === 'move' && openCount && !moveTo)}>
      {saving ? tr('Saving…') : status === 'completed' ? tr('Complete quest') : tr('Archive quest')}
    </button>
  {/snippet}
</Modal>
