<script>
  // First-launch screen, shown once on new installs only (existing installs
  // are marked as set up by the server). Steps:
  //   intro     how Daydeck works (short animated slides)
  //   mode      desktop app only: Standalone or Server display
  //   sections  pick the optional sections (saved right away)
  //   study     choose your degree from the list, or "Degree not found?" → import a
  //             program file with a step-by-step guide (skippable: the chooser
  //             still appears the first time Study is opened)
  //   timetable add the course timetable feed Study runs on (only after the study
  //             step; skipping Study skips it too)
  //   quests    only if Quests was picked: how it works (animated slides) and
  //             an optional first quest
  //   extras    city for the weather (+ add a calendar when there was no timetable step)
  // Afterwards a short tour (Tour.svelte) shows how to arrange Today and the sidebar.
  import Icon from '../components/Icon.svelte';
  import WeatherLocation from '../components/WeatherLocation.svelte';
  import HowItWorks from '../components/HowItWorks.svelte';
  import ModePicker from '../components/ModePicker.svelte';
  import StudySetup from '../components/StudySetup.svelte';
  import StudyTimetable from '../components/StudyTimetable.svelte';
  import QuestsIntro from '../components/QuestsIntro.svelte';
  import { QUEST_COLORS } from '../lib/quests.svelte.js';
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
      { id: 'intro', label: 'How it works' },
      desktop && !isServerDisplay() ? { id: 'mode', label: 'Mode' } : null,
      { id: 'sections', label: 'Sections' },
      isEnabled('study') && !studyLevel ? { id: 'study', label: 'Study' } : null,
      isEnabled('study') && !studyLevel ? { id: 'timetable', label: 'Timetable' } : null,
      isEnabled('quests') ? { id: 'quests', label: 'Quests' } : null,
      { id: 'extras', label: 'Extras' },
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
      error = `Couldn't save: ${e.message}`;
    } finally {
      saving = false;
    }
  }

  // Optional first quest (Quests step).
  let firstQuest = $state({ title: '', icon: '', weekly_hours: '' });
  let questMade = $state('');
  async function createFirstQuest(e) {
    e.preventDefault();
    if (!firstQuest.title.trim()) return;
    saving = true;
    error = '';
    try {
      const q = await api.post('/api/quests', {
        title: firstQuest.title.trim(),
        icon: firstQuest.icon,
        color: QUEST_COLORS[0],
        weekly_hours: firstQuest.weekly_hours === '' ? null : Number(firstQuest.weekly_hours),
      });
      questMade = q.title;
      firstQuest = { title: '', icon: '', weekly_hours: '' };
    } catch (err) {
      error = `Couldn't create the quest: ${err.message}`;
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
      error = `Couldn't save: ${e.message}`;
      saving = false;
    }
  }
</script>

<div class="min-h-screen flex items-start justify-center px-4 py-10 sm:items-center" style="padding-top: max(2.5rem, env(safe-area-inset-top, 0px))">
  <div class="w-full {stepId === 'study' || stepId === 'timetable' || stepId === 'quests' ? 'max-w-2xl' : 'max-w-xl'}">
    <div class="flex items-center gap-3">
      <img src="/logo.svg" alt="" class="w-10 h-10" />
      <h1 class="text-2xl font-semibold text-zinc-100">Welcome to Daydeck</h1>
    </div>

    <!-- progress -->
    <ol class="mt-5 flex items-center gap-1.5 text-[11px]" aria-label="Setup steps">
      {#each STEPS as s, i (s.id)}
        <li class="flex items-center gap-1.5 {i <= stepIndex ? 'text-zinc-300' : 'text-zinc-600'}" aria-current={i === stepIndex ? 'step' : undefined}>
          <span class="grid h-4 w-4 place-items-center rounded-full text-[9px] font-semibold {i < stepIndex ? 'bg-emerald-500/20 text-emerald-300' : i === stepIndex ? 'bg-indigo-500 text-white' : 'bg-zinc-800 text-zinc-500'}">
            {#if i < stepIndex}<Icon name="check" cls="w-2.5 h-2.5" />{:else}{i + 1}{/if}
          </span>
          <span class="hidden sm:inline">{s.label}</span>
        </li>
        {#if i < STEPS.length - 1}<li class="h-px w-3 bg-zinc-800 sm:w-5" aria-hidden="true"></li>{/if}
      {/each}
    </ol>

    {#if stepId === 'intro'}
      <div class="card mt-5 p-4 sm:p-5">
        <HowItWorks onDone={() => go(1)} doneLabel="Set it up" />
      </div>
      <div class="mt-3 text-right">
        <button type="button" class="text-xs text-zinc-500 hover:text-zinc-300" onclick={() => go(1)}>Skip intro →</button>
      </div>
    {:else if stepId === 'mode'}
      <p class="mt-4 text-sm text-zinc-400 leading-6">
        How should this app run? Pick Standalone if Daydeck lives only on this computer. If you already run a Daydeck
        server (e.g. with Docker on a NAS), Server display shows its data here — you can switch any time in Settings.
      </p>
      <div class="card mt-5 p-4"><ModePicker /></div>
      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)}>← Back</button>
        <button type="button" class="btn btn-primary px-5" onclick={() => go(1)}>Continue standalone</button>
      </div>
    {:else if stepId === 'sections'}
      <p class="mt-4 text-sm text-zinc-400 leading-6">
        Pick the sections you want. You can change this any time in Settings, and switching a section off never
        deletes anything.
      </p>

      <div class="card mt-5 p-4">
        <h2 class="text-xs font-semibold uppercase tracking-wide text-zinc-500">Always included</h2>
        <div class="mt-2 flex flex-wrap gap-2">
          {#each CORE_MODULES as m (m.id)}
            <span class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-zinc-300 ring-1 ring-zinc-800" title={m.description}>
              <Icon name={m.nav.icon} cls="w-4 h-4 text-indigo-400" />
              {m.nav.label}
            </span>
          {/each}
        </div>

        <h2 class="mt-5 text-xs font-semibold uppercase tracking-wide text-zinc-500">Optional</h2>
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
                <span class="block text-xs text-zinc-500">{m.description}</span>
              </span>
              <Icon name={on ? 'check' : 'plus'} cls="mt-0.5 w-5 h-5 shrink-0 {on ? 'text-emerald-400' : 'text-zinc-500'}" />
            </button>
          {/each}
        </div>
      </div>

      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)} disabled={saving}>← Back</button>
        <button type="button" class="btn btn-primary px-5" onclick={saveSections} disabled={saving}>
          {saving ? 'Saving…' : 'Continue'}
        </button>
      </div>
    {:else if stepId === 'study'}
      <p class="mt-4 text-sm text-zinc-400 leading-6">
        Study keeps your courses, exams and grades. Tell it your degree and it also tracks your credits, checks the
        requirements and plans your semesters. Not a student? Skip this.
      </p>
      <div class="mt-5">
        <StudySetup wide submitLabel="Save and continue" cancelLabel="Skip for now" onDone={studyDone} onCancel={skipStudy} />
      </div>
      <div class="mt-4">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)}>← Back</button>
      </div>
    {:else if stepId === 'timetable'}
      <p class="mt-4 text-sm text-zinc-400 leading-6">
        Now add your course timetable — the calendar with your lectures from your university.
      </p>
      <div class="card mt-5 p-4 sm:p-5">
        <StudyTimetable hint={calendarHint} guide={calendarGuide} onChange={() => (timetableSet = true)} />
      </div>
      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)}>← Back</button>
        {#if timetableSet}
          <button type="button" class="btn btn-primary px-5" onclick={() => go(1)}>Continue</button>
        {:else}
          <button type="button" class="btn btn-ghost text-xs" onclick={() => go(1)}>Skip for now — add it later in Calendar</button>
        {/if}
      </div>
    {:else if stepId === 'quests'}
      <p class="mt-4 text-sm text-zinc-400 leading-6">
        Quests turn your bigger goals into today's tasks. Here's how it fits together — from where you want to be down to today's tasks. It takes a minute.
      </p>
      <div class="card mt-5 p-4 sm:p-5">
        <QuestsIntro onDone={() => go(1)} doneLabel="Continue" />
      </div>

      <form class="card mt-4 p-4" onsubmit={createFirstQuest}>
        <h2 class="flex items-center gap-2 text-sm font-semibold text-zinc-200">
          <Icon name="quests" cls="w-4 h-4 text-indigo-400" /> Start your first quest <span class="font-normal text-zinc-500">(optional)</span>
        </h2>
        {#if questMade}
          <p class="mt-2 flex items-center gap-1.5 text-xs text-emerald-300"><Icon name="check" cls="w-3.5 h-3.5" /> “{questMade}” is ready. Add another, or continue.</p>
        {/if}
        <div class="mt-3 flex flex-wrap gap-2">
          <input class="input w-14 text-center" maxlength="4" placeholder="🎯" bind:value={firstQuest.icon} aria-label="Icon (an emoji)" />
          <input class="input min-w-40 flex-1" placeholder="e.g. Finish my thesis" bind:value={firstQuest.title} aria-label="Quest name" />
          <input class="input w-28" type="number" min="0" max="168" step="0.5" placeholder="h / week" bind:value={firstQuest.weekly_hours} aria-label="Hours per week (optional)" />
          <button type="submit" class="btn btn-ghost ring-1 ring-zinc-700 text-xs" disabled={saving || !firstQuest.title.trim()}>Create</button>
        </div>
      </form>

      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)} disabled={saving}>← Back</button>
        <button type="button" class="btn btn-primary px-5" onclick={() => go(1)} disabled={saving}>Continue</button>
      </div>
    {:else}
      <p class="mt-4 text-sm text-zinc-400 leading-6">
        {hadTimetableStep ? 'One optional extra — you can set it later in Settings.' : 'Two optional extras — both can be done later in Settings and on the Calendar page.'}
      </p>

      <div class="card mt-5 p-4">
        <h2 class="flex items-center gap-2 text-sm font-semibold text-zinc-200">
          <Icon name="sun" cls="w-4 h-4 text-amber-400" /> Set your city for the weather
        </h2>
        <p class="mt-1 text-xs text-zinc-500">A daily forecast on the Today page and in the calendar.</p>
        <div class="mt-3"><WeatherLocation /></div>
      </div>

      {#if hadTimetableStep}
        <p class="mt-4 text-xs text-zinc-500">Other calendars (Google, iCloud, …) can be added any time on the Calendar page.</p>
      {:else}
      <div class="card mt-4 p-4 flex items-center justify-between gap-3">
        <div>
          <h2 class="flex items-center gap-2 text-sm font-semibold text-zinc-200">
            <Icon name="calendar" cls="w-4 h-4 text-indigo-400" /> Add your calendar
          </h2>
          <p class="mt-1 text-xs text-zinc-500">
            Subscribe to calendar feeds (e.g. Google, iCloud, your university timetable) or connect a CalDAV account.
            Press “Study” next to your university timetable in Calendar accounts and Study picks up your courses.
          </p>
        </div>
        <button type="button" class="btn btn-ghost shrink-0 ring-1 ring-zinc-700 text-xs" onclick={() => finish('#/calendar?accounts=1')} disabled={saving}>
          Add calendar
        </button>
      </div>
      {/if}

      <div class="mt-6 flex items-center justify-between">
        <button type="button" class="btn btn-ghost text-xs" onclick={() => go(-1)} disabled={saving}>← Back</button>
        <button type="button" class="btn btn-primary px-5" onclick={() => finish()} disabled={saving}>
          {saving ? 'Saving…' : 'Get started'}
        </button>
      </div>
    {/if}

    {#if error}
      <p class="mt-3 text-sm text-rose-400">{error}</p>
    {/if}
  </div>
</div>
