<script>
  import Icon from '../../components/Icon.svelte';

  let { onAdd = null, courses = [] } = $props();

  const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };

  let saving = $state(false);
  let form = $state({ kind: 'task', title: '', due: '', course_id: '' });

  async function submit(e) {
    e.preventDefault();
    const title = form.title.trim();
    if (!title || saving) return;
    saving = true;
    try {
      await onAdd({ title, due: form.due, kind: form.kind, course_id: form.course_id ? Number(form.course_id) : null });
      form = { kind: form.kind, title: '', due: '', course_id: '' };
    } finally {
      saving = false;
    }
  }
</script>

<form class="space-y-2" onsubmit={submit}>
  <div class="flex gap-2">
    <select class="input min-w-0 flex-1 !py-1.5 text-xs" bind:value={form.course_id} aria-label="Course">
      <option value="">No course</option>
      {#each courses as c (c.id)}
        <option value={c.id}>{c.name}</option>
      {/each}
    </select>
  </div>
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
