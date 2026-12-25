<script>
  // A reminder (a to-do from a synced calendar) opened in the Calendar: what,
  // when, which list, notes — and tick it off. On a CalDAV account that's
  // written back, so it's done on the phone too; a repeating reminder moves on
  // to its next date. Reminders from feeds are read-only.
  import { loc, tr } from '../../i18n/index.js';
  import Modal from '../Modal.svelte';
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';

  // event: the calendar item (/api/events) with its .reminder
  let { open = $bindable(false), event = null, onsaved = () => {} } = $props();

  const r = $derived(event?.reminder || null);
  let busy = $state(false);
  let error = $state('');
  let note = $state('');

  $effect(() => {
    if (open) {
      error = '';
      note = '';
    }
  });

  const when = $derived.by(() => {
    if (!r?.due) return '';
    const d = new Date(r.all_day ? `${r.due.slice(0, 10)}T12:00:00` : r.due);
    const day = d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' });
    return r.all_day ? day : `${day}, ${d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })}`;
  });

  async function toggle() {
    busy = true;
    error = '';
    try {
      const res = await api.patch(`/api/reminders/${r.id}`, { done: !r.done });
      if (res.advanced_to) {
        note = tr('Done — it repeats, so it\'s now due {date}.', { date: new Date(res.advanced_to).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short' }) });
        onsaved();
        setTimeout(() => (open = false), 1600);
      } else {
        open = false;
        onsaved();
      }
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open title={tr('Reminder')} size="sm">
  {#if r}
    <div class="space-y-3">
      <div class="flex items-start gap-2.5">
        <span class="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md ring-1 {r.done ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/40' : 'ring-zinc-500'}">
          {#if r.done}<Icon name="check" cls="w-3.5 h-3.5" />{/if}
        </span>
        <div class="min-w-0">
          <p class="text-[15px] font-medium text-zinc-100 {r.done ? 'line-through opacity-70' : ''}">{r.title}</p>
          {#if when}<p class="mt-0.5 text-[13px] text-zinc-400">{when}{#if r.recurring} {tr('· repeats')}{/if}</p>{/if}
        </div>
      </div>
      <p class="flex items-center gap-1.5 text-xs text-zinc-500">
        <span class="h-2 w-2 rounded-full" style="background: {event.calendar_color}"></span>{event.calendar_name}
      </p>
      {#if event.description}<p class="whitespace-pre-wrap rounded-lg bg-zinc-800/50 px-3 py-2 text-[13px] text-zinc-300">{event.description}</p>{/if}
      {#if note}<p class="text-sm text-emerald-300" role="status">{note}</p>{/if}
      {#if error}<p class="text-sm text-rose-400" role="alert">{error}</p>{/if}
      <div class="flex justify-end gap-2 pt-1">
        {#if r.writable}
          <button type="button" class="btn {r.done ? 'btn-ghost ring-1 ring-zinc-700' : 'btn-primary'}" onclick={toggle} disabled={busy || !!note}>
            <Icon name={r.done ? 'undo' : 'check'} cls="w-4 h-4" />{r.done ? tr('Mark as not done') : tr('Mark as done')}
          </button>
        {:else}
          <p class="mr-auto text-xs text-zinc-500">{tr('From a read-only feed — tick it off where it comes from.')}</p>
          <button type="button" class="btn btn-ghost" onclick={() => (open = false)}>{tr('Close')}</button>
        {/if}
      </div>
    </div>
  {/if}
</Modal>
