// Saving and deleting a task from its window (components/TaskDialog.svelte),
// shared by the pages that open it: Tasks, and Quests → Home and Quests.
import { tr } from '../i18n/index.js';
import { SvelteSet } from 'svelte/reactivity';
import { api } from './api.js';
import { deferred, toast } from './toast.svelte.js';
import { taskTitle } from './util.js';

/** Deleted here, but only removed on the server once their Undo notice is gone: lists leave these ids out. */
export const removedTasks = new SvelteSet();

/** Delete a task with a few seconds to undo it. `reload`: the page's own load. */
export function removeTask(t, reload = () => {}) {
  removedTasks.add(t.id);
  const back = () => (removedTasks.delete(t.id), reload());
  deferred({
    text: tr('Deleted “{title}”', { title: taskTitle(t) }),
    commit: () =>
      api.del(`/api/tasks/${t.id}`).catch((e) => {
        back(); // still there
        throw e;
      }),
    undo: back,
  });
}

const mins = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** Study entries can have an end time: it moves along with the start. */
export function movedEnd(t, time) {
  const was = t.due?.slice(11, 16);
  if (!t.due_end || !time || !was) return null;
  const end = Math.min(23 * 60 + 59, mins(t.due_end) + mins(time) - mins(was));
  return end > mins(time) ? `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` : null;
}

/** Save an edited task. draft: { title, notes, date, time, repeat, kind, quest_id? }. */
export async function saveTask(t, draft) {
  const time = draft.date ? draft.time : '';
  const r = await api.patch(`/api/tasks/${t.id}`, {
    title: draft.title.trim() || t.title,
    notes: draft.notes,
    due: draft.date ? `${draft.date}${time ? `T${time}` : ''}` : null,
    ...(t.due_end ? { due_end: movedEnd(t, time) } : {}),
    repeat: draft.repeat || null,
    kind: draft.kind,
    ...('quest_id' in draft ? { quest_id: draft.quest_id } : {}),
  });
  if (r?.reminder_error) toast({ text: tr('Saved here, but the calendar reminder wasn’t changed: {reminder_error}', { reminder_error: r.reminder_error }), error: true });
  return r;
}
