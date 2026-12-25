<script>
  // After a timer on a quest alone (no task) is stopped by hand: "What did
  // you work on?". The answer becomes a done task in that quest and the time
  // is linked to it — unplanned work turns into a task afterwards, so quests
  // get split into tasks without planning everything up front. Skip keeps the
  // time on the quest as it is. Mounted once by the shell (Quests on).
  import { tr } from '../../i18n/index.js';
  import Modal from '../Modal.svelte';
  import { afterStop, logEntryAsTask } from '../../lib/quests.svelte.js';
  import { fmtDuration } from '../../lib/util.js';

  let title = $state('');
  let saving = $state(false);
  let error = $state('');

  const entry = $derived(afterStop.entry);
  const secs = $derived(entry ? (Date.parse(entry.ended_at) - Date.parse(entry.started_at)) / 1000 : 0);

  let open = $state(false);
  $effect(() => {
    if (entry) {
      title = '';
      error = '';
      open = true;
    }
  });

  function close() {
    open = false;
    afterStop.entry = null;
  }

  async function save(e) {
    e.preventDefault();
    const t = title.trim();
    if (!t || saving) return;
    saving = true;
    error = '';
    try {
      await logEntryAsTask(entry, t);
      close();
    } catch (err) {
      error = tr('Couldn’t save it: {message}', { message: err.message });
    } finally {
      saving = false;
    }
  }
</script>

<Modal {open} onclose={close} title={tr('What did you work on?')} size="sm">
  {#if entry}
    <form onsubmit={save}>
      <p class="text-[13px] text-zinc-400">
        {tr('{time} on', { time: fmtDuration(secs * 1000) })}
        <span class="inline-flex items-center gap-1.5 text-zinc-200">
          <span class="h-2 w-2 rounded-full" style="background: {entry.quest_color || '#6366f1'}"></span>{entry.quest_title || entry.title}
        </span>
      </p>
      <input class="input mt-3 w-full" placeholder={tr('e.g. Read two papers on X')} bind:value={title} aria-label={tr('What you worked on')} autocomplete="off" />
      <p class="mt-2 text-[11px] text-zinc-500">{tr('Saved as a done task in this quest, with the time on it.')}</p>
      {#if error}<p class="mt-2 text-xs text-rose-400" role="alert">{error}</p>{/if}
      <div class="mt-4 flex justify-end gap-2">
        <button type="button" class="btn btn-ghost text-sm" onclick={close}>{tr('Skip')}</button>
        <button type="submit" class="btn btn-primary text-sm" disabled={!title.trim() || saving}>{saving ? tr('Saving…') : tr('Save as done task')}</button>
      </div>
    </form>
  {/if}
</Modal>
