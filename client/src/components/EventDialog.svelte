<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';

  // Event create/edit dialog. mode 'create' requires calendar selection;
  // recurring CalDAV occurrences and non-CalDAV rows open read-only.
  let { open = $bindable(false), event = null, calendars = [], defaultDate = null, onsaved = () => {} } = $props();

  let form = $state({});
  let saving = $state(false);
  let error = $state('');

  // Local helpers -------------------------------------------------------------
  function toLocalParts(iso) {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return {
      date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      time: `${p(d.getHours())}:${p(d.getMinutes())}`,
    };
  }
  function fromLocalParts(dateStr, timeStr) {
    // "YYYY-MM-DD" + "HH:MM" (local wall time) → UTC ISO the server understands.
    const d = new Date(`${dateStr}T${timeStr || '00:00'}:00`);
    return d.toISOString();
  }

  $effect(() => {
    if (!open) return;
    error = '';
    const ev = event;
    if (ev && !ev.__new) {
      const s = toLocalParts(ev.start);
      const e = ev.end ? toLocalParts(ev.end) : s;
      const allDay = !!ev.all_day;
      form = {
        title: ev.title || '',
        date: s.date,
        time: s.time,
        enddate: e.date,
        endtime: e.time,
        all_day: allDay,
        location: ev.location || '',
        description: ev.description || '',
        calendar_id: ev.calendar_id,
      };
    } else {
      const selectable = calendars.filter((c) => c.kind === 'caldav' && c.enabled !== 0);
      form = {
        title: '',
        date: defaultDate || new Date().toISOString().slice(0, 10),
        time: '09:00',
        enddate: defaultDate || new Date().toISOString().slice(0, 10),
        endtime: '10:00',
        all_day: false,
        location: '',
        description: '',
        calendar_id: selectable.length ? selectable[0].id : null,
      };
    }
  });

  const isCreate = $derived(!event || event.__new);
  const editable = $derived(
    isCreate
      ? calendars.some((c) => c.kind === 'caldav' && c.enabled !== 0)
      : event.calendar_kind === 'caldav' && !event.readonly
  );
  const isRecurring = $derived(!isCreate && !!event.readonly);
  const calOptions = $derived(calendars.filter((c) => c.kind === 'caldav' && c.enabled !== 0));

  async function save() {
    saving = true;
    error = '';
    try {
      const body = {
        title: form.title.trim() || '(no title)',
        all_day: !!form.all_day,
        description: form.description,
        location: form.location,
      };
      if (form.all_day) {
        body.start = form.date;
        body.end = form.enddate;
      } else {
        body.start = fromLocalParts(form.date, form.time);
        body.end = fromLocalParts(form.enddate || form.date, form.endtime || form.time);
      }
      if (isCreate) {
        body.calendar_id = form.calendar_id;
        await api.post('/api/events', body);
      } else {
        await api.patch(`/api/events/${event.id}`, body);
      }
      open = false;
      await onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  async function deleteEvent() {
    if (!event || isCreate) return;
    saving = true;
    error = '';
    try {
      await api.del(`/api/events/${event.id}`);
      open = false;
      await onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') open = false;
  }
</script>

<svelte:window onkeydown={onKey} />

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    onclick={(e) => e.target === e.currentTarget && (open = false)}
    onkeydown={(e) => e.key === 'Escape' && (open = false)}
    tabindex="-1"
  >
    <div class="card w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-semibold text-zinc-200">{isCreate ? 'New event' : (event?.title || 'Event')}</h2>
        <button class="btn btn-ghost px-1.5" onclick={() => (open = false)} aria-label="Close"><Icon name="x" cls="w-4 h-4" /></button>
      </div>

      {#if !editable}
        <p class="text-xs text-amber-400/90 bg-amber-500/10 ring-1 ring-amber-500/20 rounded-lg px-3 py-2">
          {#if isCreate}
            No CalDAV calendar connected yet — events can only be created in a CalDAV calendar. Open the gear icon below the calendar list to connect openCloud/Radicale first.
          {:else if isRecurring}
            This is a recurring event — edit it in your synced calendar app (Apple/Google) for now. Occurrences shown here are read-only.
          {:else}
            This event lives in another calendar feed and cannot be edited from here.
          {/if}
        </p>
      {/if}

      {#if editable}
        <input class="input" placeholder="Title" bind:value={form.title} autofocus />

        <label class="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" class="accent-indigo-500" bind:checked={form.all_day} />
          All day
        </label>

        <div class="grid grid-cols-2 gap-2">
          <label class="text-[11px] text-zinc-500 space-y-1">
            Start
            <input class="input" type="date" bind:value={form.date} />
          </label>
          {#if !form.all_day}
            <label class="text-[11px] text-zinc-500 space-y-1">
              From
              <input class="input" type="time" bind:value={form.time} />
            </label>
          {/if}
        </div>
        <div class="grid grid-cols-2 gap-2">
          <label class="text-[11px] text-zinc-500 space-y-1">
            End
            <input class="input" type="date" bind:value={form.enddate} />
          </label>
          {#if !form.all_day}
            <label class="text-[11px] text-zinc-500 space-y-1">
              To
              <input class="input" type="time" bind:value={form.endtime} />
            </label>
          {/if}
        </div>

        {#if isCreate}
          <label class="block text-[11px] text-zinc-500 space-y-1">
            Calendar
            <select class="input" bind:value={form.calendar_id}>
              {#each calOptions as c (c.id)}
                <option value={c.id}>{c.name}</option>
              {/each}
            </select>
          </label>
        {/if}

        <input class="input" placeholder="Location" bind:value={form.location} />
        <textarea class="input min-h-16 resize-y" placeholder="Notes" bind:value={form.description}></textarea>
      {:else}
        <div class="text-sm text-zinc-300 space-y-1">
          <p class="font-medium">{event?.title}</p>
          {#if event?.location}<p class="text-xs text-zinc-500">{event.location}</p>{/if}
          {#if event?.description}<p class="text-xs text-zinc-500 whitespace-pre-line">{event.description}</p>{/if}
        </div>
      {/if}

      {#if error}
        <p class="text-xs text-red-400">{error}</p>
      {/if}

      <div class="flex items-center justify-between pt-1">
        {#if !isCreate && editable}
          <button class="btn btn-ghost text-red-400 hover:text-red-300 text-xs" onclick={deleteEvent} disabled={saving}>Delete</button>
        {:else}
          <span></span>
        {/if}
        {#if editable}
          <button class="btn btn-primary text-xs" onclick={save} disabled={saving || !form.title?.trim()}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}
