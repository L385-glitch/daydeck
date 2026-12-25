<script>
  import { tr } from '../../i18n/index.js';
  import Icon from '../../components/Icon.svelte';
  import WhenLabel from '../../components/WhenLabel.svelte';
  import { dueLabel } from '../../lib/util.js';
  import { parseQuickTask } from '../../lib/quickDate.js';
  import { isEnabled } from '../../modules/state.svelte.js';
  import { timer, watchTimer, startTimer, stopTimer, quests, loadQuests, questById, isTimed } from '../../lib/quests.svelte.js';

  // ▶ times a task right here, in quests where time is tracked; everything else
  // is a to-do you tick off. The task being timed gets the running light.
  const focusOn = isEnabled('quests');
  $effect(() => (focusOn ? watchTimer() : undefined));
  if (focusOn && !quests.loaded) loadQuests(); // the quest's name under its tasks

  let { tasks, today, courseName = {}, onAdd, onComplete } = $props();
  let newTask = $state('');
  let ignoreDate = $state(false);
  // A date in the text counts, as in Quick add; without one it's for today.
  const parsed = $derived(ignoreDate ? { title: newTask.trim(), due: null, repeat: null } : parseQuickTask(newTask));

  async function play(t) {
    try {
      if (timer.running?.task_id === t.id) await stopTimer();
      else await startTimer({ task_id: t.id });
    } catch {
      /* offline: the Now card / pill shows the real state */
    }
  }

  const KIND_LABEL = { task: tr('Task'), deadline: tr('Deadline'), exam: tr('Exam') };
  const KIND_CHIP = {
    deadline: 'bg-amber-500/10 text-amber-300 ring-amber-500/30',
    exam: 'bg-rose-500/10 text-rose-300 ring-rose-500/30',
  };

  async function addTask(e) {
    e.preventDefault();
    const t = newTask.trim();
    if (!t) return;
    const { title, due, repeat } = parsed;
    newTask = '';
    ignoreDate = false;
    if ((await onAdd(title, due, repeat)) === false && !newTask) newTask = t;
  }
</script>

<div>
  <form class="flex gap-2" onsubmit={addTask}>
    <input class="input flex-1" placeholder={tr('Quick add, due today…')} aria-label={tr('Add a task')} bind:value={newTask} oninput={() => (ignoreDate = false)} autocomplete="off" />
    <button class="btn btn-ghost px-2" type="submit" aria-label={tr('Add task')}><Icon name="plus" cls="w-4 h-4" /></button>
  </form>
  {#if parsed.due}<div class="mt-2"><WhenLabel due={parsed.due} repeat={parsed.repeat} onclear={() => (ignoreDate = true)} /></div>{/if}
  <div class="mt-3 space-y-1">
    {#if tasks.length === 0}
      <p class="py-2 text-center text-sm text-zinc-400">{tr('All clear.')}</p>
    {/if}
    {#each tasks as t (t.id)}
      {@const running = focusOn && timer.running?.task_id === t.id}
      {@const quest = focusOn ? questById(t.quest_id) : null}
      <div class="-mx-2 flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 {running ? 'dd-running-ring' : ''}" style={running ? `--dd-ring: ${quest?.color || '#6366f1'}` : undefined}>
        <button
          type="button"
          class="tap mt-0.5 h-[18px] w-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-indigo-400 cursor-pointer"
          aria-label={tr('Complete')}
          onclick={() => onComplete(t)}
        ></button>
        <div class="min-w-0 flex-1">
          <a href="#/tasks?id={t.id}" class="line-clamp-2 text-sm leading-snug text-zinc-100 hover:text-white hover:underline decoration-zinc-600 underline-offset-2" title={tr('Open “{title}” in Tasks', { title: t.title })}>{t.title}</a>{#if t.source === 'reminder'}<span title={tr('From a calendar reminder — ticking it off ticks the reminder off too')}><Icon name="bell" cls="ml-1 inline w-3 h-3 -translate-y-px text-zinc-500" /></span>{/if}
          {#if quest}
            <p class="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
              <span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: {quest.color}"></span>
              <span class="truncate">{quest.title}</span>
            </p>
          {:else if t.course_id && courseName[t.course_id]}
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
        {#if focusOn && (isTimed(t) || running)}
          <button
            type="button"
            class="tap -mr-1 mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full {running ? 'bg-rose-500/15 text-rose-300' : 'text-zinc-500 hover:bg-zinc-800 hover:text-indigo-300'}"
            aria-label={running ? tr('Stop the timer on “{title}”', { title: t.title }) : tr('Start the timer on “{title}”', { title: t.title })}
            title={running ? tr('Stop') : tr('Focus on this task — the timer starts here')}
            onclick={() => play(t)}
          ><Icon name={running ? 'stop' : 'play'} cls="w-3.5 h-3.5" /></button>
        {/if}
      </div>
    {/each}
  </div>
</div>
