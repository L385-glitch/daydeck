<script>
  // Study setup chooser: shown the first time Study is opened on a new
  // install, and from Study settings → "Change setup". Three levels; moving
  // between them never deletes anything. Also a step of the first-launch
  // screen (pages/Welcome.svelte), with "Skip for now" as the cancel button.
  import Icon from './Icon.svelte';
  import ProgramFileGuide from './ProgramFileGuide.svelte';
  import { api } from '../lib/api.js';

  let { current = null, onDone = () => {}, onCancel = null, cancelLabel = 'Cancel', submitLabel = null, wide = false } = $props();

  let choice = $state(current === 'degree' || current === 'plan' ? current : 'track');
  let options = $state(null); // GET /api/study/program
  let saving = $state(false);
  let error = $state('');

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
  let source = $state('file'); // 'file' | 'template' (the built-in templates fit few people)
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
      templateId = options.templates[0]?.id || '';
    } catch (e) {
      error = e.message;
    }
  })();

  const termNames = $derived(
    { 'hs-fs': ['HS', 'FS'], 'ws-ss': ['WS', 'SS'], 'fall-spring': ['Fall', 'Spring'] }[degree.terms] || ['Autumn', 'Spring']
  );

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
      error = 'That file is not valid JSON.';
    }
  }

  async function save() {
    saving = true;
    error = '';
    try {
      let body;
      if (choice === 'track') body = { level: 'track' };
      else if (choice === 'degree') body = { level: 'degree', ...degree, ectsRequired: Number(degree.ectsRequired), semesters: Number(degree.semesters), startYear: Number(degree.startYear) };
      else if (source === 'file') {
        if (!file) throw new Error('Choose a program file first.');
        body = { level: 'plan', file };
      } else body = { level: 'plan', template: templateId };
      await api.post('/api/study/setup', body);
      onDone();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  const LEVELS = [
    { id: 'track', title: 'Just track my courses', text: 'Add courses by hand or import them from your calendar. Tasks, exams and grades work — no setup.' },
    { id: 'degree', title: 'Set up my degree', text: 'One short form: credits progress, grade average and a semester planner with free slots.' },
    { id: 'plan', title: 'Import a program file', text: 'A full study plan with module groups and requirements — from a template or a file a classmate shared.' },
  ];
</script>

<section class="card p-5 {wide ? '' : 'mx-auto max-w-2xl'}">
  <h2 class="text-[15px] font-semibold text-zinc-100">{current ? 'Change how Study is set up' : 'How do you want to use Study?'}</h2>
  <p class="mt-1 text-xs text-zinc-500">You can change this later in Study settings; switching never deletes courses, grades or plans.</p>

  <div class="mt-4 grid gap-2">
    {#each LEVELS as l (l.id)}
      <button
        type="button"
        class="flex items-start gap-3 rounded-lg px-3 py-3 text-left ring-1 transition-colors cursor-pointer {choice === l.id ? 'bg-indigo-500/10 ring-indigo-500/40' : 'ring-zinc-800 hover:ring-zinc-700'}"
        aria-pressed={choice === l.id}
        onclick={() => (choice = l.id)}
      >
        <span class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-1 {choice === l.id ? 'bg-indigo-500 ring-indigo-400' : 'ring-zinc-600'}">
          {#if choice === l.id}<span class="h-1.5 w-1.5 rounded-full bg-white"></span>{/if}
        </span>
        <span>
          <span class="block text-sm text-zinc-200">{l.title}{#if current === l.id}<span class="ml-2 text-[11px] text-zinc-500">current</span>{/if}</span>
          <span class="block text-xs text-zinc-500">{l.text}</span>
        </span>
      </button>
    {/each}
  </div>

  {#if choice === 'degree'}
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
  {:else if choice === 'plan'}
    <div class="mt-4 space-y-3">
      <div class="flex gap-4 text-sm text-zinc-300">
        <label class="flex items-center gap-2"><input type="radio" class="accent-indigo-500" bind:group={source} value="file" /> Program file (.json)</label>
        <label class="flex items-center gap-2"><input type="radio" class="accent-indigo-500" bind:group={source} value="template" /> Built-in template</label>
      </div>
      {#if source === 'template'}
        <select class="input w-full" bind:value={templateId} aria-label="Template">
          {#each options?.templates || [] as t (t.id)}<option value={t.id}>{t.title} · {t.courses} courses</option>{/each}
        </select>
      {:else}
        <input type="file" accept=".json,application/json" class="block w-full text-xs text-zinc-400 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-zinc-200" onchange={pickFile} />
        {#if fileName}<p class="text-xs text-zinc-500">{fileName}: {file?.program || file?.title || 'unnamed'} · {file?.courses?.length ?? 0} courses</p>{/if}
        <ProgramFileGuide open={!fileName} />
      {/if}
      {#if current === 'plan'}
        <p class="text-[11px] text-zinc-500">Courses of your current plan that aren't in the new one stay where they are.</p>
      {/if}
    </div>
  {/if}

  {#if error}<p class="mt-3 text-xs text-rose-400">{error}</p>{/if}
  <div class="mt-5 flex items-center justify-end gap-2">
    {#if onCancel}<button type="button" class="btn btn-ghost text-xs" onclick={onCancel} disabled={saving}>{cancelLabel}</button>{/if}
    <button type="button" class="btn btn-primary" onclick={save} disabled={saving || !options}>
      <Icon name="check" cls="w-4 h-4" />
      {saving ? 'Saving…' : submitLabel || (current ? 'Apply' : 'Start')}
    </button>
  </div>
</section>
