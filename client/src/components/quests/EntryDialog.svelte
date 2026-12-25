<script>
  // Log time by hand, or fix a logged block: what (a task, or a title), quest,
  // day, start and end, note. A running timer can only move its start.
  import { tr } from '../../i18n/index.js';
  import Modal from '../Modal.svelte';
  import QuestSelect from './QuestSelect.svelte';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { isoDate, taskTitle } from '../../lib/util.js';

  // entry: an existing entry, or { started_at, ended_at } for a new one.
  let { open = $bindable(false), entry = null, tasks = [], onsaved = () => {} } = $props();

  const isNew = $derived(!entry?.id);
  const running = $derived(!!entry?.id && !entry.ended_at);
  // Every field set from the start: the quest picker binds form.quest_id and
  // throws on undefined (its default is null) — that broke opening a block.
  const EMPTY = { task_id: null, title: '', quest_id: null, day: '', start: '', end: '', note: '' };
  let form = $state({ ...EMPTY });
  let error = $state('');
  let saving = $state(false);

  const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  $effect(() => {
    if (!open || !entry) return;
    const s = new Date(entry.started_at);
    const e = entry.ended_at ? new Date(entry.ended_at) : new Date();
    error = '';
    form = {
      task_id: entry.task_id ?? null,
      title: entry.title ?? '',
      quest_id: entry.quest_id ?? null,
      day: isoDate(s),
      start: hm(s),
      end: hm(e),
      note: entry.note ?? '',
    };
  });

  // Picking a task fills in its quest.
  function pickTask(v) {
    form.task_id = v ? Number(v) : null;
    const t = tasks.find((x) => x.id === form.task_id);
    if (t) form.quest_id = t.quest_id ?? null;
  }

  // The fields only know minutes: times left as they were keep their exact
  // length, so an entry of a few seconds doesn't turn into 24 hours.
  function range() {
    let start = new Date(`${form.day}T${form.start}`);
    if (entry?.id && entry.ended_at) {
      const [s, e] = [new Date(entry.started_at), new Date(entry.ended_at)];
      if (form.start === hm(s) && form.end === hm(e)) {
        if (form.day === isoDate(s)) start = s;
        return { start, end: new Date(start.getTime() + (e - s)) };
      }
    }
    let end = new Date(`${form.day}T${form.end}`);
    if (end.getTime() === start.getTime()) return { start, end };
    if (end < start) end = new Date(end.getTime() + 86400000); // past midnight
    return { start, end };
  }
  const minutes = $derived.by(() => {
    if (!form.day || !form.start || !form.end) return 0;
    const { start, end } = range();
    return Math.round((end - start) / 60000);
  });

  async function save() {
    error = '';
    if (!form.day || !form.start || (!running && !form.end)) {
      error = tr('Pick a day, a start and an end.');
      return;
    }
    const { start, end } = range();
    if (!running && !(isNew ? end > start : end >= start)) {
      error = tr('The start and the end are the same.');
      return;
    }
    saving = true;
    try {
      if (isNew) {
        if (!form.task_id && !form.title.trim()) {
          error = tr('Pick a task or say what you did.');
          saving = false;
          return;
        }
        await api.post('/api/quests/entries', {
          ...(form.task_id ? { task_id: form.task_id } : { title: form.title }),
          quest_id: form.quest_id,
          started_at: start.toISOString(),
          ended_at: end.toISOString(),
          note: form.note,
        });
      } else {
        await api.patch(`/api/quests/entries/${entry.id}`, {
          title: form.title,
          quest_id: form.quest_id,
          started_at: start.toISOString(),
          ...(running ? {} : { ended_at: end.toISOString() }),
          note: form.note,
        });
      }
      open = false;
      onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  async function remove() {
    if (!(await confirmDialog({ title: tr('Delete this time?'), message: tr('“{title}” is removed from the log.', { title: entry.title || tr('Untitled') }), confirmLabel: tr('Delete'), danger: true }))) return;
    await api.del(`/api/quests/entries/${entry.id}`);
    open = false;
    onsaved();
  }
</script>

<Modal bind:open title={isNew ? tr('Log time') : running ? tr('Running timer') : tr('Logged time')} size="sm">
  <form class="flex flex-col gap-3" onsubmit={(e) => (e.preventDefault(), save())}>
    {#if isNew}
      <label class="text-xs text-zinc-500">{tr('Task')}
        <select class="input mt-1 w-full" value={form.task_id ?? ''} onchange={(e) => pickTask(e.currentTarget.value)}>
          <option value="">{tr('Something else…')}</option>
          {#each tasks as t (t.id)}<option value={t.id}>{taskTitle(t)}</option>{/each}
        </select>
      </label>
      {#if !form.task_id}
        <input class="input" placeholder={tr('What did you do?')} bind:value={form.title} aria-label={tr('What')} />
      {/if}
    {:else}
      <input class="input" bind:value={form.title} aria-label={tr('What')} />
    {/if}
    <label class="text-xs text-zinc-500">{tr('Quest')}
      <QuestSelect bind:value={form.quest_id} cls="mt-1 w-full" />
    </label>
    <div class="grid grid-cols-3 gap-2">
      <label class="col-span-3 text-xs text-zinc-500 sm:col-span-1">{tr('Day')}
        <input class="input mt-1 w-full" type="date" bind:value={form.day} />
      </label>
      <label class="text-xs text-zinc-500">{tr('From')}
        <input class="input mt-1 w-full" type="time" bind:value={form.start} />
      </label>
      <label class="text-xs text-zinc-500">{tr('To')}
        <input class="input mt-1 w-full disabled:opacity-50" type="time" bind:value={form.end} disabled={running} />
      </label>
    </div>
    {#if !running && minutes > 0}<p class="-mt-1 text-xs text-zinc-500">{minutes >= 60 ? tr('{h} h {m} min', { h: Math.floor(minutes / 60), m: minutes % 60 }) : tr('{m} min', { m: minutes })}</p>{/if}
    <input class="input" placeholder={tr('Note (optional)')} bind:value={form.note} aria-label={tr('Note')} />
    {#if error}<p class="text-sm text-rose-400">{error}</p>{/if}
    <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
  </form>
  {#snippet footer()}
    {#if !isNew}<button type="button" class="btn btn-danger mr-auto text-sm" onclick={remove}>{tr('Delete')}</button>{/if}
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>{tr('Cancel')}</button>
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving}>{saving ? tr('Saving…') : tr('Save')}</button>
  {/snippet}
</Modal>
