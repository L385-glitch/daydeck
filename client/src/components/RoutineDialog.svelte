<script>
  // One routine, opened or new: name, notes, how often, quest. A routine has no
  // time and is never overdue. Pausing keeps its check-ins, deleting doesn't.
  import { tr } from '../i18n/index.js';
  import Modal from './Modal.svelte';
  import RepeatPicker from './RepeatPicker.svelte';
  import QuestSelect from './quests/QuestSelect.svelte';
  import { api } from '../lib/api.js';
  import { confirmDialog } from '../lib/dialog.svelte.js';
  import { ruleOf } from '../lib/routines.js';
  import { isEnabled } from '../modules/state.svelte.js';
  import { quests, loadQuests } from '../lib/quests.svelte.js';

  // routine: an existing one, or what a new one starts with ({ name, quest_id, frequency, … }).
  let { open = $bindable(false), routine = null, onchange = () => {} } = $props();

  const questsOn = isEnabled('quests');
  let form = $state({ name: '', description: '', quest_id: null });
  let rule = $state({ frequency: 'daily' });
  let error = $state('');
  let saving = $state(false);
  let wasOpen = false;
  $effect(() => {
    if (open && !wasOpen) {
      form = { name: routine?.name || '', description: routine?.description || '', quest_id: routine?.quest_id ?? null };
      rule = { frequency: 'daily', ...ruleOf(routine) };
      error = '';
      if (questsOn && !quests.loaded) loadQuests();
    }
    wasOpen = open;
  });

  async function run(fn) {
    if (saving) return;
    saving = true;
    error = '';
    try {
      await fn();
      open = false;
      onchange();
    } catch (e) {
      error = tr('Couldn’t save it: {message}', { message: e.message });
    } finally {
      saving = false;
    }
  }
  function save(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    const { quest_id, ...rest } = form;
    const body = { ...rest, ...(questsOn ? { quest_id } : {}), ...rule };
    run(() => (routine?.id ? api.patch(`/api/routines/${routine.id}`, body) : api.post('/api/routines', body)));
  }
  const pause = () => run(() => api.patch(`/api/routines/${routine.id}`, { active: !routine.active }));
  // Deleting also deletes the check-ins, so ask first and point to Pause.
  async function remove() {
    const ok = await confirmDialog({
      title: tr('Delete “{name}”?', { name: routine.name }),
      message: tr('Its check-ins are deleted too. To stop it and keep them, use Pause instead.'),
      confirmLabel: tr('Delete'),
      danger: true,
    });
    if (ok) run(() => api.del(`/api/routines/${routine.id}`));
  }
  const focus = (el) => !routine?.id && window.matchMedia('(pointer: fine)').matches && el.focus();
</script>

<Modal bind:open title={routine?.id ? tr('Routine') : tr('New routine')} size="lg">
  <form id="routine-form" class="flex flex-col gap-4" onsubmit={save}>
    <input class="input w-full !py-2.5 !text-[16px]" bind:value={form.name} placeholder={tr('e.g. Stretch for 10 minutes')} aria-label={tr('Name')} autocomplete="off" use:focus />
    <textarea class="input min-h-16 w-full resize-y" bind:value={form.description} placeholder={tr('Notes')} aria-label={tr('Notes')}></textarea>
    <RepeatPicker bind:rule once={false} note={false} />
    {#if questsOn && (form.quest_id || quests.list.some((q) => q.status === 'active'))}
      <label class="text-xs text-zinc-400">{tr('Quest')}
        <QuestSelect bind:value={form.quest_id} cls="mt-1.5 w-full" />
      </label>
    {/if}
    {#if error}<p class="text-sm text-rose-400" role="alert">{error}</p>{/if}
  </form>
  {#snippet footer()}
    {#if routine?.id}
      <button type="button" class="btn btn-danger text-sm" onclick={remove}>{tr('Delete')}</button>
      <button type="button" class="btn btn-ghost mr-auto text-sm" onclick={pause}>{routine.active ? tr('Pause') : tr('Resume')}</button>
    {:else}
      <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>{tr('Cancel')}</button>
    {/if}
    <button type="submit" form="routine-form" class="btn btn-primary text-sm" disabled={saving || !form.name.trim()}>{saving ? tr('Saving…') : routine?.id ? tr('Save') : tr('Add')}</button>
  {/snippet}
</Modal>
