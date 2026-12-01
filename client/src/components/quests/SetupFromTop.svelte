<script>
  // "Start from the top": a guided walk down the chain, run once and again
  // whenever a new semester or year starts.
  //   1. Areas — pick a few (or keep the ones you have)
  //   2. Vision — where you want to be in each in five years
  //   3. Goals — one to three for this year / semester, per area
  //   4. Quests — a first quest for each new goal
  //   5. Tasks — up to three first steps for each new quest
  // Nothing is saved until "Create" at the end; existing areas are only
  // updated (their vision), never replaced.
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import { QUEST_COLORS } from '../../lib/quests.svelte.js';
  import { direction } from '../../lib/direction.svelte.js';

  let { open = $bindable(false), ondone = () => {} } = $props();

  const PRESETS = [
    { title: 'Study', icon: '🎓', kind: 'study' },
    { title: 'Career', icon: '💼', kind: 'work' },
    { title: 'Health', icon: '🏃' },
    { title: 'Relationships', icon: '🤝' },
    { title: 'Finances', icon: '💰' },
    { title: 'Personal growth', icon: '🌱' },
  ];
  const STEPS = ['Areas', 'Vision', 'Goals', 'Quests', 'First steps'];

  let step = $state(0);
  let areas = $state([]); // { key, id?, title, icon, kind, color, vision, goals: [{ key, title, date, quest, tasks: ['', '', ''] }] }
  let custom = $state('');
  let saving = $state(false);
  let error = $state('');
  let seq = 0;

  const emptyGoal = () => ({ key: ++seq, title: '', date: '', quest: '', tasks: ['', '', ''] });

  $effect(() => {
    if (!open) return;
    step = 0;
    error = '';
    custom = '';
    // Existing areas come along (selected), so the walk can add goals to them.
    areas = direction.areas.map((a) => ({ key: ++seq, id: a.id, title: a.title, icon: a.icon, kind: a.kind, color: a.color, vision: a.vision || '', goals: [emptyGoal()] }));
  });

  const chosen = (title) => areas.some((a) => a.title.toLowerCase() === title.toLowerCase());
  function togglePreset(p) {
    if (chosen(p.title)) {
      const a = areas.find((x) => x.title.toLowerCase() === p.title.toLowerCase());
      if (!a.id) areas = areas.filter((x) => x !== a); // existing areas stay
      return;
    }
    areas = [...areas, { key: ++seq, title: p.title, icon: p.icon, kind: p.kind || null, color: QUEST_COLORS[areas.length % QUEST_COLORS.length], vision: '', goals: [emptyGoal()] }];
  }
  function addCustom(e) {
    e.preventDefault();
    const t = custom.trim();
    if (!t || chosen(t)) return;
    areas = [...areas, { key: ++seq, title: t, icon: null, kind: null, color: QUEST_COLORS[areas.length % QUEST_COLORS.length], vision: '', goals: [emptyGoal()] }];
    custom = '';
  }

  const goalsWithTitle = $derived(areas.flatMap((a) => a.goals.filter((g) => g.title.trim()).map((g) => ({ a, g }))));
  const questsWithTitle = $derived(goalsWithTitle.filter(({ g }) => g.quest.trim()));
  const canNext = $derived(step === 0 ? areas.length > 0 : true);

  async function create() {
    saving = true;
    error = '';
    try {
      for (const a of areas) {
        let areaId = a.id;
        if (areaId) {
          const cur = direction.areas.find((x) => x.id === areaId);
          if (cur && (cur.vision || '') !== a.vision) await api.patch(`/api/quests/areas/${areaId}`, { vision: a.vision });
        } else {
          areaId = (await api.post('/api/quests/areas', { title: a.title, icon: a.icon, kind: a.kind, color: a.color, vision: a.vision })).id;
        }
        for (const g of a.goals) {
          if (!g.title.trim()) continue;
          const goal = await api.post('/api/quests/goals', { title: g.title.trim(), area_id: areaId, target_date: g.date || null });
          if (!g.quest.trim()) continue;
          const quest = await api.post('/api/quests', { title: g.quest.trim(), goal_id: goal.id, color: a.color });
          for (const t of g.tasks) if (t.trim()) await api.post('/api/tasks', { title: t.trim(), quest_id: quest.id });
        }
      }
      open = false;
      ondone();
    } catch (e) {
      error = `Couldn’t finish: ${e.message}. What was created so far is kept.`;
    } finally {
      saving = false;
    }
  }
</script>

<Modal bind:open title="Start from the top" size="lg">
  <!-- steps -->
  <ol class="mb-4 flex flex-wrap gap-1 text-[11px]" aria-label="Steps">
    {#each STEPS as s, i (s)}
      <li class="rounded-full px-2.5 py-1 {i === step ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40' : i < step ? 'text-zinc-400' : 'text-zinc-600'}">{i + 1}. {s}</li>
    {/each}
  </ol>

  {#if step === 0}
    <p class="text-sm text-zinc-300">Which areas of your life do you want to steer? Pick a few — fewer is better.</p>
    <div class="mt-3 flex flex-wrap gap-2">
      {#each PRESETS as p (p.title)}
        <button type="button" class="rounded-full px-3 py-1.5 text-sm ring-1 transition-colors {chosen(p.title) ? 'bg-indigo-500/15 text-indigo-100 ring-indigo-500/50' : 'text-zinc-300 ring-zinc-700 hover:ring-zinc-500'}" aria-pressed={chosen(p.title)} onclick={() => togglePreset(p)}>
          {p.icon} {p.title}
        </button>
      {/each}
      {#each areas.filter((a) => !PRESETS.some((p) => p.title.toLowerCase() === a.title.toLowerCase())) as a (a.key)}
        <span class="rounded-full bg-indigo-500/15 px-3 py-1.5 text-sm text-indigo-100 ring-1 ring-indigo-500/50">{a.icon || ''} {a.title}</span>
      {/each}
    </div>
    <form class="mt-3 flex gap-2" onsubmit={addCustom}>
      <input class="input min-w-0 flex-1 text-sm" placeholder="Another area…" bind:value={custom} />
      <button class="btn btn-ghost text-sm ring-1 ring-zinc-700" type="submit" disabled={!custom.trim()}>Add</button>
    </form>
    <p class="mt-2 text-[11px] text-zinc-500">Study collects your course and exam quests automatically.</p>
  {:else if step === 1}
    <p class="text-sm text-zinc-300">Imagine it's five years from now and things went well. Where are you?</p>
    <div class="mt-3 flex flex-col gap-3">
      {#each areas as a (a.key)}
        <label class="text-xs text-zinc-400">{a.icon || ''} {a.title}
          <textarea class="input mt-1 min-h-16 w-full resize-y text-sm" placeholder="In 5 years I…" bind:value={a.vision}></textarea>
        </label>
      {/each}
    </div>
  {:else if step === 2}
    <p class="text-sm text-zinc-300">What would bring you closer this year or semester? One to three concrete goals per area — something you can tell you've reached.</p>
    <div class="mt-3 flex flex-col gap-4">
      {#each areas as a (a.key)}
        <div>
          <p class="text-xs font-medium text-zinc-400">{a.icon || ''} {a.title}</p>
          {#each a.goals as g (g.key)}
            <div class="mt-1.5 flex gap-2">
              <input class="input min-w-0 flex-1 text-sm" placeholder="e.g. Pass all exams this semester" bind:value={g.title} />
              <input class="input !w-36 text-sm" type="date" bind:value={g.date} aria-label="By" title="By (optional)" />
            </div>
          {/each}
          {#if a.goals.length < 3}
            <button type="button" class="mt-1 text-xs text-zinc-500 hover:text-zinc-300" onclick={() => (a.goals = [...a.goals, emptyGoal()])}>+ another goal</button>
          {/if}
        </div>
      {/each}
    </div>
  {:else if step === 3}
    {#if goalsWithTitle.length}
      <p class="text-sm text-zinc-300">For each goal: what's the first push of a few weeks that moves it forward?</p>
      <div class="mt-3 flex flex-col gap-3">
        {#each goalsWithTitle as { a, g } (g.key)}
          <label class="text-xs text-zinc-400"><span class="text-zinc-500">{a.icon || ''} {a.title} ·</span> {g.title}
            <input class="input mt-1 w-full text-sm" placeholder="A quest, e.g. Draft the thesis outline" bind:value={g.quest} />
          </label>
        {/each}
      </div>
    {:else}
      <p class="text-sm text-zinc-500">No goals yet — go back a step, or create the areas now and add goals later.</p>
    {/if}
  {:else}
    {#if questsWithTitle.length}
      <p class="text-sm text-zinc-300">And the first steps — small enough to do this week.</p>
      <div class="mt-3 flex flex-col gap-4">
        {#each questsWithTitle as { g } (g.key)}
          <div>
            <p class="text-xs text-zinc-400">{g.quest}</p>
            {#each g.tasks as _, i (i)}
              <input class="input mt-1.5 w-full text-sm" placeholder={i === 0 ? 'e.g. Book a meeting with my supervisor' : 'Another step (optional)'} bind:value={g.tasks[i]} />
            {/each}
          </div>
        {/each}
      </div>
    {:else}
      <p class="text-sm text-zinc-500">No quests to fill — that's fine, you can break things down later in Direction.</p>
    {/if}
  {/if}

  {#if error}<p class="mt-3 text-sm text-rose-400" role="alert">{error}</p>{/if}

  {#snippet footer()}
    {#if step > 0}<button type="button" class="btn btn-ghost mr-auto text-sm" onclick={() => step--}><Icon name="chevronLeft" cls="w-4 h-4" /> Back</button>{/if}
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>Cancel</button>
    {#if step < STEPS.length - 1}
      <button type="button" class="btn btn-primary text-sm" disabled={!canNext} onclick={() => step++}>Next <Icon name="chevronRight" cls="w-4 h-4" /></button>
    {:else}
      <button type="button" class="btn btn-primary text-sm" disabled={saving} onclick={create}>{saving ? 'Creating…' : 'Create'}</button>
    {/if}
  {/snippet}
</Modal>
