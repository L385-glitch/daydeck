<script>
  // "Add your course timetable": the calendar feed Study runs on. Adds an ICS
  // feed and marks it for Study in one go (POST /api/calendars, then
  // PATCH { study: true }), or marks a calendar that's already there.
  // Used by the first-launch screen (Welcome, step "Timetable") and on the
  // Study page while no calendar is marked for Study.
  //   hint      where students of the chosen degree find the feed (template's calendarHint;
  //             without it, the current program's template is asked)
  //   guide     animated guide for the degree's school ('fhnw'; same fallback)
  //   onChange  called after a calendar was added or marked
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import FhnwTimetableGuide from './FhnwTimetableGuide.svelte';
  import { api } from '../lib/api.js';

  let { hint = '', guide = '', onChange = () => {} } = $props();

  // The current program's template may know where its students find the feed.
  let fromProgram = $state({ hint: '', guide: '' });
  api
    .get('/api/study/program')
    .then((p) => {
      const t = p.templates?.find((x) => x.id === p.program?.template);
      if (t) fromProgram = { hint: t.calendarHint || '', guide: t.calendarGuide || '' };
    })
    .catch(() => {});
  const shownHint = $derived(hint || fromProgram.hint);
  const shownGuide = $derived(guide || fromProgram.guide);

  let calendars = $state(null); // null = loading
  let url = $state('');
  let name = $state(tr('Timetable'));
  let busy = $state(false);
  let error = $state('');
  let warning = $state('');
  let changing = $state(false);

  const studyCal = $derived(calendars?.find((c) => c.is_study) || null);
  const others = $derived((calendars || []).filter((c) => !c.is_study));

  async function load() {
    try {
      calendars = (await api.get('/api/calendars')).filter((c) => !c.todos_only);
    } catch (e) {
      calendars = [];
      error = e.message;
    }
  }
  load();

  async function markForStudy(cal) {
    busy = true;
    error = '';
    try {
      await api.patch(`/api/calendars/${cal.id}`, { study: true });
      changing = false;
      await load();
      await onChange();
    } catch (e) {
      error = e.message;
    } finally {
      busy = false;
    }
  }

  async function add(e) {
    e.preventDefault();
    busy = true;
    error = '';
    warning = '';
    try {
      const added = await api.post('/api/calendars', { name: name.trim() || tr('Timetable'), url: url.trim() });
      if (added?.error) warning = tr('Added, but the first sync failed: {error}. Check the link in Calendar → Calendar accounts.', { error: added.error });
      if (added?.id) await api.patch(`/api/calendars/${added.id}`, { study: true });
      url = '';
      changing = false;
      await load();
      await onChange();
    } catch (err) {
      error = err.message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="space-y-3">
  {#if calendars === null}
    <p class="text-xs text-zinc-500">{tr('Loading…')}</p>
  {:else if studyCal && !changing}
    <div class="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-3 ring-1 ring-emerald-500/30">
      <Icon name="check" cls="w-4 h-4 shrink-0 text-emerald-300" />
      <p class="min-w-0 flex-1 text-[13px] text-zinc-200">
        {tr('Study uses')} <span class="font-medium">“{studyCal.name}”</span>
        <span class="text-zinc-400">· {studyCal.last_error ? tr('sync failed — check the link') : tr('{event_count} events', { event_count: studyCal.event_count ?? 0 })}</span>
      </p>
      <button type="button" class="btn btn-ghost !py-1 text-xs text-zinc-400" onclick={() => (changing = true)}>{tr('Use a different one')}</button>
    </div>
    {#if warning}<p class="text-xs text-amber-300">{warning}</p>{/if}
  {:else}
    {#if others.length}
      <div>
        <p class="text-[12px] text-zinc-400">{tr('Is it one of these?')}</p>
        <div class="mt-1.5 flex flex-wrap gap-2">
          {#each others as cal (cal.id)}
            <button type="button" class="btn btn-ghost text-[13px] ring-1 ring-zinc-700 hover:ring-indigo-500/60" disabled={busy} onclick={() => markForStudy(cal)}>
              <span class="h-2.5 w-2.5 rounded-full" style="background: {cal.color}"></span>{cal.name}
            </button>
          {/each}
        </div>
        <p class="mt-3 text-[12px] text-zinc-400">{tr('If not, add it:')}</p>
      </div>
    {/if}

    {#if shownGuide === 'fhnw'}<FhnwTimetableGuide />{/if}
    <form class="space-y-2.5 rounded-xl bg-zinc-800/40 p-3.5 ring-1 ring-zinc-800" onsubmit={add}>
      {#if shownGuide !== 'fhnw'}
        <ol class="space-y-2 text-[13px] leading-5 text-zinc-300">
          <li class="flex gap-2.5">
            <span class="mt-px grid h-[1.1rem] w-[1.1rem] shrink-0 place-items-center rounded-full bg-indigo-500 text-[11px] font-semibold text-white">1</span>
            <span>{#if shownHint}{shownHint}{:else}{tr('Open your timetable in your university’s portal and look for “Subscribe”, “Export” or “iCal”.')}{/if}</span>
          </li>
          <li class="flex gap-2.5">
            <span class="mt-px grid h-[1.1rem] w-[1.1rem] shrink-0 place-items-center rounded-full bg-indigo-500 text-[11px] font-semibold text-white">2</span>
            <span>{tr('Copy the link and paste it here.')}</span>
          </li>
        </ol>
      {/if}
      <label class="block space-y-1 text-xs font-medium text-zinc-300">
        {tr('Timetable link')}
        <input class="input w-full font-mono text-xs" placeholder={tr('https://… or webcal://…')} bind:value={url} required />
      </label>
      <label class="block space-y-1 text-xs font-medium text-zinc-300">
        {tr('Name')}
        <input class="input w-full" bind:value={name} maxlength="60" />
      </label>
      <div class="flex items-center justify-end gap-2">
        {#if changing}<button type="button" class="btn btn-ghost text-[13px]" onclick={() => (changing = false)}>{tr('Cancel')}</button>{/if}
        <button class="btn btn-primary text-[13px]" disabled={busy || !url.trim()}>{busy ? tr('Adding…') : tr('Add timetable')}</button>
      </div>
    </form>
    <p class="text-xs leading-5 text-zinc-400">{tr('Is it in a Nextcloud or other CalDAV account? Connect that on the Calendar page, then press “Study” next to the timetable.')}</p>
  {/if}
  {#if error}<p class="text-xs text-rose-400">{error}</p>{/if}
</div>
