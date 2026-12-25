<script>
  // Today: add a study task, deadline or exam (it used to sit folded away at
  // the bottom of the Study widget; it took the place of "Next up"). Entries
  // with a date also go into a CalDAV calendar (chosen below the form), so
  // they show on the phone.
  import { tr } from '../../i18n/index.js';
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../../components/Icon.svelte';
  import { api } from '../../lib/api.js';

  let { onAdd = null, courses = [] } = $props();

  const KIND_LABEL = { task: tr('Task'), deadline: tr('Deadline'), exam: tr('Exam') };

  let saving = $state(false);
  let form = $state({ kind: 'task', title: '', due: '', time: '', endTime: '', course_id: '' });
  let note = $state(null); // { text, error }

  // Which calendar entries go to.
  let target = $state(null); // { setting, calendar, calendars }
  async function loadTarget() {
    target = await api.get('/api/study/calendar').catch(() => null);
  }
  loadTarget();
  $effect(() => onRefresh(loadTarget));

  async function setTarget(value) {
    try {
      const r = await api.put('/api/study/calendar', { calendar: value });
      await loadTarget();
      flash(r.calendar ? (r.added ? (r.added === 1 ? tr('Added 1 upcoming entry to {name}', { name: r.calendar.name }) : tr('Added {added} upcoming entries to {name}', { added: r.added, name: r.calendar.name })) : tr('New entries go to {name}', { name: r.calendar.name })) : tr('New entries stay in Daydeck only'));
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
      if (task?.calendar_error) flash(tr('Saved, but not in the calendar yet, Daydeck tries again: {calendar_error}', { calendar_error: task.calendar_error }), true);
      else if (task?.caldav_href && target?.calendar) flash(tr('Added to {name}', { name: target.calendar.name }));
      else flash(tr('Added “{title}”', { title }));
      form = { kind: form.kind, title: '', due: '', time: '', endTime: '', course_id: form.course_id };
    } catch (err) {
      flash(err.message, true);
    } finally {
      saving = false;
    }
  }

  const selectValue = $derived(!target ? 'auto' : target.setting === 'off' ? 'off' : String(target.calendar?.id ?? 'auto'));
</script>

<form class="space-y-2" onsubmit={submit}>
  <div class="flex gap-2">
    <input class="input min-w-0 flex-1 !py-1.5 text-xs" placeholder={tr('Add a task, deadline or exam — e.g. Analysis 2 exam')} bind:value={form.title} aria-label={tr('Title')} />
    <button class="btn btn-ghost shrink-0 px-2.5 !py-1.5" type="submit" disabled={saving} aria-label={tr('Add')}>
      <Icon name="plus" cls="w-4 h-4" />
    </button>
  </div>
  <select class="input w-full !py-1.5 text-xs" bind:value={form.course_id} aria-label={tr('Course')}>
    <option value="">{tr('No course')}</option>
    {#each courses as c (c.id)}
      <option value={c.id}>{c.name}</option>
    {/each}
  </select>
  <div class="flex flex-wrap gap-2">
    <select class="input w-28 shrink-0 !py-1.5 text-xs" bind:value={form.kind} aria-label={tr('Type')}>
      {#each Object.keys(KIND_LABEL) as k (k)}
        <option value={k}>{KIND_LABEL[k]}</option>
      {/each}
    </select>
    <input type="date" class="input min-w-[8.5rem] flex-1 !py-1.5 text-xs" bind:value={form.due} aria-label={tr('Date')} />
    {#if form.due}
      <span class="flex min-w-0 flex-1 basis-full items-center gap-1.5 text-xs text-zinc-500">
        <input type="time" class="input min-w-0 flex-1 !py-1.5 text-xs" bind:value={form.time} aria-label={tr('Start time (optional)')} />
        {tr('to')}
        <input type="time" class="input min-w-0 flex-1 !py-1.5 text-xs" bind:value={form.endTime} disabled={!form.time} aria-label={tr('End time (optional)')} />
      </span>
    {/if}
  </div>

  {#if target && target.calendars.length}
    <label class="flex items-center gap-1.5 pt-0.5 text-[11px] text-zinc-500">
      <Icon name="calendar" cls="w-3.5 h-3.5 shrink-0" />
      <span class="shrink-0">{tr('Entries with a date go to')}</span>
      <select
        class="min-w-0 truncate rounded bg-transparent py-0.5 font-medium text-zinc-300 outline-none hover:text-zinc-100 focus-visible:ring-1 focus-visible:ring-indigo-500"
        value={selectValue}
        onchange={(e) => setTarget(e.currentTarget.value)}
      >
        {#each target.calendars as c (c.id)}
          <option value={String(c.id)}>{c.name}</option>
        {/each}
        <option value="off">{tr('no calendar')}</option>
      </select>
    </label>
  {/if}
  {#if note}
    <p class="text-[11px] {note.error ? 'text-red-400' : 'text-emerald-400'}" role="status">{note.text}</p>
  {/if}
</form>
