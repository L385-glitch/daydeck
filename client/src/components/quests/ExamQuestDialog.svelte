<script>
  // Turn an exam into a quest (from Tasks or from the Quests tab's
  // suggestions). The quest ends on the exam's day, keeps its course and
  // joins the semester's exams goal (with a "Learn the course" task); the
  // exam stays a task of its own (not one of the quest's), and the course's other open tasks and deadlines can join
  // too (they become tasks of the quest — never quests of their own).
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import { fmtDate, taskTitle, relDay } from '../../lib/util.js';

  // exam: a task of kind 'exam' (course_tasks optional: loaded if missing).
  let { open = $bindable(false), exam = null, onsaved = () => {} } = $props();

  let form = $state({ title: '', icon: '🎓', weekly_hours: '' });
  let courseTasks = $state([]);
  let picked = $state(new Set());
  let error = $state('');
  let saving = $state(false);

  $effect(() => {
    if (!open || !exam) return;
    error = '';
    form = { title: exam.course_name ? `${exam.course_name} exam` : exam.title, icon: '🎓', weekly_hours: '' };
    const use = (list) => {
      courseTasks = list || [];
      picked = new Set(courseTasks.map((t) => t.id));
    };
    if (exam.course_tasks) use(exam.course_tasks);
    else {
      use([]);
      api
        .get('/api/quests/suggestions')
        .then((r) => use(r.exams.find((x) => x.id === exam.id)?.course_tasks))
        .catch(() => {});
    }
  });

  function toggle(id) {
    const next = new Set(picked);
    next.has(id) ? next.delete(id) : next.add(id);
    picked = next;
  }

  async function save(e) {
    e?.preventDefault();
    saving = true;
    error = '';
    try {
      const r = await api.post(`/api/quests/from-exam/${exam.id}`, {
        title: form.title,
        icon: form.icon,
        weekly_hours: form.weekly_hours === '' ? null : Number(form.weekly_hours),
        task_ids: [...picked],
      });
      open = false;
      onsaved(r);
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }
</script>

<Modal bind:open title="Make it a quest">
  {#if exam}
    <form class="flex flex-col gap-3" onsubmit={save}>
      <div class="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-200 ring-1 ring-rose-500/25">
        <span class="font-medium">{taskTitle(exam)}</span>
        {#if exam.due} · {fmtDate(`${exam.due.slice(0, 10)}T12:00`)} ({relDay(exam.due.slice(0, 10))}){/if}
      </div>
      <div class="flex gap-2">
        <input class="input w-14 text-center" maxlength="4" bind:value={form.icon} aria-label="Icon (an emoji)" />
        <input class="input flex-1" bind:value={form.title} aria-label="Quest name" />
      </div>
      <p class="-mt-1 text-[11px] text-zinc-500">
        {#if exam.due}Ends on the exam day.{/if}
        {#if exam.course_name}Keeps the course <span class="text-zinc-300">{exam.course_name}</span>.{/if}
        It goes under the goal <span class="text-zinc-300">Pass all exams this semester</span> and starts with one task,
        <span class="text-zinc-300">{exam.course_name ? 'Learn the course' : 'Learn for the exam'}</span>, ready to focus on.
        The exam stays in Tasks and Study as it is.
      </p>
      <label class="text-xs text-zinc-500">Hours per week (optional target)
        <input class="input mt-1 w-full" type="number" min="0" max="168" step="0.5" placeholder="e.g. 6" bind:value={form.weekly_hours} />
      </label>

      {#if courseTasks.length}
        <div>
          <p class="text-xs text-zinc-500">Open tasks and deadlines of {exam.course_name || 'this course'} — add them to the quest:</p>
          <ul class="mt-1.5 flex max-h-48 flex-col gap-1 overflow-y-auto">
            {#each courseTasks as t (t.id)}
              <li>
                <label class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-800/50">
                  <input type="checkbox" class="accent-indigo-500" checked={picked.has(t.id)} onchange={() => toggle(t.id)} />
                  <span class="min-w-0 flex-1 truncate text-zinc-200">{t.title}</span>
                  {#if t.kind === 'deadline'}<span class="chip ring-amber-500/30 bg-amber-500/10 text-amber-300">Deadline</span>{/if}
                  {#if t.due}<span class="text-[11px] text-zinc-500">{relDay(t.due.slice(0, 10))}</span>{/if}
                </label>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if error}<p class="text-sm text-rose-400">{error}</p>{/if}
      <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
    </form>
  {/if}
  {#snippet footer()}
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>Cancel</button>
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving || !form.title.trim()}>
      <Icon name="quests" cls="w-4 h-4" /> {saving ? 'Creating…' : 'Create quest'}
    </button>
  {/snippet}
</Modal>
