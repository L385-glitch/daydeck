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
  //   intro     show the "why" explanation (off where the page already explains it)
  import Icon from './Icon.svelte';
  import FhnwTimetableGuide from './FhnwTimetableGuide.svelte';
  import { api } from '../lib/api.js';

  let { hint = '', guide = '', onChange = () => {}, intro = true } = $props();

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
  let name = $state('Timetable');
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
      const added = await api.post('/api/calendars', { name: name.trim() || 'Timetable', url: url.trim() });
      if (added?.error) warning = `Added, but the first sync failed: ${added.error}. Check the link in Calendar → Calendar accounts.`;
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
  {#if intro}
    <div class="flex items-start gap-3 rounded-xl bg-indigo-500/10 px-3.5 py-3 ring-1 ring-indigo-500/30">
      <Icon name="calendar" cls="mt-0.5 w-5 h-5 shrink-0 text-indigo-300" />
      <div class="text-[12.5px] leading-5 text-zinc-300">
        <p class="font-medium text-zinc-100">Most of Study needs your course timetable</p>
        <p class="mt-0.5 text-zinc-400">
          Study reads your timetable as a calendar feed: it turns your lectures into courses, knows which ones run this
          semester and shows your lessons on Today and in the calendar. Without it, you add and update every course by hand.
        </p>
      </div>
    </div>
  {/if}

  {#if calendars === null}
    <p class="text-xs text-zinc-500">Loading…</p>
  {:else if studyCal && !changing}
    <div class="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-3 ring-1 ring-emerald-500/30">
      <Icon name="check" cls="w-4 h-4 shrink-0 text-emerald-300" />
      <p class="min-w-0 flex-1 text-[13px] text-zinc-200">
        Study uses <span class="font-medium">“{studyCal.name}”</span>
        <span class="text-zinc-400">· {studyCal.last_error ? 'sync failed — check the link' : `${studyCal.event_count ?? 0} events`}</span>
      </p>
      <button type="button" class="btn btn-ghost !py-1 text-xs text-zinc-400" onclick={() => (changing = true)}>Use a different one</button>
    </div>
    {#if warning}<p class="text-xs text-amber-300">{warning}</p>{/if}
  {:else}
    {#if others.length}
      <div>
        <p class="text-[12px] text-zinc-400">Already added it? Pick your timetable:</p>
        <div class="mt-1.5 flex flex-wrap gap-2">
          {#each others as cal (cal.id)}
            <button type="button" class="btn btn-ghost text-[13px] ring-1 ring-zinc-700 hover:ring-indigo-500/60" disabled={busy} onclick={() => markForStudy(cal)}>
              <span class="h-2.5 w-2.5 rounded-full" style="background: {cal.color}"></span>{cal.name}
            </button>
          {/each}
        </div>
        <p class="mt-3 text-[12px] text-zinc-400">Or add it:</p>
      </div>
    {/if}

    {#if shownGuide === 'fhnw'}<FhnwTimetableGuide />{/if}
    <form class="space-y-2.5 rounded-xl bg-zinc-800/40 p-3.5 ring-1 ring-zinc-800" onsubmit={add}>
      {#if shownGuide !== 'fhnw'}
      <ol class="space-y-1.5 text-[12px] leading-snug text-zinc-400">
        <li class="flex gap-2">
          <span class="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-indigo-500/20 text-[10px] font-semibold text-indigo-300">1</span>
          <span>
            {#if shownHint}{shownHint}{:else}Open your university’s timetable (the portal or app with your lessons) and look for <span class="text-zinc-200">Subscribe</span>, <span class="text-zinc-200">Export</span>, <span class="text-zinc-200">iCal</span> or <span class="text-zinc-200">ICS</span>.{/if}
          </span>
        </li>
        <li class="flex gap-2">
          <span class="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-indigo-500/20 text-[10px] font-semibold text-indigo-300">2</span>
          <span>Copy the link — it usually ends in <span class="font-mono text-zinc-300">.ics</span> or starts with <span class="font-mono text-zinc-300">webcal://</span> — and paste it here.</span>
        </li>
      </ol>
      {/if}
      <input class="input w-full font-mono text-xs" placeholder="https://…/timetable.ics  or  webcal://…" bind:value={url} aria-label="Timetable link (ICS)" required />
      <div class="flex flex-wrap items-center gap-2">
        <input class="input w-40 !py-1.5 text-[13px]" bind:value={name} aria-label="Calendar name" maxlength="60" />
        <span class="flex-1"></span>
        {#if changing}<button type="button" class="btn btn-ghost !py-1.5 text-xs" onclick={() => (changing = false)}>Cancel</button>{/if}
        <button class="btn btn-primary !py-1.5 text-xs" disabled={busy || !url.trim()}>
          <Icon name="plus" cls="w-3.5 h-3.5" />{busy ? 'Adding…' : 'Add timetable'}
        </button>
      </div>
      <p class="text-[11px] leading-4 text-zinc-500">
        Is your timetable in a CalDAV account (e.g. Nextcloud, iCloud)? Connect it in Calendar → Calendar accounts and press
        “Study” next to it.
      </p>
    </form>
  {/if}
  {#if error}<p class="text-xs text-rose-400">{error}</p>{/if}
</div>
