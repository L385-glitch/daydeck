<script>
  // One task, opened: title, notes, date and time. Repeat, type and quest are
  // under "More options" (closed; it says what's set). "Time it" starts the
  // timer on any task that isn't an exam, also on to-dos without a ▶ in lists.
  // Delete can be undone. Used by Tasks and by Quests.
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import QuestSelect from './quests/QuestSelect.svelte';
  import ExamQuestDialog from './quests/ExamQuestDialog.svelte';
  import { repeatLabel, todayIso } from '../lib/util.js';
  import { saveTask, removeTask, movedEnd } from '../lib/taskActions.svelte.js';
  import { isEnabled } from '../modules/state.svelte.js';
  import { quests, loadQuests, questById, timer, startTimer, stopTimer } from '../lib/quests.svelte.js';

  // onchange: called after anything was saved, deleted or undone.
  let { open = $bindable(false), task = null, onchange = () => {} } = $props();

  const questsOn = isEnabled('quests');
  let draft = $state({ title: '', notes: '', date: '', time: '', repeat: '', kind: 'task', quest_id: null });
  let more = $state(false);
  let saving = $state(false);
  let error = $state('');
  let examOpen = $state(false);
  let shownId = null; // the task the fields belong to

  $effect(() => {
    if (open && task && task.id !== shownId) {
      draft = {
        title: task.title,
        notes: task.notes || '',
        date: task.due?.slice(0, 10) || '',
        time: task.due?.slice(11, 16) || '',
        repeat: task.repeat || '',
        kind: task.kind || 'task',
        quest_id: task.quest_id ?? null,
      };
      more = false;
      error = '';
      if (questsOn && !quests.loaded) loadQuests();
    }
    shownId = open ? (task?.id ?? null) : null;
  });

  const KINDS = [
    ['task', 'Task'],
    ['deadline', 'Deadline'],
    ['exam', 'Exam'],
  ];
  const REPEATS = [
    ['', 'Never'],
    ['daily', 'Every day'],
    ['weekly', 'Every week'],
    ['monthly', 'Every month'],
  ];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const quest = $derived(questsOn ? questById(draft.quest_id) : null);
  // What's set under "More options", shown while it's folded.
  const set = $derived([cap(repeatLabel(draft.repeat)), draft.kind !== 'task' ? KINDS.find((k) => k[0] === draft.kind)?.[1] : '', quest?.title].filter(Boolean).join(', '));
  const running = $derived(!!task && timer.running?.task_id === task.id);
  const canTime = $derived(questsOn && !!task && !task.done && draft.kind !== 'exam');
  // An exam can become a quest of its own (once).
  const canBeQuest = $derived(questsOn && !!task && !task.done && task.kind === 'exam' && !task.quest_id && !quests.list.some((q) => q.exam_task_id === task.id));
  const end = $derived(task?.due_end && draft.time ? movedEnd(task, draft.time) : null);

  async function run(fn) {
    if (saving) return;
    saving = true;
    error = '';
    try {
      await fn();
      open = false;
      onchange();
    } catch (e) {
      error = `Couldn’t save it: ${e.message}`;
    } finally {
      saving = false;
    }
  }
  // A repeating task needs a date to count from.
  const changes = () => {
    const { quest_id, ...d } = draft;
    return { ...d, date: d.date || (d.repeat ? todayIso() : ''), ...(questsOn ? { quest_id } : {}) };
  };
  const save = (e) => (e?.preventDefault(), run(() => saveTask(task, changes())));
  const time = () =>
    run(async () => {
      if (running) return stopTimer();
      await saveTask(task, changes());
      await startTimer({ task_id: task.id });
    });
  function remove() {
    open = false;
    removeTask(task, onchange);
  }
  const pill = (on) => `rounded-lg px-3 py-1.5 text-[13px] ring-1 transition-colors ${on ? 'bg-indigo-500/20 text-indigo-100 ring-indigo-500/50' : 'text-zinc-300 ring-zinc-700 hover:bg-zinc-800'}`;
</script>

<Modal bind:open title="Task" size="lg">
  {#if task}
    <form id="task-form" class="flex flex-col gap-4" onsubmit={save}>
      {#if task.course_name}<p class="-mt-3 text-[13px] text-zinc-400">{task.course_name}</p>{/if}
      <input class="input w-full !py-2.5 !text-[16px]" bind:value={draft.title} aria-label="Task" autocomplete="off" />
      <textarea class="input min-h-20 w-full resize-y" bind:value={draft.notes} placeholder="Notes" aria-label="Notes"></textarea>
      <div class="flex flex-wrap items-end gap-3">
        <label class="flex-[0_1_11rem] text-xs text-zinc-400">Date
          <input class="input mt-1 w-full" type="date" bind:value={draft.date} />
        </label>
        {#if draft.date}
          <label class="flex-[0_1_8rem] text-xs text-zinc-400">Time
            <input class="input mt-1 w-full" type="time" bind:value={draft.time} />
          </label>
          {#if end}<span class="pb-2 text-[13px] text-zinc-400">until {end}</span>{/if}
          <button type="button" class="btn btn-ghost !px-2 text-[13px] text-zinc-400" onclick={() => ((draft.date = ''), (draft.time = ''))}>No date</button>
        {/if}
      </div>
      <div>
        <button type="button" class="btn btn-ghost -ml-2.5 !px-2.5 !py-1.5 text-[13px] text-zinc-400" aria-expanded={more} onclick={() => (more = !more)}>
          <Icon name="chevronRight" cls="w-3.5 h-3.5 transition-transform {more ? 'rotate-90' : ''}" />{more ? 'Fewer options' : 'More options'}
        </button>
        {#if !more && set}<span class="ml-1 text-[13px] text-zinc-400">{set}</span>{/if}
      </div>
      {#if more}
        <div role="group" aria-label="Repeat">
          <p class="text-xs text-zinc-400">Repeat</p>
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            {#each REPEATS as [v, label] (v)}<button type="button" class={pill(draft.repeat === v)} aria-pressed={draft.repeat === v} onclick={() => (draft.repeat = v)}>{label}</button>{/each}
          </div>
        </div>
        <div role="group" aria-label="Type">
          <p class="text-xs text-zinc-400">Type</p>
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            {#each KINDS as [v, label] (v)}<button type="button" class={pill(draft.kind === v)} aria-pressed={draft.kind === v} onclick={() => (draft.kind = v)}>{label}</button>{/each}
          </div>
        </div>
        {#if questsOn && (quest || quests.list.some((q) => q.status === 'active'))}
          <label class="text-xs text-zinc-400">Quest
            <QuestSelect bind:value={draft.quest_id} cls="mt-1.5 w-full" />
          </label>
        {/if}
      {/if}
      {#if canBeQuest}
        <button type="button" class="btn btn-line self-start text-[13px]" onclick={() => (examOpen = true)}><Icon name="quests" cls="w-3.5 h-3.5" /> Make this exam a quest</button>
      {/if}
      {#if error}<p class="text-sm text-rose-400" role="alert">{error}</p>{/if}
    </form>
  {/if}
  {#snippet footer()}
    <button type="button" class="btn btn-danger mr-auto text-sm" onclick={remove}>Delete</button>
    {#if canTime}<button type="button" class="btn btn-line text-sm" disabled={saving} title={running ? 'Stop the timer' : 'Save and start the timer'} onclick={time}><Icon name={running ? 'stop' : 'play'} cls="w-3.5 h-3.5" /> {running ? 'Stop the timer' : 'Time it'}</button>{/if}
    <button type="submit" form="task-form" class="btn btn-primary text-sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
  {/snippet}
</Modal>
{#if questsOn}<ExamQuestDialog bind:open={examOpen} exam={task} onsaved={() => ((open = false), loadQuests(), onchange())} />{/if}
