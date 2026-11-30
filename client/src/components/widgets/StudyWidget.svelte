<script>
  // What's coming up in Study (the next deadlines and exams, with how many
  // days are left) and a quick add for study tasks, deadlines and exams.
  // Entries with a date also go into a CalDAV calendar (chosen below the
  // form), so they show on the phone. The form folds away behind "Add" while
  // there is something to show above it.
  import Icon from '../../components/Icon.svelte';
  import { api } from '../../lib/api.js';
  import { relDay, todayIso, taskTitle } from '../../lib/util.js';

  let { onAdd = null, courses = [], upcoming = [] } = $props();

  let formOpen = $state(false);
  const showForm = $derived(formOpen || upcoming.length === 0);

  const today = todayIso();
  function daysLeft(due) {
    const [y, m, d] = due.slice(0, 10).split('-').map(Number);
    const [ty, tm, td] = today.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 864e5);
  }
  function whenLabel(due) {
    const n = daysLeft(due);
    if (n <= 1) return relDay(due.slice(0, 10));
    if (n < 14) return `in ${n} days`;
    return relDay(due.slice(0, 10));
  }

  const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };

  let saving = $state(false);
  let form = $state({ kind: 'task', title: '', due: '', time: '', endTime: '', course_id: '' });
  let note = $state(null); // { text, error }

  // Which calendar entries go to.
  let target = $state(null); // { setting, calendar, calendars }
  async function loadTarget() {
    target = await api.get('/api/study/calendar').catch(() => null);
  }
  loadTarget();

  async function setTarget(value) {
    try {
      const r = await api.put('/api/study/calendar', { calendar: value });
      await loadTarget();
      flash(r.calendar ? (r.added ? `Added ${r.added} upcoming ${r.added === 1 ? 'entry' : 'entries'} to ${r.calendar.name}` : `New entries go to ${r.calendar.name}`) : 'New entries stay in Daydeck only');
    } catch (e) {
      flash(e.message, true);
    }
  }

  let noteTimer;
  function flash(text, error = false) {
    note = { text, error };
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => (note = null), error ? 8000 : 4000);
  }

  async function submit(e) {
    e.preventDefault();
    const title = form.title.trim();
    if (!title || saving) return;
    saving = true;
    try {
      const due = form.due ? (form.time ? `${form.due}T${form.time}` : form.due) : '';
      const task = await onAdd({
        title,
        due,
        due_end: form.due && form.time && form.endTime ? form.endTime : null,
        kind: form.kind,
        course_id: form.course_id ? Number(form.course_id) : null,
      });
      if (task?.calendar_error) flash(`Saved, but not added to the calendar: ${task.calendar_error}`, true);
      else if (task?.caldav_href && target?.calendar) flash(`Added to ${target.calendar.name}`);
      form = { kind: form.kind, title: '', due: '', time: '', endTime: '', course_id: form.course_id };
    } catch (err) {
      flash(err.message, true);
    } finally {
      saving = false;
    }
  }

  const selectValue = $derived(!target ? 'auto' : target.setting === 'off' ? 'off' : String(target.calendar?.id ?? 'auto'));
</script>

{#if upcoming.length}
  <ul class="space-y-1">
    {#each upcoming as t (t.id)}
      {@const n = daysLeft(t.due)}
      <li class="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5">
        <span
          class="grid h-7 w-7 shrink-0 place-items-center rounded-lg ring-1 {t.kind === 'exam'
            ? 'bg-rose-500/10 text-rose-300 ring-rose-500/30'
            : 'bg-amber-500/10 text-amber-300 ring-amber-500/30'}"
          title={t.kind === 'exam' ? 'Exam' : 'Deadline'}
        >
          <Icon name={t.kind === 'exam' ? 'study' : 'calendar'} cls="w-3.5 h-3.5" />
        </span>
        <a href="#/tasks?id={t.id}" class="min-w-0 flex-1">
          <span class="block truncate text-sm text-zinc-100" title={taskTitle(t)}>{t.title}</span>
          <span class="block truncate text-[11px] text-zinc-500">{t.kind === 'exam' ? 'Exam' : 'Deadline'}{t.course_name ? ` · ${t.course_name}` : ''}</span>
        </a>
        <span class="shrink-0 text-[12px] tabular-nums {n <= 3 ? (t.kind === 'exam' ? 'text-rose-300' : 'text-amber-300') : 'text-zinc-400'}">{whenLabel(t.due)}</span>
      </li>
    {/each}
  </ul>
  <button
    type="button"
    class="mt-2 flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs text-zinc-400 hover:text-zinc-200"
    aria-expanded={formOpen}
    onclick={() => (formOpen = !formOpen)}
  >
    <Icon name={formOpen ? 'chevronUp' : 'plus'} cls="w-3.5 h-3.5" />
    {formOpen ? 'Close' : 'Add a task, deadline or exam'}
  </button>
{/if}

{#if showForm}
<form class="space-y-2 {upcoming.length ? 'mt-2 border-t border-zinc-800/70 pt-3' : ''}" onsubmit={submit}>
  <div class="flex gap-2">
    <input class="input min-w-0 flex-1 !py-1.5 text-xs" placeholder="e.g. Analysis 2 exam" bind:value={form.title} aria-label="Title" />
    <button class="btn btn-ghost shrink-0 px-2.5 !py-1.5" type="submit" disabled={saving} aria-label="Add">
      <Icon name="plus" cls="w-4 h-4" />
    </button>
  </div>
  <select class="input w-full !py-1.5 text-xs" bind:value={form.course_id} aria-label="Course">
    <option value="">No course</option>
    {#each courses as c (c.id)}
      <option value={c.id}>{c.name}</option>
    {/each}
  </select>
  <div class="flex flex-wrap gap-2">
    <select class="input w-28 shrink-0 !py-1.5 text-xs" bind:value={form.kind} aria-label="Type">
      {#each Object.keys(KIND_LABEL) as k (k)}
        <option value={k}>{KIND_LABEL[k]}</option>
      {/each}
    </select>
    <input type="date" class="input min-w-[8.5rem] flex-1 !py-1.5 text-xs" bind:value={form.due} aria-label="Date" />
    {#if form.due}
      <span class="flex min-w-0 flex-1 basis-full items-center gap-1.5 text-xs text-zinc-500">
        <input type="time" class="input min-w-0 flex-1 !py-1.5 text-xs" bind:value={form.time} aria-label="Start time (optional)" />
        to
        <input type="time" class="input min-w-0 flex-1 !py-1.5 text-xs" bind:value={form.endTime} disabled={!form.time} aria-label="End time (optional)" />
      </span>
    {/if}
  </div>

  {#if target && target.calendars.length}
    <label class="flex items-center gap-1.5 pt-0.5 text-[11px] text-zinc-500">
      <Icon name="calendar" cls="w-3.5 h-3.5 shrink-0" />
      <span class="shrink-0">Entries with a date go to</span>
      <select
        class="min-w-0 truncate rounded bg-transparent py-0.5 font-medium text-zinc-300 outline-none hover:text-zinc-100 focus-visible:ring-1 focus-visible:ring-indigo-500"
        value={selectValue}
        onchange={(e) => setTarget(e.currentTarget.value)}
      >
        {#each target.calendars as c (c.id)}
          <option value={String(c.id)}>{c.name}</option>
        {/each}
        <option value="off">no calendar</option>
      </select>
    </label>
  {/if}
  {#if note}
    <p class="text-[11px] {note.error ? 'text-red-400' : 'text-emerald-400'}" role="status">{note.text}</p>
  {/if}
</form>
{:else if note}
  <p class="mt-1 text-[11px] {note.error ? 'text-red-400' : 'text-emerald-400'}" role="status">{note.text}</p>
{/if}
