<script>
  import Icon from '../../components/Icon.svelte';

  let { tasks, today, onAdd, onComplete } = $props();
  let newTask = $state('');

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
      <p class="text-sm text-zinc-600 py-2 text-center">All clear.</p>
    {/if}
    {#each tasks as t (t.id)}
      <div class="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 -mx-2">
        <button
          type="button"
          class="w-[18px] h-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-indigo-400 cursor-pointer"
          aria-label="Complete"
          onclick={() => onComplete(t)}
        ></button>
        <span class="text-sm text-zinc-300 truncate flex-1">{t.title}</span>
        {#if t.due}
          <span class="chip {t.due < today ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'} flex items-center gap-1">
            {#if t.repeat}<Icon name="routines" cls="w-3 h-3" />{/if}
            {t.due}
          </span>
        {/if}
      </div>
    {/each}
  </div>
</div>
