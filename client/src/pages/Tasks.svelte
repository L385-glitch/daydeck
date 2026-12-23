<script>
  import { onRefresh } from '../lib/refresh.js';
  import { tick } from 'svelte';
  import { registerShortcut } from '../lib/shortcuts.js';
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { toast, deferred } from '../lib/toast.svelte.js';
  import EmptyState from '../components/EmptyState.svelte';
  import { todayIso, relDay, dueLabel, taskTitle } from '../lib/util.js';
  import { isEnabled } from '../modules/state.svelte.js';
  import { quests, loadQuests, questById } from '../lib/quests.svelte.js';
  import QuestChip from '../components/quests/QuestChip.svelte';
  import QuestSelect from '../components/quests/QuestSelect.svelte';
  import ExamQuestDialog from '../components/quests/ExamQuestDialog.svelte';

  // With the Quests section on, tasks show and pick their quest (Phase 4).
  // Off: nothing quest-related is shown or sent, so Tasks behaves as before.
  const questsOn = isEnabled('quests');
  if (questsOn) loadQuests();

  const today = todayIso();
  let tasks = $state([]);
  let loading = $state(true);
  let newTitle = $state('');
  let newDue = $state('');
  let newRepeat = $state('');
  let newQuest = $state(null);
  // An exam can become a quest (ends on the exam day, keeps the course).
  let examForQuest = $state(null);
  let examDialogOpen = $state(false);
  function makeQuest(t) {
    examForQuest = t;
    examDialogOpen = true;
  }
  let expanded = $state(null);
  let draft = $state({ title: '', notes: '', due: '', time: '', priority: 0, repeat: '', kind: 'task', quest_id: null });

  const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };
  const KIND_CHIP = {
    deadline: 'ring-amber-500/30 text-amber-300 bg-amber-500/10',
    exam: 'ring-rose-500/30 text-rose-300 bg-rose-500/10',
  };

  const PRIORITY = [
    { v: 0, label: 'normal', cls: 'ring-zinc-700 text-zinc-400 bg-zinc-800/50' },
    { v: 1, label: 'low', cls: 'ring-sky-500/30 text-sky-300 bg-sky-500/10' },
    { v: 2, label: 'medium', cls: 'ring-amber-500/30 text-amber-300 bg-amber-500/10' },
    { v: 3, label: 'high', cls: 'ring-rose-500/30 text-rose-300 bg-rose-500/10' },
  ];
  const prio = (v) => PRIORITY.find((p) => p.v === v) || PRIORITY[0];

  const REPEATS = [
    { v: '', label: 'no repeat' },
    { v: 'daily', label: 'daily' },
    { v: 'weekly', label: 'weekly' },
    { v: 'monthly', label: 'monthly' },
  ];

  // Completed tasks pile up forever; show them only on request.
  let showDone = $state(false);

  // #/tasks?id=12 (e.g. a task clicked on Today) opens that task for editing.
  const linkedId = Number((window.location.hash.match(/[?&]id=(\d+)/) || [])[1]) || null;

  // Deleted here, but only removed on the server once their Undo notice is gone.
  const removed = new Set();
  let loads = 0;
  // The list stays on screen while it reloads, so ticking a task doesn't jump
  // to the top. Several quick ticks: only the latest answer counts.
  async function load() {
    const mine = ++loads;
    try {
      const all = await api.get('/api/tasks?all=1');
      if (mine === loads) tasks = all.filter((t) => !removed.has(t.id));
    } finally {
      loading = false;
    }
  }
  load().then(async () => {
    const t = linkedId && tasks.find((x) => x.id === linkedId);
    if (!t) return;
    if (t.done) showDone = true;
    openEdit(t);
    await tick();
    document.getElementById(`task-${t.id}`)?.scrollIntoView({ block: 'center' });
    history.replaceState(null, '', '#/tasks');
  });
  $effect(() => onRefresh(load));

  const day = (t) => t.due?.slice(0, 10); // without the time, if it has one
  const groups = $derived.by(() => {
    const open = tasks.filter((t) => !t.done);
    return [
      { key: 'overdue', label: 'Overdue', items: open.filter((t) => t.due && day(t) < today), tone: 'text-rose-300' },
      { key: 'today', label: 'Due today', items: open.filter((t) => day(t) === today), tone: 'text-amber-300' },
      { key: 'upcoming', label: 'Upcoming', items: open.filter((t) => t.due && day(t) > today).sort((a, b) => a.due.localeCompare(b.due)), tone: 'text-zinc-300' },
      { key: 'none', label: 'No date', items: open.filter((t) => !t.due), tone: 'text-zinc-300' },
      { key: 'done', label: 'Completed', items: tasks.filter((t) => t.done), tone: 'text-zinc-500' },
    ];
  });

  async function add(e) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    newTitle = '';
    // A recurring task needs a due date to anchor on — default to today
    await api.post('/api/tasks', {
      title,
      due: newDue || (newRepeat ? today : null),
      priority: 0,
      repeat: newRepeat || null,
      ...(questsOn ? { quest_id: newQuest } : {}),
    });
    newDue = '';
    newRepeat = '';
    load();
  }

  async function toggle(t) {
    const before = { done: t.done, due: t.due };
    t.done = t.done ? 0 : 1;
    try {
      const r = await api.patch(`/api/tasks/${t.id}`, { done: !!t.done });
      if (r?.reminder_error) toast({ text: `Done here, but the calendar reminder wasn’t updated: ${r.reminder_error}`, error: true });
      // A repeating reminder's task opens again with the reminder's next date.
      if (t.done && r && !r.done && r.source === 'reminder') {
        t.done = 0;
        t.due = r.due;
        toast({ text: `“${taskTitle(t)}” done — it repeats, next one ${relDay(r.due.slice(0, 10))}` });
        return;
      }
      if (t.done) {
        // Undo: a recurring task rolled over to its next date, so put the
        // date back; a normal one is simply reopened.
        const title = taskTitle(t);
        toast({
          text: t.repeat && r?.due ? `“${title}” done — next one ${dueLabel(r.due)}` : `“${title}” done`,
          action: {
            label: 'Undo',
            run: async () => {
              await api.patch(`/api/tasks/${t.id}`, t.repeat ? { due: before.due, done: false } : { done: false });
              load();
            },
          },
        });
      }
    } catch (e) {
      t.done = before.done;
      toast({ text: `Couldn’t update “${taskTitle(t)}”: ${e.message}`, error: true });
    }
    // Recurring tasks roll over to the next due date — refresh to pick that up
    load();
  }

  // Deleting waits for the notice to go away, so it can be undone.
  function remove(t) {
    expanded = null;
    removed.add(t.id);
    tasks = tasks.filter((x) => x.id !== t.id);
    const back = () => (removed.delete(t.id), load());
    deferred({
      text: `Deleted “${taskTitle(t)}”`,
      commit: () =>
        api.del(`/api/tasks/${t.id}`).catch((e) => {
          back(); // still there
          throw e;
        }),
      undo: back,
    });
  }

  function openEdit(t) {
    draft = { title: t.title, notes: t.notes, due: day(t) || '', time: t.due?.slice(11, 16) || '', priority: t.priority, repeat: t.repeat || '', kind: t.kind || 'task', quest_id: t.quest_id ?? null };
    expanded = expanded === t.id ? null : t.id;
  }

  // Enter in the title saves, Escape anywhere in the editor cancels.
  function editKey(e, t) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      expanded = null;
    } else if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !['date', 'time'].includes(e.target.type)) {
      e.preventDefault();
      saveEdit(t);
    }
  }

  const mins = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  /** Study entries can have an end time: it moves along with the start. */
  function movedEnd(t, time) {
    const was = t.due?.slice(11, 16);
    if (!time || !was) return null;
    const end = Math.min(23 * 60 + 59, mins(t.due_end) + mins(time) - mins(was));
    return end > mins(time) ? `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` : null;
  }

  async function saveEdit(t) {
    const time = draft.due ? draft.time : '';
    const r = await api.patch(`/api/tasks/${t.id}`, {
      title: draft.title.trim() || t.title,
      notes: draft.notes,
      due: draft.due ? `${draft.due}${time ? `T${time}` : ''}` : null,
      ...(t.due_end ? { due_end: movedEnd(t, time) } : {}),
      priority: draft.priority,
      repeat: draft.repeat || null,
      kind: draft.kind,
      ...(questsOn ? { quest_id: draft.quest_id } : {}),
    });
    if (r?.reminder_error) toast({ text: `Saved here, but the calendar reminder wasn’t changed: ${r.reminder_error}`, error: true });
    expanded = null;
    await load();
  }

  // N: add a task
  $effect(() => registerShortcut('new', () => document.getElementById('new-task')?.focus()));
</script>

<div>
  <header class="mb-6">
    <h1 class="text-xl font-semibold text-zinc-100">Tasks</h1>
    <p class="mt-1 text-sm text-zinc-500">{groups.reduce((n, g) => n + (g.key === 'done' ? 0 : g.items.length), 0)} open · {tasks.filter((t) => t.done).length} done</p>
  </header>

  <!-- Phones: the title and Add on one line, the details on a second one. -->
  <form class="card p-3 flex flex-wrap gap-2" onsubmit={add}>
    <input id="new-task" class="input min-w-0 flex-1 sm:basis-full lg:basis-0" placeholder="Add a task…" bind:value={newTitle} />
    <button class="btn btn-primary sm:order-last sm:ml-auto lg:ml-0" type="submit">Add</button>
    <span class="basis-full sm:hidden"></span>
    <input class="input min-w-0 flex-1 max-sm:!px-2 sm:w-40 sm:flex-none" type="date" bind:value={newDue} aria-label="Due date" />
    <select class="input min-w-0 flex-1 max-sm:!px-2 sm:w-32 sm:flex-none" bind:value={newRepeat} aria-label="Repeat">
      {#each REPEATS as r (r.v)}
        <option value={r.v}>{r.label}</option>
      {/each}
    </select>
    {#if questsOn && quests.list.some((q) => q.status === 'active')}
      <QuestSelect bind:value={newQuest} cls="min-w-0 flex-1 max-sm:!px-2 sm:w-40 sm:flex-none" />
    {/if}
  </form>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
    <div class="mt-5 space-y-6">
      {#each groups as g (g.key)}
        {#if g.items.length}
          <section>
            {#if g.key === 'done'}
              <button
                type="button"
                class="mb-2 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider {g.tone} hover:text-zinc-300 cursor-pointer"
                aria-expanded={showDone}
                onclick={() => (showDone = !showDone)}
              >
                <Icon name="chevronRight" cls="w-3 h-3 transition-transform {showDone ? 'rotate-90' : ''}" />
                {g.label} · {g.items.length}
              </button>
            {:else}
              <h2 class="text-[11px] font-semibold uppercase tracking-wider {g.tone} mb-2">{g.label} · {g.items.length}</h2>
            {/if}
            {#if g.key !== 'done' || showDone}
            <div class="space-y-1">
              {#each g.items as t (t.id)}
                <div id="task-{t.id}" class="card px-3 py-2.5 {expanded === t.id ? 'ring-indigo-500/40' : ''}">
                  <div class="flex items-center gap-3">
                    <button
                      type="button"
                      class="tap w-[18px] h-[18px] shrink-0 rounded-full ring-1 cursor-pointer transition-colors {t.done
                        ? 'bg-emerald-500/20 ring-emerald-500/60 text-emerald-400 grid place-items-center'
                        : 'ring-zinc-700 hover:ring-indigo-400'}"
                      aria-label="Toggle done"
                      onclick={() => toggle(t)}
                    >
                      {#if t.done}<Icon name="check" cls="w-3 h-3" />{/if}
                    </button>
                    <!-- Phones: chips wrap under the title; sm+: one line. -->
                    <div class="flex flex-1 min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <button
                      type="button"
                      class="basis-full sm:basis-0 sm:flex-1 min-w-0 text-left cursor-pointer"
                      onclick={() => openEdit(t)}
                    >
                      <span class="text-sm {t.done ? 'text-zinc-600 line-through' : 'text-zinc-200'}">{taskTitle(t)}</span>{#if t.source === 'reminder'}<span title="From a calendar reminder — ticking it off ticks the reminder off too"><Icon name="bell" cls="ml-1 inline w-3 h-3 -translate-y-px text-zinc-500" /></span>{/if}
                    </button>
                    {#if questsOn && t.quest_id}
                      <QuestChip quest={questById(t.quest_id)} />
                    {:else if questsOn && t.kind === 'exam' && !t.done}
                      <button
                        type="button"
                        class="chip cursor-pointer ring-indigo-500/40 bg-indigo-500/10 text-indigo-200 hover:bg-indigo-500/20"
                        title="Make this exam a quest: it ends on the exam day and keeps the course"
                        onclick={() => makeQuest(t)}
                      >
                        <Icon name="quests" cls="w-3 h-3" /> Make it a quest
                      </button>
                    {/if}
                    {#if t.kind && t.kind !== 'task'}
                      <span class="chip {KIND_CHIP[t.kind]}">{KIND_LABEL[t.kind]}</span>
                    {/if}
                    {#if t.repeat}
                      <span class="chip ring-indigo-500/30 text-indigo-300 bg-indigo-500/10 flex items-center gap-1">
                        <Icon name="routines" cls="w-3 h-3" />
                        {t.repeat}
                      </span>
                    {/if}
                    {#if t.due}
                      <span class="chip {day(t) < today && !t.done ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">
                        {dueLabel(t.due)}
                      </span>
                    {/if}
                    {#if t.priority > 0}
                      <span class="chip {prio(t.priority).cls}">{prio(t.priority).label}</span>
                    {/if}
                    </div>
                    <!-- Phones: tapping the title opens these (Save/Delete below). -->
                    <button class="btn btn-ghost px-1.5 -my-1 max-sm:!hidden" aria-label="Edit" onclick={() => openEdit(t)}>
                      <Icon name="chevronRight" cls="w-3.5 h-3.5 {expanded === t.id ? 'rotate-90' : ''}" />
                    </button>
                    <button class="btn btn-danger px-1.5 -my-1 max-sm:!hidden" aria-label="Delete" onclick={() => remove(t)}>
                      <Icon name="trash" cls="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {#if expanded === t.id}
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <div class="mt-3 sm:pl-8 flex flex-col gap-2" onkeydown={(e) => editKey(e, t)}>
                      <input class="input" bind:value={draft.title} aria-label="Title" />
                      <textarea class="input min-h-20 resize-y" bind:value={draft.notes} placeholder="Notes…"></textarea>
                      <div class="flex flex-wrap gap-2">
                        <input class="input" type="date" bind:value={draft.due} aria-label="Due date" />
                        {#if draft.due}<input class="input" type="time" bind:value={draft.time} aria-label="Time (optional)" title="Time (optional)" />{/if}
                        <select class="input" bind:value={draft.priority} aria-label="Priority">
                          {#each PRIORITY as p (p.v)}
                            <option value={p.v}>{p.label}</option>
                          {/each}
                        </select>
                        <select class="input" bind:value={draft.repeat} aria-label="Repeat">
                          {#each REPEATS as r (r.v)}
                            <option value={r.v}>{r.label}</option>
                          {/each}
                        </select>
                        <select class="input" bind:value={draft.kind} aria-label="Type">
                          {#each Object.keys(KIND_LABEL) as k (k)}
                            <option value={k}>{KIND_LABEL[k]}</option>
                          {/each}
                        </select>
                        {#if questsOn}
                          <QuestSelect bind:value={draft.quest_id} />
                        {/if}
                        <button class="btn btn-primary" onclick={() => saveEdit(t)}>Save</button>
                        <button class="btn btn-ghost" onclick={() => (expanded = null)}>Cancel</button>
                        <button class="btn btn-danger" onclick={() => remove(t)}>Delete</button>
                      </div>
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
            {/if}
          </section>
        {/if}
      {/each}
      {#if groups.every((g) => !g.items.length)}
        <EmptyState
          icon="tasks"
          title="No tasks yet"
          text="To-dos, deadlines and exams. Give one a date and it shows up on Today and in the calendar — Daydeck reminds you when it's due."
          action={{ label: 'Add a task', onclick: () => document.getElementById('new-task')?.focus() }}
        />
      {/if}
    </div>
  {/if}
</div>

{#if questsOn}
  <ExamQuestDialog bind:open={examDialogOpen} exam={examForQuest} onsaved={() => (loadQuests(), load())} />
{/if}
