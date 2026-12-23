<script>
  import Icon from '../../components/Icon.svelte';
  import { dueLabel } from '../../lib/util.js';
  import { parseQuickTask } from '../../lib/quickDate.js';
  import { isEnabled } from '../../modules/state.svelte.js';
  import { timer, watchTimer, startTimer, stopTimer, questById } from '../../lib/quests.svelte.js';
  import { claimedBefore, claimTasks, releaseTasks } from '../../lib/todayClaims.svelte.js';

  // With the Quests section on, ▶ times a task right here (Focus stays a tap
  // away from the Now card); the task being timed gets the running light.
  const focusOn = isEnabled('quests');
  $effect(() => (focusOn ? watchTimer() : undefined));

  let { tasks, today, courseName = {}, onAdd, onComplete } = $props();
  let newTask = $state('');

  // A task already shown by a widget above isn't repeated here (lib/todayClaims).
  const shown = $derived.by(() => {
    const taken = claimedBefore('tasks');
    return tasks.filter((t) => !taken.has(t.id));
  });
  $effect(() => claimTasks('tasks', shown.map((t) => t.id)));
  $effect(() => () => releaseTasks('tasks'));

  async function play(t) {
    try {
      if (timer.running?.task_id === t.id) await stopTimer();
      else await startTimer({ task_id: t.id });
    } catch {
      /* offline: the Now card / pill shows the real state */
    }
  }

  const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };
  const KIND_CHIP = {
    deadline: 'bg-amber-500/10 text-amber-300 ring-amber-500/30',
    exam: 'bg-rose-500/10 text-rose-300 ring-rose-500/30',
  };

  async function addTask(e) {
    e.preventDefault();
    const t = newTask.trim();
    if (!t) return;
    newTask = '';
    // A date at the end counts, as in Quick add; without one it's for today.
    const { title, due } = parseQuickTask(t);
    if ((await onAdd(title, due)) === false && !newTask) newTask = t;
  }
</script>

<div>
  <form class="flex gap-2" onsubmit={addTask}>
    <input class="input flex-1" placeholder="Quick add, due today…" bind:value={newTask} />
    <button class="btn btn-ghost px-2" type="submit" aria-label="Add task"><Icon name="plus" cls="w-4 h-4" /></button>
  </form>
  <div class="mt-3 space-y-1">
    {#if shown.length === 0}
      <p class="py-2 text-center text-sm text-zinc-400">{tasks.length ? 'All shown above.' : 'All clear.'}</p>
    {/if}
    {#each shown as t (t.id)}
      {@const running = focusOn && timer.running?.task_id === t.id}
      <div class="-mx-2 flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 {running ? 'dd-running-ring' : ''}" style={running ? `--dd-ring: ${questById(t.quest_id)?.color || '#6366f1'}` : undefined}>
        <button
          type="button"
          class="tap mt-0.5 h-[18px] w-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-indigo-400 cursor-pointer"
          aria-label="Complete"
          onclick={() => onComplete(t)}
        ></button>
        <div class="min-w-0 flex-1">
          <a href="#/tasks?id={t.id}" class="line-clamp-2 text-sm leading-snug text-zinc-100 hover:text-white hover:underline decoration-zinc-600 underline-offset-2" title="Open “{t.title}” in Tasks">{t.title}</a>{#if t.source === 'reminder'}<span title="From a calendar reminder — ticking it off ticks the reminder off too"><Icon name="bell" cls="ml-1 inline w-3 h-3 -translate-y-px text-zinc-500" /></span>{/if}
          {#if t.course_id && courseName[t.course_id]}
            <p class="mt-0.5 flex items-center gap-1 text-[11px] text-zinc-500">
              <Icon name="study" cls="w-3 h-3 shrink-0 text-zinc-600" />
              <span class="truncate">{courseName[t.course_id]}</span>
            </p>
          {/if}
        </div>
        <div class="flex shrink-0 flex-col items-end gap-1">
          {#if t.kind && t.kind !== 'task'}
            <span class="chip {KIND_CHIP[t.kind]}">{KIND_LABEL[t.kind]}</span>
          {/if}
          {#if t.due}
            <span class="chip {t.due < today ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'} flex items-center gap-1">
              {#if t.repeat}<Icon name="routines" cls="w-3 h-3" />{/if}
              {dueLabel(t.due)}
            </span>
          {/if}
        </div>
        {#if focusOn && t.kind !== 'exam'}
          <button
            type="button"
            class="tap -mr-1 mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full {running ? 'bg-rose-500/15 text-rose-300' : 'text-zinc-500 hover:bg-zinc-800 hover:text-indigo-300'}"
            aria-label={running ? `Stop the timer on “${t.title}”` : `Start the timer on “${t.title}”`}
            title={running ? 'Stop' : 'Focus on this task — the timer starts here'}
            onclick={() => play(t)}
          ><Icon name={running ? 'stop' : 'play'} cls="w-3.5 h-3.5" /></button>
        {/if}
      </div>
    {/each}
  </div>
</div>
