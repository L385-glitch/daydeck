<script>
  // Study setup: shown the first time Study is opened on a new install, from
  // Study settings → "Change setup", and as a step of the first-launch screen
  // (pages/Welcome.svelte, "Skip for now" as the cancel button).
  //
  // It starts with one question: "Choose your degree from the list" (the
  // built-in templates, server/src/data/templates). Below the list,
  // "Degree not found?" leads to importing a program file, with an animated
  // step-by-step guide (ProgramFileGuide). From there two fallbacks stay
  // reachable: set the degree up by hand (one short form) or just track
  // courses. Moving between levels never deletes anything.
  //
  // onDone({ calendarHint }) — calendarHint: where students of the chosen
  // degree find their timetable feed ('' if unknown), for the timetable step.
  import Icon from './Icon.svelte';
  import ProgramFileGuide from './ProgramFileGuide.svelte';
  import { api } from '../lib/api.js';

  let { current = null, onDone = () => {}, onCancel = null, cancelLabel = 'Cancel', submitLabel = null, wide = false } = $props();

  // 'list' (choose a degree) | 'file' (import a program file) | 'degree' (by hand) | 'track' (just courses)
  let view = $state(current === 'degree' ? 'degree' : current === 'track' ? 'track' : 'list');
  let options = $state(null); // GET /api/study/program
  let saving = $state(false);
  let error = $state('');
  let query = $state('');

  const year = new Date().getFullYear();
  let degree = $state({
    program: '',
    ectsRequired: 180,
    semesters: 6,
    startTerm: new Date().getMonth() >= 6 ? 'autumn' : 'spring',
    startYear: year,
    terms: 'hs-fs',
    grading: 'ch',
  });
  let templateId = $state('');
  let file = $state(null);
  let fileName = $state('');

  (async () => {
    try {
      options = await api.get('/api/study/program');
      const p = options.program;
      degree.terms = options.scheme.terms.id;
      degree.grading = options.scheme.grading.id;
      if (p.program) degree.program = p.program;
      if (p.ectsRequired) degree.ectsRequired = p.ectsRequired;
      if (p.template && options.templates.some((t) => t.id === p.template)) templateId = p.template;
      if (!options.templates.length && view === 'list') view = 'file';
    } catch (e) {
      error = e.message;
    }
  })();

  const templates = $derived(options?.templates || []);
  const filtered = $derived.by(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return templates;
    return templates.filter((t) => {
      const hay = `${t.program} ${t.title} ${t.school} ${t.start}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  });
  // [[school, [templates]]] in list order (the server sorts by school).
  const bySchool = $derived.by(() => {
    const groups = new Map();
    for (const t of filtered) {
      const k = t.school || 'Other';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    }
    return [...groups];
  });
  const chosen = $derived(templates.find((t) => t.id === templateId) || null);

  const termNames = $derived(
    { 'hs-fs': ['HS', 'FS'], 'ws-ss': ['WS', 'SS'], 'fall-spring': ['Fall', 'Spring'] }[degree.terms] || ['Autumn', 'Spring']
  );

  function show(v) {
    error = '';
    view = v;
  }

  async function pickFile(e) {
    error = '';
    const f = e.currentTarget.files?.[0];
    if (!f) return;
    try {
      file = JSON.parse(await f.text());
      fileName = f.name;
    } catch {
      file = null;
      fileName = '';
      error = 'That file is not valid JSON. Check that you saved only the code block from the AI chat.';
    }
  }

  const canSave = $derived(
    !!options && (view === 'list' ? !!templateId : view === 'file' ? !!file : view === 'degree' ? !!degree.program.trim() : true)
  );

  async function save() {
    saving = true;
    error = '';
    try {
      let body;
      if (view === 'track') body = { level: 'track' };
      else if (view === 'degree') body = { level: 'degree', ...degree, ectsRequired: Number(degree.ectsRequired), semesters: Number(degree.semesters), startYear: Number(degree.startYear) };
      else if (view === 'file') {
        if (!file) throw new Error('Choose a program file first.');
        body = { level: 'plan', file };
      } else {
        if (!templateId) throw new Error('Choose your degree first.');
        body = { level: 'plan', template: templateId };
      }
      await api.post('/api/study/setup', body);
      onDone({ calendarHint: view === 'list' ? chosen?.calendarHint || '' : '' });
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  const SAVE_LABEL = { list: 'Use this degree', file: 'Import', degree: 'Save', track: 'Start' };
</script>

<section class="card p-5 {wide ? '' : 'mx-auto max-w-2xl'}">
  {#if view !== 'list' && templates.length}
    <button type="button" class="mb-3 inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200" onclick={() => show('list')}>
      <Icon name="chevronLeft" cls="w-3.5 h-3.5" /> Back to the degree list
    </button>
  {/if}

  {#if view === 'list'}
    <h2 class="text-[15px] font-semibold text-zinc-100">Choose your degree from the list</h2>
    <p class="mt-1 text-xs text-zinc-500">
      Daydeck then knows every course, the credits you need and the module groups — for the progress, the requirement checks and the semester planner.
    </p>

    {#if templates.length > 6}
      <label class="relative mt-4 block">
        <Icon name="search" cls="pointer-events-none absolute left-2.5 top-1/2 w-4 h-4 -translate-y-1/2 text-zinc-500" />
        <input class="input w-full !pl-8" placeholder="Search degree or school" bind:value={query} aria-label="Search degrees" />
      </label>
    {/if}

    <div class="mt-3 max-h-[22rem] space-y-3 overflow-y-auto pr-1" role="radiogroup" aria-label="Degrees">
      {#if !options}
        <p class="py-4 text-center text-xs text-zinc-500">Loading…</p>
      {/if}
      {#each bySchool as [school, list] (school)}
        <div>
          <h3 class="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{school}</h3>
          <div class="grid gap-1.5">
            {#each list as t (t.id)}
              {@const on = templateId === t.id}
              <button
                type="button"
                role="radio"
                aria-checked={on}
                class="flex items-start gap-3 rounded-lg px-3 py-2.5 text-left ring-1 transition-colors cursor-pointer {on ? 'bg-indigo-500/10 ring-indigo-500/40' : 'ring-zinc-800 hover:ring-zinc-700'}"
                onclick={() => (templateId = t.id)}
                ondblclick={save}
              >
                <span class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-1 {on ? 'bg-indigo-500 ring-indigo-400' : 'ring-zinc-600'}">
                  {#if on}<span class="h-1.5 w-1.5 rounded-full bg-white"></span>{/if}
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-sm text-zinc-200">
                    {t.program}
                    {#if current === 'plan' && options?.program?.template === t.id}<span class="ml-1.5 text-[11px] text-zinc-500">current</span>{/if}
                  </span>
                  <span class="block text-xs text-zinc-500">
                    {#if t.start}Start {t.start} · {/if}{t.courses} courses{#if t.ectsRequired} · {t.ectsRequired} {t.creditUnit}{/if}
                  </span>
                </span>
              </button>
            {/each}
          </div>
        </div>
      {/each}
      {#if options && templates.length && !filtered.length}
        <p class="py-3 text-center text-xs text-zinc-500">No degree matches “{query}”.</p>
      {/if}
    </div>

    <button
      type="button"
      class="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-700 px-3 py-2.5 text-[13px] text-zinc-300 hover:border-indigo-500/60 hover:text-zinc-100"
      onclick={() => show('file')}
    >
      <Icon name="help" cls="w-4 h-4 text-indigo-400" /> Degree not found?
    </button>
    {#if current === 'plan'}
      <p class="mt-2 text-[11px] text-zinc-500">Courses of your current plan that aren't in the new one stay where they are.</p>
    {/if}
  {:else if view === 'file'}
    <h2 class="text-[15px] font-semibold text-zinc-100">Import your study plan</h2>
    <p class="mt-1 text-xs text-zinc-500">
      {templates.length ? 'Your degree isn’t in the list yet?' : 'No degrees are built in yet.'} Turn its official study plan into a
      program file with an AI chat — it takes about five minutes.
    </p>

    <div class="mt-4"><ProgramFileGuide /></div>

    <label class="mt-3 flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed px-3 py-4 text-center transition-colors {file ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-zinc-700 hover:border-indigo-500/60'}">
      {#if file}
        <span class="flex items-center gap-1.5 text-[13px] text-emerald-300"><Icon name="check" cls="w-4 h-4" /> {fileName}</span>
        <span class="text-xs text-zinc-400">{file.program || file.title || 'unnamed'} · {file.courses?.length ?? 0} courses · {file.groups?.length ?? 0} groups</span>
        <span class="text-[11px] text-zinc-500">Choose another file</span>
      {:else}
        <span class="text-[13px] text-zinc-200">Choose your program file (.json)</span>
        <span class="text-[11px] text-zinc-500">Step 4 of the guide above</span>
      {/if}
      <input type="file" accept=".json,application/json" class="sr-only" onchange={pickFile} />
    </label>
    {#if current === 'plan'}
      <p class="mt-2 text-[11px] text-zinc-500">Courses of your current plan that aren't in the new one stay where they are.</p>
    {/if}

    <p class="mt-4 text-[11.5px] leading-5 text-zinc-500">
      No study plan at hand?
      <button type="button" class="text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-zinc-100" onclick={() => show('degree')}>Set up your degree by hand</button>
      (credits, semesters, grading — no module groups) or
      <button type="button" class="text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-zinc-100" onclick={() => show('track')}>just track your courses</button>.
    </p>
  {:else if view === 'degree'}
    <h2 class="text-[15px] font-semibold text-zinc-100">Set up your degree by hand</h2>
    <p class="mt-1 text-xs text-zinc-500">Credits progress, grade average and a semester planner with free slots — without module groups or requirement checks.</p>
    <div class="mt-4 grid gap-3 sm:grid-cols-2">
      <label class="block space-y-1 text-[12px] text-zinc-400 sm:col-span-2">
        Program
        <input class="input w-full" placeholder="e.g. BSc Computer Science" bind:value={degree.program} maxlength="120" />
      </label>
      <label class="block space-y-1 text-[12px] text-zinc-400">
        Total credits
        <input class="input w-full" type="number" min="1" max="1000" bind:value={degree.ectsRequired} />
      </label>
      <label class="block space-y-1 text-[12px] text-zinc-400">
        Semesters
        <input class="input w-full" type="number" min="1" max="20" bind:value={degree.semesters} />
      </label>
      <label class="block space-y-1 text-[12px] text-zinc-400">
        Terms
        <select class="input w-full" bind:value={degree.terms}>
          {#each options?.termSystems || [] as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
        </select>
      </label>
      <label class="block space-y-1 text-[12px] text-zinc-400">
        Grading scale
        <select class="input w-full" bind:value={degree.grading}>
          {#each options?.gradingScales || [] as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
        </select>
      </label>
      <div class="block space-y-1 text-[12px] text-zinc-400 sm:col-span-2">
        First semester
        <div class="flex gap-2">
          <select class="input" bind:value={degree.startTerm} aria-label="First semester term">
            <option value="autumn">{termNames[0]}</option>
            <option value="spring">{termNames[1]}</option>
          </select>
          <input class="input w-28" type="number" min="1990" max="2100" bind:value={degree.startYear} aria-label="First semester year" />
        </div>
      </div>
    </div>
  {:else}
    <h2 class="text-[15px] font-semibold text-zinc-100">Just track my courses</h2>
    <p class="mt-1 text-xs leading-5 text-zinc-500">
      No degree info: courses come from your timetable or are added by hand, and tasks, exams and grades work as usual.
      You can pick your degree later in Study → ⚙ → Change setup — nothing is lost.
    </p>
  {/if}

  {#if error}<p class="mt-3 text-xs text-rose-400">{error}</p>{/if}
  <div class="mt-5 flex items-center justify-end gap-2">
    {#if onCancel}<button type="button" class="btn btn-ghost text-xs" onclick={onCancel} disabled={saving}>{cancelLabel}</button>{/if}
    <button type="button" class="btn btn-primary" onclick={save} disabled={saving || !canSave}>
      <Icon name="check" cls="w-4 h-4" />
      {saving ? 'Saving…' : submitLabel || SAVE_LABEL[view]}
    </button>
  </div>
</section>
