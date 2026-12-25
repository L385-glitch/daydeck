<script>
  // First-launch screen, shown once on new installs only (existing installs
  // are marked as set up by the server). One question per step, each skippable:
  //   intro     how Daydeck works (three slides)
  //   mode      desktop app only: Standalone or Server display
  //   sections  pick the optional sections (saved right away)
  //   study     choose your degree, or "My degree isn't listed" → three ways to
  //             set it up (skippable: the chooser still appears the first time
  //             Study is opened)
  //   timetable add the course timetable feed Study runs on (only after the study
  //             step; skipping Study skips it too)
  //   extras    city for the weather (+ add a calendar when there was no timetable step)
  // Quests isn't part of this: it explains itself the first time it's opened.
  // Afterwards a short tour (Tour.svelte) shows how to arrange Today and the sidebar.
  import { tr } from '../i18n/index.js';
  import Icon from '../components/Icon.svelte';
  import LanguagePicker from '../components/LanguagePicker.svelte';
  import WeatherLocation from '../components/WeatherLocation.svelte';
  import HowItWorks from '../components/HowItWorks.svelte';
  import ModePicker from '../components/ModePicker.svelte';
  import StudySetup from '../components/StudySetup.svelte';
  import StudyTimetable from '../components/StudyTimetable.svelte';
  import { queueTour } from '../lib/tour.svelte.js';
  import { CORE_MODULES, OPTIONAL_MODULES } from '../modules/index.js';
  import { isEnabled, saveModules } from '../modules/state.svelte.js';
  import { desktop } from '../lib/desktop.js';
  import { isServerDisplay } from '../lib/desktopState.svelte.js';
  import { api } from '../lib/api.js';

  let picked = $state(new Set(OPTIONAL_MODULES.filter((m) => isEnabled(m.id)).map((m) => m.id)));
  let saving = $state(false);
  let error = $state('');

  // Study already set up (e.g. a restored backup)? Then its step is skipped.
  let studyLevel = $state(undefined); // undefined = not known yet
  api
    .get('/api/study/program')
    .then((p) => (studyLevel = p.level ?? null))
    .catch(() => (studyLevel = null));

  const STEPS = $derived(
    [
      { id: 'intro', label: tr('Welcome to Daydeck') },
      desktop && !isServerDisplay() ? { id: 'mode', label: tr('Where is your data?') } : null,
      { id: 'sections', label: tr('What do you want to use?') },
      isEnabled('study') && !studyLevel ? { id: 'study', label: tr('What do you study?') } : null,
      isEnabled('study') && !studyLevel ? { id: 'timetable', label: tr('Add your timetable') } : null,
      { id: 'extras', label: tr('Almost done') },
    ].filter(Boolean)
  );
  let stepId = $state('intro');
  const stepIndex = $derived(Math.max(0, STEPS.findIndex((s) => s.id === stepId)));

  function go(delta) {
    error = '';
    const next = STEPS[stepIndex + delta];
    if (next) stepId = next.id;
    window.scrollTo({ top: 0 });
  }

  // Study step → timetable step: the chosen degree may say where its feed is.
  let calendarHint = $state('');
  let calendarGuide = $state('');
  let timetableSet = $state(false);
  function studyDone(r) {
    studySkipped = false;
    calendarHint = r?.calendarHint || '';
    calendarGuide = r?.calendarGuide || '';
    go(1);
  }
  // Skipping Study skips its timetable step too.
  let studySkipped = $state(false);
  function skipStudy() {
    studySkipped = true;
    go(STEPS[stepIndex + 1]?.id === 'timetable' ? 2 : 1);
  }
  // The calendar card stays in Extras unless the timetable step was shown.
  const hadTimetableStep = $derived(STEPS.some((s) => s.id === 'timetable') && !studySkipped);

  function toggle(id) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    picked = next;
  }

  const chosenIds = () => [...CORE_MODULES.map((m) => m.id), ...picked];

  async function saveSections() {
    saving = true;
    error = '';
    try {
      await saveModules(chosenIds());
      go(1);
    } catch (e) {
      error = tr('Couldn\'t save: {message}', { message: e.message });
    } finally {
      saving = false;
    }
  }

  // Marks setup as done; the app (Shell) takes over. `hash` = where to land.
  async function finish(hash = '#/today') {
    saving = true;
    error = '';
    queueTour(); // the short "arrange Today and the sidebar" tour comes next
    try {
      if (window.location.hash !== hash) history.replaceState(null, '', hash);
      await saveModules(chosenIds(), { setupDone: true });
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) {
      error = tr('Couldn\'t save: {message}', { message: e.message });
      saving = false;
    }
  }
</script>

<div class="min-h-screen flex items-start justify-center px-4 py-10 sm:items-center" style="padding-top: max(2.5rem, env(safe-area-inset-top, 0px))">
  <div class="w-full {stepId === 'study' || stepId === 'timetable' ? 'max-w-2xl' : 'max-w-xl'}">
    <!-- progress -->
    <div class="flex items-center gap-3">
      <img src="/logo.svg" alt="" class="h-8 w-8" />
      <div class="flex flex-1 gap-1.5" role="progressbar" aria-label={tr('Setup')} aria-valuemin="1" aria-valuemax={STEPS.length} aria-valuenow={stepIndex + 1}>
        {#each STEPS as s, i (s.id)}
          <span class="h-1 flex-1 rounded-full transition-colors {i <= stepIndex ? 'bg-indigo-400' : 'bg-zinc-800'}"></span>
        {/each}
      </div>
      <span class="text-xs tabular-nums text-zinc-400">{tr('{n} of {n2}', { n: stepIndex + 1, n2: STEPS.length })}</span>
    </div>
    <div class="mt-6 flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-semibold text-zinc-100">{STEPS[stepIndex].label}</h1>
      {#if stepId === 'intro'}<LanguagePicker />{/if}
    </div>

    {#if stepId === 'intro'}
      <div class="card mt-5 p-4 sm:p-5">
        <HowItWorks onDone={() => go(1)} doneLabel={tr('Set it up')} />
      </div>
      <div class="mt-3 text-right">
        <button type="button" class="btn btn-ghost text-[13px] text-zinc-400" onclick={() => go(1)}>{tr('Skip intro')}</button>
      </div>
    {:else if stepId === 'mode'}
      <p class="mt-2 text-sm text-zinc-400 leading-6">
        {tr('New to Daydeck? Pick Standalone. If you already run a Daydeck server, pick Server display. You can switch later in Settings.')}
      </p>
      <div class="card mt-5 p-4"><ModePicker /></div>
      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)}>{tr('← Back')}</button>
        <button type="button" class="btn btn-primary px-5" onclick={() => go(1)}>{tr('Continue standalone')}</button>
      </div>
    {:else if stepId === 'sections'}
      <p class="mt-2 text-sm text-zinc-400 leading-6">{tr('You can change this at any time in Settings.')}</p>

      <div class="card mt-5 p-4">
        <h2 class="text-[13px] font-medium text-zinc-300">{tr('Always included')}</h2>
        <div class="mt-2 flex flex-wrap gap-2">
          {#each CORE_MODULES as m (m.id)}
            <span class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-zinc-300 ring-1 ring-zinc-800" title={m.description}>
              <Icon name={m.nav.icon} cls="w-4 h-4 text-indigo-400" />
              {m.nav.label}
            </span>
          {/each}
        </div>

        <h2 class="mt-5 text-[13px] font-medium text-zinc-300">{tr('Optional')}</h2>
        <div class="mt-2 grid gap-2">
          {#each OPTIONAL_MODULES as m (m.id)}
            {@const on = picked.has(m.id)}
            <button
              type="button"
              class="flex items-start gap-3 rounded-lg px-3 py-3 text-left ring-1 transition-colors cursor-pointer {on
                ? 'bg-indigo-500/10 ring-indigo-500/40'
                : 'ring-zinc-800 hover:ring-zinc-700'}"
              aria-pressed={on}
              onclick={() => toggle(m.id)}
            >
              <Icon name={m.nav.icon} cls="mt-0.5 w-5 h-5 shrink-0 {on ? 'text-indigo-400' : 'text-zinc-500'}" />
              <span class="flex-1">
                <span class="block text-sm text-zinc-200">{m.nav.label}</span>
                <span class="block text-xs text-zinc-400">{m.description}</span>
              </span>
              <Icon name={on ? 'check' : 'plus'} cls="mt-0.5 w-5 h-5 shrink-0 {on ? 'text-emerald-400' : 'text-zinc-500'}" />
            </button>
          {/each}
        </div>
      </div>

      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)} disabled={saving}>{tr('← Back')}</button>
        <button type="button" class="btn btn-primary px-5" onclick={saveSections} disabled={saving}>
          {saving ? tr('Saving…') : tr('Continue')}
        </button>
      </div>
    {:else if stepId === 'study'}
      <p class="mt-2 text-sm text-zinc-400 leading-6">
        {tr('Study keeps your courses, exams and grades together. Not a student?')}
        <button type="button" class="text-indigo-300 underline underline-offset-2 hover:text-indigo-200" onclick={skipStudy}>{tr('Skip this')}</button>
      </p>
      <div class="mt-5">
        <StudySetup wide submitLabel={tr('Save and continue')} cancelLabel={tr('Skip for now')} onDone={studyDone} onCancel={skipStudy} />
      </div>
      <div class="mt-4">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)}>{tr('← Back')}</button>
      </div>
    {:else if stepId === 'timetable'}
      <p class="mt-2 text-sm text-zinc-400 leading-6">
        {tr('Daydeck creates your courses from it and shows your lectures on Today.')}
      </p>
      <div class="card mt-5 p-4 sm:p-5">
        <StudyTimetable hint={calendarHint} guide={calendarGuide} onChange={() => (timetableSet = true)} />
      </div>
      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)}>{tr('← Back')}</button>
        {#if timetableSet}
          <button type="button" class="btn btn-primary px-5" onclick={() => go(1)}>{tr('Continue')}</button>
        {:else}
          <button type="button" class="btn btn-ghost text-xs" onclick={() => go(1)}>{tr('Skip for now')}</button>
        {/if}
      </div>
    {:else}
      <p class="mt-2 text-sm text-zinc-400 leading-6">{tr('This is optional. You can also do it later.')}</p>

      <div class="card mt-5 p-4">
        <h2 class="flex items-center gap-2 text-sm font-semibold text-zinc-200">
          <Icon name="sun" cls="w-4 h-4 text-amber-400" /> {tr('Show the weather')}
        </h2>
        <p class="mt-1 text-xs text-zinc-500">{tr('Pick your city to see the forecast on Today and in the calendar.')}</p>
        <div class="mt-3"><WeatherLocation /></div>
      </div>

      {#if hadTimetableStep}
        <p class="mt-4 text-xs text-zinc-500">{tr('You can add your Google, Outlook or iCloud calendar on the Calendar page.')}</p>
      {:else}
      <div class="card mt-4 p-4 flex items-center justify-between gap-3">
        <div>
          <h2 class="flex items-center gap-2 text-sm font-semibold text-zinc-200">
            <Icon name="calendar" cls="w-4 h-4 text-indigo-400" /> {tr('Add your calendar')}
          </h2>
          <p class="mt-1 text-xs text-zinc-500">
            {tr('For example from Google, Outlook or iCloud. Daydeck shows you how.')}
          </p>
        </div>
        <button type="button" class="btn btn-ghost shrink-0 ring-1 ring-zinc-700 text-xs" onclick={() => finish('#/calendar')} disabled={saving}>
          {tr('Add calendar##button')}
        </button>
      </div>
      {/if}

      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)} disabled={saving}>{tr('← Back')}</button>
        <button type="button" class="btn btn-primary px-5" onclick={() => finish()} disabled={saving}>
          {saving ? tr('Saving…') : tr('Get started')}
        </button>
      </div>
    {/if}

    {#if error}
      <p class="mt-3 text-sm text-rose-400">{error}</p>
    {/if}
  </div>
</div>
