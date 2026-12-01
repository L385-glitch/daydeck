<script>
  // A planned focus session on the Plan tab: plan one (at a clicked time, or
  // a task picked from the list) or change one — day, from/to (optional).
  // Planning never changes the task's own date or anything in the calendar;
  // "Remove from plan" leaves the task as it is.
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import QuestSelect from './QuestSelect.svelte';
  import { api } from '../../lib/api.js';
  import { taskTitle } from '../../lib/util.js';
  import { quests, startTimer } from '../../lib/quests.svelte.js';

  // plan: an existing plan, or { day, start_min?, end_min?, task_id? } for a new one.
  // tasks: open tasks to choose from (new plans).
  let { open = $bindable(false), plan = null, tasks = [], onsaved = () => {} } = $props();

  const isNew = $derived(!plan?.id);
  let form = $state({});
  let error = $state('');
  let saving = $state(false);

  const toHm = (m) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  const toMin = (hm) => (/^\d{2}:\d{2}$/.test(hm) ? Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) : null);

  $effect(() => {
    if (!open || !plan) return;
    error = '';
    form = {
      task_id: plan.task_id ?? '',
      title: '',
      quest_id: null,
      day: plan.day || '',
      start: toHm(plan.start_min),
      end: toHm(plan.end_min),
    };
  });

  async function save(e) {
    e?.preventDefault();
    const start = form.start ? toMin(form.start) : null;
    let end = start != null && form.end ? toMin(form.end) : null;
    if (end != null && end <= start) end = null;
    if (!form.day) return (error = 'Pick a day.');
    saving = true;
    error = '';
    try {
      if (isNew) {
        const title = form.title.trim();
        const body = form.task_id ? { task_id: Number(form.task_id) } : { title, quest_id: form.quest_id };
        if (!form.task_id && !title) {
          error = 'Pick a task or type a new one.';
          return;
        }
        await api.post('/api/quests/plans', { ...body, day: form.day, start_min: start, end_min: end });
      } else {
        await api.patch(`/api/quests/plans/${plan.id}`, { day: form.day, start_min: start, end_min: end });
      }
      open = false;
      onsaved();
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }

  async function remove() {
    await api.del(`/api/quests/plans/${plan.id}`);
    open = false;
    onsaved();
  }
  async function timeIt() {
    await startTimer(plan.task_id ? { task_id: plan.task_id } : { title: plan.title, quest_id: plan.quest_id });
    open = false;
  }
</script>

<Modal bind:open title={isNew ? 'Plan focus time' : 'Planned focus'} size="sm">
  <form class="flex flex-col gap-3" onsubmit={save}>
    {#if isNew}
      <label class="text-xs text-zinc-500">Task
        <select class="input mt-1 w-full" bind:value={form.task_id}>
          <option value="">New task…</option>
          {#each tasks as t (t.id)}
            <option value={t.id}>{taskTitle(t)}</option>
          {/each}
        </select>
      </label>
      {#if !form.task_id}
        <!-- svelte-ignore a11y_autofocus -->
        <input class="input" placeholder="What do you want to work on?" bind:value={form.title} aria-label="New task" autofocus />
        {#if quests.list.length}
          <label class="text-xs text-zinc-500">Quest
            <QuestSelect bind:value={form.quest_id} cls="mt-1 w-full" />
          </label>
        {/if}
      {/if}
    {:else}
      <p class="flex items-center gap-2 text-sm text-zinc-200">
        <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {plan.quest_color || '#6366f1'}"></span>
        <span class="min-w-0 flex-1 truncate {plan.done ? 'line-through text-zinc-500' : ''}">{plan.title}</span>
        {#if plan.task_id}<a class="text-xs text-zinc-500 hover:text-zinc-300" href="#/tasks?id={plan.task_id}" onclick={() => (open = false)}>Open task</a>{/if}
      </p>
    {/if}
    <div class="grid grid-cols-3 gap-2">
      <label class="col-span-3 text-xs text-zinc-500 sm:col-span-1">Day
        <input class="input mt-1 w-full" type="date" bind:value={form.day} />
      </label>
      <label class="text-xs text-zinc-500">From
        <input class="input mt-1 w-full" type="time" bind:value={form.start} />
      </label>
      <label class="text-xs text-zinc-500">To
        <input class="input mt-1 w-full" type="time" bind:value={form.end} disabled={!form.start} />
      </label>
    </div>
    <p class="-mt-1 text-[11px] text-zinc-600">Only plans your focus time — the task's own date and your calendar stay as they are. No time: it sits in the day's top row.</p>
    {#if error}<p class="text-sm text-rose-400">{error}</p>{/if}
    <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
  </form>
  {#snippet footer()}
    {#if !isNew}
      <div class="mr-auto flex gap-1">
        <button type="button" class="btn btn-ghost text-sm text-zinc-400" onclick={remove}>Remove from plan</button>
        {#if !plan.done}
          <button type="button" class="btn btn-ghost !p-2" aria-label="Start timer" title="Start timer" onclick={timeIt}><Icon name="play" cls="w-4 h-4" /></button>
          {#if plan.task_id}<a class="btn btn-ghost !p-2" href="#/quests/focus?task={plan.task_id}" aria-label="Focus" title="Focus" onclick={() => (open = false)}><Icon name="target" cls="w-4 h-4" /></a>{/if}
        {/if}
      </div>
    {/if}
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving}>{saving ? 'Saving…' : isNew ? 'Plan' : 'Save'}</button>
  {/snippet}
</Modal>
