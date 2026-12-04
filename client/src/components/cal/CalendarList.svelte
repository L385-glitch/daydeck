<script>
  import { confirmDialog, promptDialog } from '../../lib/dialog.svelte.js';
  // All calendars (CalDAV and ICS feeds): colour, show/hide, study flag, sync,
  // remove, and adding a read-only ICS feed (e.g. a Google Calendar link).
  // The study flag ("Study" with the book) is easy to miss, so: it's labelled,
  // a hint asks for it while no calendar has it, and a freshly added feed asks
  // "Is this your university timetable?".
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';

  let { onchange = () => {} } = $props();

  const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7', '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#71717a', '#64748b'];

  let calendars = $state([]);
  let pickerFor = $state(null);
  let syncingId = $state(null);
  let msg = $state(null); // { text, error }
  let adding = $state(false);
  let feed = $state({ name: '', url: '', color: COLORS[1] });
  let busy = $state(false);
  let askStudy = $state(null); // a just-added calendar: "is this your timetable?"
  const hasStudy = $derived(calendars.some((c) => c.is_study));

  async function load() {
    calendars = await api.get('/api/calendars').catch(() => calendars);
  }
  load();

  const say = (text, error = false) => (msg = { text, error });

  async function patch(cal, body, revert) {
    try {
      await api.patch(`/api/calendars/${cal.id}`, body);
      await onchange();
    } catch (e) {
      revert();
      say(e.message, true);
    }
  }
  function setColor(cal, color) {
    const old = cal.color;
    cal.color = color;
    pickerFor = null;
    patch(cal, { color }, () => (cal.color = old));
  }
  function toggle(cal) {
    cal.enabled = cal.enabled ? 0 : 1;
    patch(cal, { enabled: !!cal.enabled }, () => (cal.enabled = cal.enabled ? 0 : 1));
  }
  async function toggleStudy(cal) {
    const was = !!cal.is_study;
    cal.is_study = !was;
    await patch(cal, { study: !was }, () => (cal.is_study = was));
    askStudy = null;
    if (!was) say(`Study imports your courses from “${cal.name}” — open Study to see them.`);
    await load(); // only one calendar can be the study calendar
  }
  async function sync(cal) {
    syncingId = cal.id;
    try {
      const r = await api.post(`/api/calendars/${cal.id}/sync`);
      say(r.queued ? 'Offline: the sync runs when Daydeck is reachable again' : `Synced ${r.count} events from ${cal.name}`);
      await load();
      await onchange();
    } catch (e) {
      say(`Sync failed: ${e.message}`, true);
      await load();
    } finally {
      syncingId = null;
    }
  }
  async function remove(cal) {
    if (!(await confirmDialog({ title: `Remove "${cal.name}"?`, message: `Its events disappear from Daydeck; ${cal.kind === 'caldav' ? 'the calendar itself stays on the server' : 'the feed itself is not affected'}.`, confirmLabel: 'Remove', danger: true }))) return;
    try {
      await api.del(`/api/calendars/${cal.id}`);
      await load();
      await onchange();
    } catch (e) {
      say(e.message, true);
    }
  }
  async function addFeed(e) {
    e.preventDefault();
    busy = true;
    try {
      const added = await api.post('/api/calendars', { name: feed.name.trim(), url: feed.url.trim(), color: feed.color });
      feed = { name: '', url: '', color: COLORS[1] };
      adding = false;
      say('Feed added');
      await load();
      if (!hasStudy && added?.id) askStudy = calendars.find((c) => c.id === added.id) || null;
      await onchange();
    } catch (err) {
      say(err.message, true);
    } finally {
      busy = false;
    }
  }
</script>

<div class="space-y-2">
  <h3 class="text-[13px] font-semibold text-zinc-200">Calendars</h3>
  {#if askStudy}
    <div class="flex flex-wrap items-center gap-2 rounded-xl bg-indigo-500/10 px-3 py-2.5 ring-1 ring-indigo-500/30" role="status">
      <Icon name="book" cls="w-4 h-4 shrink-0 text-indigo-300" />
      <p class="min-w-0 flex-1 text-[12.5px] text-zinc-200">Is “{askStudy.name}” your university timetable? Study can import your courses from it.</p>
      <button type="button" class="btn btn-primary !py-1 text-xs" onclick={() => toggleStudy(askStudy)}>Yes, use it for Study</button>
      <button type="button" class="btn btn-ghost !py-1 text-xs" onclick={() => (askStudy = null)}>No</button>
    </div>
  {:else if calendars.length && !hasStudy}
    <p class="flex items-start gap-2 rounded-xl bg-zinc-800/50 px-3 py-2 text-[12px] leading-snug text-zinc-400 ring-1 ring-zinc-700/60">
      <Icon name="book" cls="mt-0.5 w-3.5 h-3.5 shrink-0 text-indigo-300" />
      <span>Studying? Press <span class="font-medium text-zinc-200">Study</span> next to your university timetable — Study then imports your courses from it.</span>
    </p>
  {/if}
  <div class="divide-y divide-zinc-800 overflow-hidden rounded-xl bg-zinc-800/40 ring-1 ring-zinc-800">
    {#each calendars as cal (cal.id)}
      <div class={cal.enabled ? '' : 'opacity-50'}>
        <div class="flex items-center gap-2.5 px-3 py-2">
          <button
            type="button"
            class="h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-zinc-400/20 hover:scale-110"
            style="background: {cal.color}"
            title="Change colour"
            aria-label="Change colour of {cal.name}"
            onclick={() => (pickerFor = pickerFor === cal.id ? null : cal.id)}
          ></button>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13px] text-zinc-200">{cal.name}</p>
            <p class="truncate text-[11px] {cal.last_error ? 'text-red-400' : 'text-zinc-500'}">
              {cal.last_error || (cal.todos_only ? 'Reminders list (CalDAV) — tick them off in Daydeck' : `${cal.kind === 'caldav' ? 'CalDAV' : 'Read-only feed'}, ${cal.event_count ?? 0} events`)}
            </p>
          </div>
          <button class="btn btn-ghost !p-1.5" title={cal.enabled ? 'Hide everywhere' : 'Show again'} aria-label={cal.enabled ? `Hide ${cal.name}` : `Show ${cal.name}`} onclick={() => toggle(cal)}>
            <Icon name={cal.enabled ? 'check' : 'x'} cls="w-3.5 h-3.5" />
          </button>
          {#if !cal.todos_only}
          <button
            class="btn btn-ghost !px-2 !py-1 text-xs {cal.is_study ? '!text-indigo-200 bg-indigo-500/15 ring-1 ring-indigo-500/40' : 'text-zinc-400'}"
            title={cal.is_study ? 'Study imports courses from this calendar — click to stop' : 'Use this calendar for Study: import your courses from it'}
            aria-label={cal.is_study ? `Study imports courses from ${cal.name}` : `Use ${cal.name} for Study`}
            aria-pressed={!!cal.is_study}
            onclick={() => toggleStudy(cal)}
          >
            <Icon name="book" cls="w-3.5 h-3.5" />Study
          </button>
          {/if}
          <button class="btn btn-ghost !px-2 !py-1 text-xs" disabled={syncingId === cal.id} onclick={() => sync(cal)}>{syncingId === cal.id ? 'Syncing…' : 'Sync'}</button>
          <button class="btn btn-ghost !p-1.5 hover:!text-red-300" title="Remove from Daydeck" aria-label="Remove {cal.name}" onclick={() => remove(cal)}>
            <Icon name="trash" cls="w-3.5 h-3.5" />
          </button>
        </div>
        {#if pickerFor === cal.id}
          <div class="flex flex-wrap gap-1.5 px-3 pb-2.5">
            {#each COLORS as c (c)}
              <button
                type="button"
                class="h-5 w-5 rounded-full ring-2 {cal.color === c ? 'ring-zinc-300' : 'ring-transparent hover:scale-105'}"
                style="background: {c}"
                aria-label="Colour {c}"
                onclick={() => setColor(cal, c)}
              ></button>
            {/each}
          </div>
        {/if}
      </div>
    {:else}
      <p class="px-3 py-2.5 text-[13px] text-zinc-500">No calendars yet.</p>
    {/each}
  </div>

  {#if adding}
    <form class="space-y-2 rounded-xl bg-zinc-800/40 p-3 ring-1 ring-zinc-800" onsubmit={addFeed}>
      <p class="text-[11px] leading-4 text-zinc-500">
        A read-only ICS link, e.g. Google Calendar → the calendar's settings → Integrate calendar → Secret address in iCal format.
      </p>
      <input class="input w-full !py-1.5 text-[13px]" placeholder="Name" bind:value={feed.name} required />
      <input class="input w-full !py-1.5 font-mono text-xs" placeholder="https://…/calendar.ics (webcal:// works too)" bind:value={feed.url} required />
      <div class="flex items-center gap-1.5">
        {#each COLORS.slice(0, 8) as c (c)}
          <button type="button" class="h-5 w-5 rounded-full ring-2 {feed.color === c ? 'ring-zinc-300' : 'ring-transparent'}" style="background: {c}" aria-label="Colour {c}" onclick={() => (feed.color = c)}></button>
        {/each}
        <button type="button" class="btn btn-ghost ml-auto !py-1 text-xs" onclick={() => (adding = false)}>Cancel</button>
        <button class="btn btn-primary !py-1 text-xs" disabled={busy || !feed.name.trim() || !feed.url.trim()}>Add feed</button>
      </div>
    </form>
  {:else}
    <button class="btn btn-ghost !px-1 text-xs text-zinc-400" onclick={() => (adding = true)}>
      <Icon name="plus" cls="w-3.5 h-3.5" /> Add a calendar feed (ICS)
    </button>
  {/if}
  {#if msg}<p class="text-xs {msg.error ? 'text-red-400' : 'text-emerald-400'}">{msg.text}</p>{/if}
</div>
