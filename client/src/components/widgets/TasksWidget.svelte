<script>
  import Icon from '../../components/Icon.svelte';
  import { relDay } from '../../lib/util.js';

  let { tasks, today, courseName = {}, onAdd, onComplete } = $props();
  let newTask = $state('');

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
    await onAdd(t);
  }
</script>

<div>
  <form class="flex gap-2" onsubmit={addTask}>
    <input class="input flex-1" placeholder="Quick add, due today…" bind:value={newTask} />
    <button class="btn btn-ghost px-2" type="submit" aria-label="Add task"><Icon name="plus" cls="w-4 h-4" /></button>
  </form>
  <div class="mt-3 space-y-1">
    {#if tasks.length === 0}
      <p class="py-2 text-center text-sm text-zinc-400">All clear.</p>
    {/if}
    {#each tasks as t (t.id)}
      <div class="-mx-2 flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40">
        <button
          type="button"
          class="mt-0.5 h-[18px] w-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-indigo-400 cursor-pointer"
          aria-label="Complete"
          onclick={() => onComplete(t)}
        ></button>
        <div class="min-w-0 flex-1">
          <div class="flex items-start gap-2">
            <span class="line-clamp-2 min-w-0 flex-1 text-sm leading-snug text-zinc-100" title={t.title}>{t.title}</span>
            {#if t.kind && t.kind !== 'task'}
              <span class="chip shrink-0 {KIND_CHIP[t.kind]}">{KIND_LABEL[t.kind]}</span>
            {/if}
          </div>
          {#if t.course_id && courseName[t.course_id]}
            <p class="mt-0.5 flex items-center gap-1 text-[11px] text-zinc-500">
              <Icon name="study" cls="w-3 h-3 shrink-0 text-zinc-600" />
              <span class="truncate">{courseName[t.course_id]}</span>
            </p>
          {/if}
        </div>
        {#if t.due}
          <span class="chip {t.due < today ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'} flex items-center gap-1">
            {#if t.repeat}<Icon name="routines" cls="w-3 h-3" />{/if}
            {relDay(t.due)}
          </span>
        {/if}
      </div>
    {/each}
  </div>
</div>
