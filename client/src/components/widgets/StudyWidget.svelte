<script>
  import Icon from '../../components/Icon.svelte';
  import { relDay, todayIso, addDays, isoDate } from '../../lib/util.js';

  let { tasks, today, onAdd = null, onComplete = null } = $props();

  const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };
  const KIND_CHIP = {
    deadline: 'bg-amber-500/10 text-amber-300 ring-amber-500/30',
    exam: 'bg-rose-500/10 text-rose-300 ring-rose-500/30',
  };

  let saving = $state(false);
  let form = $state({ kind: 'task', title: '', due: '' });

  const weekEnd = isoDate(addDays(new Date(), 6));
  const dueThisWeek = $derived(tasks.filter((t) => t.due && t.due >= today && t.due <= weekEnd).length);

  async function submit(e) {
    e.preventDefault();
    const title = form.title.trim();
    if (!title || saving) return;
    saving = true;
    try {
      await onAdd({ title, due: form.due, kind: form.kind });
      form = { kind: form.kind, title: '', due: '' };
    } finally {
      saving = false;
    }
  }
</script>

<div>
  <div class="mb-2 flex items-baseline gap-1.5">
    <span class="text-lg font-semibold tabular-nums text-zinc-100">{tasks.length}</span>
    <span class="text-xs text-zinc-400">
      open{dueThisWeek ? ` · <span class="text-amber-300">{dueThisWeek} due this week</span>` : ''}
    </span>
  </div>

  <form class="space-y-2" onsubmit={submit}>
    <div class="flex gap-2">
      <select class="input w-28 shrink-0 !py-1.5 text-xs" bind:value={form.kind} aria-label="Type">
        {#each Object.keys(KIND_LABEL) as k (k)}
          <option value={k}>{KIND_LABEL[k]}</option>
        {/each}
      </select>
      <input type="date" class="input min-w-0 flex-1 !py-1.5 text-xs" bind:value={form.due} aria-label="Due date" />
    </div>
    <div class="flex gap-2">
      <input class="input min-w-0 flex-1 !py-1.5 text-xs" placeholder="e.g. Analysis 2 exam" bind:value={form.title} />
      <button class="btn btn-ghost shrink-0 px-2.5 !py-1.5" type="submit" disabled={saving} aria-label="Add">
        <Icon name="plus" cls="w-4 h-4" />
      </button>
    </div>
  </form>

  <div class="mt-3 space-y-1">
    {#if tasks.length === 0}
      <p class="py-2 text-center text-sm text-zinc-400">Nothing open — add a task, deadline or exam above.</p>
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
            <span class="line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-snug text-zinc-100" title={t.title}>{t.title}</span>
            {#if t.kind && t.kind !== 'task'}
              <span class="chip shrink-0 {KIND_CHIP[t.kind]}">{KIND_LABEL[t.kind]}</span>
            {/if}
          </div>
        </div>
        {#if t.due}
          <span class="chip shrink-0 {t.due < today ? 'bg-rose-500/10 text-rose-300 ring-rose-500/30' : 'bg-zinc-800/50 text-zinc-400 ring-zinc-700'}">
            {relDay(t.due)}
          </span>
        {/if}
      </div>
    {/each}
  </div>
</div>
