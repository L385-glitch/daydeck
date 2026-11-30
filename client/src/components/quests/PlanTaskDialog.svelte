<script>
  import { taskTitle } from '../../lib/util.js';
  // A task on the Plan tab: create one at a clicked time, or edit one —
  // title, quest, day, time (optional), done; start its timer or focus on it.
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import QuestSelect from './QuestSelect.svelte';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { quests, startTimer } from '../../lib/quests.svelte.js';

  // task: an existing task, or { due, due_end } for a new one.
  let { open = $bindable(false), task = null, onsaved = () => {} } = $props();

  const isNew = $derived(!task?.id);
  let form = $state({});
  let error = $state('');
  let saving = $state(false);

  $effect(() => {
    if (!open || !task) return;
    error = '';
    const due = task.due || '';
    form = {
      title: task.title ?? '',
      quest_id: task.quest_id ?? null,
      day: due.slice(0, 10),
      start: due.length > 10 ? due.slice(11, 16) : '',
      end: task.due_end || '',
    };
  });

  function body() {
    const due = form.day ? form.day + (form.start ? `T${form.start}` : '') : null;
    return {
      title: form.title.trim(),
      quest_id: form.quest_id,
      due,
      due_end: form.day && form.start && form.end && form.end > form.start ? form.end : null,
    };
  }

  async function save(e) {
    e?.preventDefault();
    const b = body();
    if (!b.title) {
      error = 'Give the task a name.';
      return;
    }
    if (task?.repeat && !b.due) {
      error = 'A repeating task needs a day.';
      return;
    }
    saving = true;
    error = '';
    try {
      if (isNew) await api.post('/api/tasks', b);
      else await api.patch(`/api/tasks/${task.id}`, b);
      open = false;
      onsaved();
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }

  async function toggleDone() {
    await api.patch(`/api/tasks/${task.id}`, { done: !task.done });
    open = false;
    onsaved();
  }
  async function remove() {
    if (!(await confirmDialog({ title: `Delete “${taskTitle(task)}”?`, message: 'The task is removed. Time already logged on it stays in the log.', confirmLabel: 'Delete', danger: true }))) return;
    await api.del(`/api/tasks/${task.id}`);
    open = false;
    onsaved();
  }
  async function timeIt() {
    await startTimer({ task_id: task.id });
    open = false;
    window.location.hash = '#/quests/home';
  }
</script>

<Modal bind:open title={isNew ? 'New task' : 'Task'} size="sm">
  <form class="flex flex-col gap-3" onsubmit={save}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="input" placeholder="What needs doing?" bind:value={form.title} aria-label="Title" autofocus={isNew} />
    {#if quests.list.length}
      <label class="text-xs text-zinc-500">Quest
        <QuestSelect bind:value={form.quest_id} cls="mt-1 w-full" />
      </label>
    {/if}
    <div class="grid grid-cols-3 gap-2">
      <label class="col-span-3 text-xs text-zinc-500 sm:col-span-1">Day
        <input class="input mt-1 w-full" type="date" bind:value={form.day} />
      </label>
      <label class="text-xs text-zinc-500">From
        <input class="input mt-1 w-full" type="time" bind:value={form.start} disabled={!form.day} />
      </label>
      <label class="text-xs text-zinc-500">To
        <input class="input mt-1 w-full" type="time" bind:value={form.end} disabled={!form.start} />
      </label>
    </div>
    <p class="-mt-1 text-[11px] text-zinc-600">No time: it sits in the day's top row. No day: it waits in the list on the right.</p>
    {#if task?.repeat}<p class="text-[11px] text-zinc-500"><Icon name="routines" cls="inline w-3 h-3" /> Repeats {task.repeat}</p>{/if}
    {#if error}<p class="text-sm text-rose-400">{error}</p>{/if}
    <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
  </form>
  {#snippet footer()}
    {#if !isNew}
      <div class="mr-auto flex gap-1">
        <button type="button" class="btn btn-danger !p-2" aria-label="Delete task" title="Delete" onclick={remove}><Icon name="trash" cls="w-4 h-4" /></button>
        {#if !task.done}
          <button type="button" class="btn btn-ghost !p-2" aria-label="Start timer" title="Start timer" onclick={timeIt}><Icon name="play" cls="w-4 h-4" /></button>
          <a class="btn btn-ghost !p-2" href="#/quests/focus?task={task.id}" aria-label="Focus" title="Focus" onclick={() => (open = false)}><Icon name="target" cls="w-4 h-4" /></a>
        {/if}
        <button type="button" class="btn btn-ghost text-sm" onclick={toggleDone}>{task.done ? 'Not done' : 'Done'}</button>
      </div>
    {/if}
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving}>{saving ? 'Saving…' : isNew ? 'Add' : 'Save'}</button>
  {/snippet}
</Modal>
