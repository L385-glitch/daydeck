<script>
  import { tr } from '../../i18n/index.js';
  import { confirmDialog, promptDialog } from '../../lib/dialog.svelte.js';
  // All calendars (CalDAV and ICS feeds): colour, show/hide, study flag, sync,
  // remove, and the form for adding a calendar link (a read-only ICS feed, e.g.
  // from Google Calendar). CalDavDialog opens that form (`adding`).
  // The study flag ("Study" with the book) is easy to miss, so: it's labelled,
  // a hint asks for it while no calendar has it, and a freshly added feed asks
  // "Is this your university timetable?".
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';

  //   feedName  a name to start with (the calendar guide knows it)
  //   version   change it to load the list again
  //   onhelp    "Where do I find the link?"
  let { onchange = () => {}, adding = $bindable(false), feedName = '', version = 0, onhelp = null } = $props();

  const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7', '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#71717a', '#64748b'];

  let calendars = $state([]);
  let pickerFor = $state(null); // the calendar being edited: name, link, colour
  let edit = $state({ name: '', url: '' });
  let syncingId = $state(null);
  let msg = $state(null); // { text, error }
  let feed = $state({ name: feedName, url: '', color: COLORS[1] });
  let busy = $state(false);
  let askStudy = $state(null); // a just-added calendar: "is this your timetable?"
  const hasStudy = $derived(calendars.some((c) => c.is_study));

  async function load() {
    calendars = await api.get('/api/calendars').catch(() => calendars);
  }
  $effect(() => {
    void version;
    load();
  });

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
  function openEdit(cal) {
    pickerFor = pickerFor === cal.id ? null : cal.id;
    edit = { name: cal.name, url: cal.url };
    msg = null;
  }
  async function saveEdit(e, cal) {
    e.preventDefault();
    const body = {};
    if (edit.name.trim() && edit.name.trim() !== cal.name) body.name = edit.name.trim();
    if (cal.kind !== 'caldav' && edit.url.trim() && edit.url.trim() !== cal.url) body.url = edit.url.trim();
    if (!Object.keys(body).length) return (pickerFor = null);
    busy = true;
    try {
      await api.patch(`/api/calendars/${cal.id}`, body);
      pickerFor = null;
      say(body.url ? tr('Link changed') : tr('Saved'));
      await load();
      await onchange();
    } catch (err) {
      say(err.message, true);
    } finally {
      busy = false;
    }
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
    if (!was) say(tr('Study now creates your courses from “{name}”. Open Study to see them.', { name: cal.name }));
    await load(); // only one calendar can be the study calendar
  }
  async function sync(cal) {
    syncingId = cal.id;
    try {
      const r = await api.post(`/api/calendars/${cal.id}/sync`);
      say(r.queued ? tr('Offline: the sync runs when Daydeck is reachable again') : tr('Synced {count} events from {name}', { count: r.count, name: cal.name }));
      await load();
      await onchange();
    } catch (e) {
      say(tr('Sync failed: {message}', { message: e.message }), true);
      await load();
    } finally {
      syncingId = null;
    }
  }
  async function remove(cal) {
    if (!(await confirmDialog({ title: tr('Remove "{name}"?', { name: cal.name }), message: cal.kind === 'caldav' ? tr('Its events disappear from Daydeck; the calendar itself stays on the server.') : tr('Its events disappear from Daydeck; the feed itself is not affected.'), confirmLabel: tr('Remove'), danger: true }))) return;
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
      if (added?.error) say(tr('Added, but Daydeck couldn’t load it: {error}. Check the link.', { error: added.error }), true);
      else say(tr('“{name}” added', { name: added?.name || tr('Calendar') }));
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
  {#if askStudy}
    <div class="rounded-xl bg-indigo-500/10 px-3.5 py-3 ring-1 ring-indigo-500/30" role="status">
      <p class="flex items-start gap-2 text-[13px] leading-5 text-zinc-200">
        <Icon name="book" cls="mt-0.5 w-4 h-4 shrink-0 text-indigo-300" />
        <span>{tr('Is “{name}” your university timetable? Study can create your courses from it.', { name: askStudy.name })}</span>
      </p>
      <div class="mt-2 flex gap-2 pl-6">
        <button type="button" class="btn btn-primary !py-1.5 text-xs" onclick={() => toggleStudy(askStudy)}>{tr('Yes, use it for Study')}</button>
        <button type="button" class="btn btn-ghost !py-1.5 text-xs" onclick={() => (askStudy = null)}>{tr('No')}</button>
      </div>
    </div>
  {:else if calendars.length && !hasStudy}
    <p class="flex items-start gap-2 rounded-xl bg-zinc-800/50 px-3 py-2 text-[12px] leading-snug text-zinc-400 ring-1 ring-zinc-700/60">
      <Icon name="book" cls="mt-0.5 w-3.5 h-3.5 shrink-0 text-indigo-300" />
      <span>{tr('Is one of these your university timetable? Press')} <span class="font-medium text-zinc-200">{tr('Study')}</span> {tr('next to it to get your courses.')}</span>
    </p>
  {/if}
  {#if calendars.length}
  <div class="divide-y divide-zinc-800 overflow-hidden rounded-xl bg-zinc-800/40 ring-1 ring-zinc-800">
    {#each calendars as cal (cal.id)}
      <div class={cal.enabled ? '' : 'opacity-50'}>
        <div class="flex items-center gap-2.5 px-3 py-2">
          <button
            type="button"
            class="h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-zinc-400/20 hover:scale-110"
            style="background: {cal.color}"
            title={tr('Change colour')}
            aria-label={tr('Change colour of {name}', { name: cal.name })}
            onclick={() => openEdit(cal)}
          ></button>
          <div class="min-w-0 flex-1">
            <button
              type="button"
              class="group flex max-w-full items-center gap-1.5 text-left text-[13px] text-zinc-200 hover:text-white"
              title={cal.kind === 'caldav' ? tr('Rename') : tr('Rename or change the link')}
              aria-label={tr('Edit {name}', { name: cal.name })}
              aria-expanded={pickerFor === cal.id}
              onclick={() => openEdit(cal)}
            ><span class="truncate">{cal.name}</span><Icon name="edit" cls="w-3 h-3 shrink-0 text-zinc-500 group-hover:text-zinc-300" /></button>
            <p class="truncate text-[11px] {cal.last_error ? 'text-red-400' : 'text-zinc-500'}">
              {cal.last_error || (cal.todos_only ? tr('Reminders') : `${cal.event_count === 1 ? tr('1 event') : tr('{event_count} events', { event_count: cal.event_count ?? 0 })}${cal.kind === 'caldav' ? '' : `, ${tr('view only')}`}`)}
            </p>
          </div>
          <button class="btn btn-ghost !p-1.5" title={cal.enabled ? tr('Hide everywhere') : tr('Show again')} aria-label={cal.enabled ? tr('Hide {name}', { name: cal.name }) : tr('Show {name}', { name: cal.name })} onclick={() => toggle(cal)}>
            <Icon name={cal.enabled ? 'check' : 'x'} cls="w-3.5 h-3.5" />
          </button>
          {#if !cal.todos_only}
          <button
            class="btn btn-ghost !px-2 !py-1 text-xs {cal.is_study ? '!text-indigo-200 bg-indigo-500/15 ring-1 ring-indigo-500/40' : 'text-zinc-400'}"
            title={cal.is_study ? tr('Study imports courses from this calendar — click to stop') : tr('Use this calendar for Study: import your courses from it')}
            aria-label={cal.is_study ? tr('Study imports courses from {name}', { name: cal.name }) : tr('Use {name} for Study', { name: cal.name })}
            aria-pressed={!!cal.is_study}
            onclick={() => toggleStudy(cal)}
          >
            <Icon name="book" cls="w-3.5 h-3.5" />{tr('Study')}
          </button>
          {/if}
          <button class="btn btn-ghost !px-2 !py-1 text-xs" disabled={syncingId === cal.id} onclick={() => sync(cal)}>{syncingId === cal.id ? tr('Syncing…') : tr('Sync')}</button>
          <button class="btn btn-ghost !p-1.5 hover:!text-red-300" title={tr('Remove from Daydeck')} aria-label={tr('Remove {name}', { name: cal.name })} onclick={() => remove(cal)}>
            <Icon name="trash" cls="w-3.5 h-3.5" />
          </button>
        </div>
        {#if pickerFor === cal.id}
          <form class="space-y-2 px-3 pb-2.5" onsubmit={(e) => saveEdit(e, cal)}>
            <label class="block space-y-1 text-xs text-zinc-400">
              {tr('Name')}
              <input class="input w-full !py-1.5" bind:value={edit.name} required maxlength="120" />
            </label>
            {#if cal.kind !== 'caldav'}
              <label class="block space-y-1 text-xs text-zinc-400">
                {tr('Calendar link')}
                <input class="input w-full !py-1.5 font-mono text-xs" bind:value={edit.url} required />
              </label>
            {/if}
            <div class="flex justify-end gap-2">
              <button type="button" class="btn btn-ghost !py-1.5 text-xs" onclick={() => (pickerFor = null)}>{tr('Cancel')}</button>
              <button class="btn btn-primary !py-1.5 text-xs" disabled={busy || !edit.name.trim()}>{busy ? tr('Checking…') : tr('Save')}</button>
            </div>
          </form>
          <div class="flex flex-wrap gap-1.5 px-3 pb-2.5">
            {#each COLORS as c (c)}
              <button
                type="button"
                class="h-5 w-5 rounded-full ring-2 {cal.color === c ? 'ring-zinc-300' : 'ring-transparent hover:scale-105'}"
                style="background: {c}"
                aria-label={tr('Colour {c}', { c })}
                onclick={() => setColor(cal, c)}
              ></button>
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>
  {/if}

  {#if adding}
    <form class="space-y-3 rounded-xl bg-zinc-800/40 p-3.5 ring-1 ring-zinc-700" onsubmit={addFeed}>
      <div class="space-y-1 text-xs font-medium text-zinc-300">
        <div class="flex items-center justify-between gap-2">
          <label for="dd-feed-url">{tr('Calendar link')}</label>
          {#if onhelp}<button type="button" class="tap font-normal text-indigo-300 hover:text-indigo-200" onclick={onhelp}>{tr('Where do I find it?')}</button>{/if}
        </div>
        <!-- svelte-ignore a11y_autofocus -->
        <input id="dd-feed-url" class="input w-full font-mono text-xs" placeholder={tr('https://… or webcal://…')} bind:value={feed.url} required autofocus data-autofocus />
      </div>
      <label class="block space-y-1 text-xs font-medium text-zinc-300">
        {tr('Name')}
        <input class="input w-full" placeholder={tr('e.g. Personal')} bind:value={feed.name} required />
      </label>
      <div class="flex flex-wrap items-center gap-2" role="group" aria-label={tr('Colour')}>
        {#each COLORS.slice(0, 8) as c (c)}
          <button type="button" class="h-6 w-6 rounded-full ring-2 {feed.color === c ? 'ring-zinc-100' : 'ring-transparent'}" style="background: {c}" aria-label={tr('Colour {c}', { c })} aria-pressed={feed.color === c} onclick={() => (feed.color = c)}></button>
        {/each}
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-ghost text-[13px]" onclick={() => (adding = false)}>{tr('Cancel')}</button>
        <button class="btn btn-primary text-[13px]" disabled={busy || !feed.name.trim() || !feed.url.trim()}>{busy ? tr('Adding…') : tr('Add calendar')}</button>
      </div>
    </form>
  {/if}
  {#if msg}<p class="text-xs {msg.error ? 'text-red-400' : 'text-emerald-400'}">{msg.text}</p>{/if}
</div>
