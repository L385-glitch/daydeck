<script>
  // Turn an exam into a quest (from Tasks or from the Quests tab's
  // suggestions). The quest ends on the exam's day, keeps its course and
  // starts with a "Learn the course" task; the exam stays a task of its own (not one of the quest's), and the course's other open tasks and deadlines can join
  // too (they become tasks of the quest — never quests of their own).
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import { fmtDate, taskTitle, relDay } from '../../lib/util.js';

  // exam: a task of kind 'exam' (course_tasks optional: loaded if missing).
  let { open = $bindable(false), exam = null, onsaved = () => {} } = $props();

  let form = $state({ title: '', icon: '🎓' });
  let courseTasks = $state([]);
  let picked = $state(new Set());
  let error = $state('');
  let saving = $state(false);

  $effect(() => {
    if (!open || !exam) return;
    error = '';
    form = { title: exam.course_name ? tr('{course_name} exam', { course_name: exam.course_name }) : exam.title, icon: '🎓' };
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

<Modal bind:open title={tr('Make it a quest')}>
  {#if exam}
    <form class="flex flex-col gap-3" onsubmit={save}>
      <div class="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-200 ring-1 ring-rose-500/25">
        <span class="font-medium">{taskTitle(exam)}</span>
        {#if exam.due} · {fmtDate(`${exam.due.slice(0, 10)}T12:00`)} ({relDay(exam.due.slice(0, 10))}){/if}
      </div>
      <div class="flex gap-2">
        <input class="input w-14 text-center" maxlength="4" bind:value={form.icon} aria-label={tr('Icon (an emoji)')} />
        <input class="input flex-1" bind:value={form.title} aria-label={tr('Quest name')} />
      </div>
      <p class="-mt-1 text-[11px] text-zinc-500">
        {#if exam.due}{tr('Ends on the exam day.')}{/if}
        {#if exam.course_name}{tr('Keeps the course')} <span class="text-zinc-300">{exam.course_name}</span>.{/if}
        {tr('It starts with one task,')}
        <span class="text-zinc-300">{exam.course_name ? tr('Learn the course') : tr('Learn for the exam')}</span>{tr(', ready to focus on. The exam stays in Tasks and Study as it is.')}
      </p>

      {#if courseTasks.length}
        <div>
          <p class="text-xs text-zinc-500">{tr('Open tasks and deadlines of {course_name} — add them to the quest:', { course_name: exam.course_name || tr('this course') })}</p>
          <ul class="mt-1.5 flex max-h-48 flex-col gap-1 overflow-y-auto">
            {#each courseTasks as t (t.id)}
              <li>
                <label class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-800/50">
                  <input type="checkbox" class="accent-indigo-500" checked={picked.has(t.id)} onchange={() => toggle(t.id)} />
                  <span class="min-w-0 flex-1 truncate text-zinc-200">{t.title}</span>
                  {#if t.kind === 'deadline'}<span class="chip ring-amber-500/30 bg-amber-500/10 text-amber-300">{tr('Deadline')}</span>{/if}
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
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>{tr('Cancel')}</button>
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving || !form.title.trim()}>
      <Icon name="quests" cls="w-4 h-4" /> {saving ? tr('Creating…') : tr('Create quest')}
    </button>
  {/snippet}
</Modal>
