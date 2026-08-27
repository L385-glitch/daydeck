<script>
  import Icon from '../../components/Icon.svelte';
  import { relDay, todayIso } from '../../lib/util.js';

  let { entries, summary, courses = [], onAdd = null } = $props();
  const today = todayIso();

  const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };

  let adding = $state(false);
  let saving = $state(false);
  let form = $state({ courseId: '', title: '', due: '' });

  function openForm() {
    form = { courseId: String(courses[0]?.id ?? ''), title: '', due: '' };
    adding = true;
  }

  async function submit(e) {
    e.preventDefault();
    const title = form.title.trim();
    if (!title || !form.courseId || !form.due || saving) return;
    saving = true;
    try {
      await onAdd({ courseId: Number(form.courseId), title, due: form.due });
      adding = false;
      form = { courseId: String(courses[0]?.id ?? ''), title: '', due: '' };
    } finally {
      saving = false;
    }
  }
</script>

<div>
  {#if summary}
    <p class="text-xs text-zinc-500 mb-2">
      {summary.open} open · <span class="text-amber-300">{summary.dueThisWeek} due this week</span> ·
      <span class="text-sky-300">{summary.ects} ECTS</span>
    </p>
  {/if}
  <div class="space-y-1">
    {#if entries.length === 0}
      <p class="text-sm text-zinc-600 py-4 text-center">No open study items.</p>
    {/if}
    {#each entries as i (i.id)}
      <div class="flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 -mx-2">
        <span class="w-2 h-2 rounded-full shrink-0 mt-1.5" style="background: {i.courseColor}"></span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="text-sm text-zinc-200 truncate flex-1">{i.title}</span>
            {#if i.due}
              <span class="chip shrink-0 {i.due < today ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">
                {relDay(i.due)}
              </span>
            {/if}
          </div>
          <p class="text-[11px] text-zinc-500 truncate">
            {i.courseName} · <span class="capitalize">{KIND_LABEL[i.kind] || 'task'}</span>
          </p>
        </div>
      </div>
    {/each}
  </div>
  {#if onAdd}
    {#if adding}
      <form class="mt-3 space-y-2" onsubmit={submit}>
        <select class="input !py-1.5 text-xs" bind:value={form.courseId} aria-label="Course">
          {#each courses as c (c.id)}
            <option value={String(c.id)}>{c.name}</option>
          {/each}
        </select>
        <div class="flex gap-2">
          <input class="input flex-1 min-w-0 !py-1.5 text-xs" placeholder="Task title…" bind:value={form.title} />
          <input type="date" class="input !py-1.5 text-xs shrink-0" bind:value={form.due} aria-label="Deadline" />
        </div>
        <div class="flex gap-2">
          <button class="btn btn-ghost flex-1 !py-1.5 text-xs" type="submit" disabled={saving}>
            {saving ? 'Adding…' : 'Add'}
          </button>
          <button class="btn btn-ghost !py-1.5 text-xs" type="button" onclick={() => (adding = false)}>Cancel</button>
        </div>
      </form>
    {:else if courses.length}
      <button type="button" class="btn btn-ghost w-full mt-3 !py-1.5 text-xs" onclick={openForm}>
        <Icon name="plus" cls="w-3.5 h-3.5" /> Add task
      </button>
    {:else}
      <p class="text-[11px] text-zinc-600 mt-3 text-center">No active courses.</p>
    {/if}
  {/if}
</div>
