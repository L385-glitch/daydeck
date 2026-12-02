<script>
  // Direction tab (vertical coherence): from where you want to be in five
  // years down to the quests you work on now. One card per area of life —
  // its vision, its goals (this year / semester) and under each goal the
  // quests that move it forward. "Break it down" adds a quest under a goal;
  // "+ Goal" adds a goal to the area. Quests not linked to anything yet are
  // listed at the end, with a picker to link them. The Study area also lists
  // upcoming exams that aren't quests yet, with "Make it a quest".
  import Icon from '../Icon.svelte';
  import EmptyState from '../EmptyState.svelte';
  import DirectionDialog from './DirectionDialog.svelte';
  import SetupFromTop from './SetupFromTop.svelte';
  import QuestDialog from './QuestDialog.svelte';
  import ExamQuestDialog from './ExamQuestDialog.svelte';
  import { api } from '../../lib/api.js';
  import { quests, loadQuests, fmtHours, daysUntil } from '../../lib/quests.svelte.js';
  import { direction, loadDirection, areaOfQuest, unlinkedQuests } from '../../lib/direction.svelte.js';
  import { loadExamSuggestions, visibleExams, dismissExam, studyArea } from '../../lib/examSuggestions.svelte.js';
  import { relDay, taskTitle } from '../../lib/util.js';

  let dialog = $state({ open: false, kind: 'area', item: null });
  let questDialogOpen = $state(false);
  let questDialogQuest = $state(null);
  let breaking = $state(null); // goal id (or 'a<areaId>') with the "new quest" field open
  let newQuestTitle = $state('');
  let addingGoal = $state(null); // area id ('none' for goals without an area)
  let newGoalTitle = $state('');
  let showDone = $state(new Set()); // area ids showing their achieved/dropped goals
  let error = $state('');
  let setupOpen = $state(false);
  let examOpen = $state(false);
  let examFor = $state(null);

  async function load() {
    await Promise.all([loadDirection(), loadQuests(), loadExamSuggestions()]);
  }
  // Exams that could be quests: shown in the (first) Study area only.
  const examsFor = (area) => (area.id === studyArea()?.id ? visibleExams() : []);
  const makeQuest = (exam) => ((examFor = exam), (examOpen = true));
  load();

  const activeQuests = $derived(quests.list.filter((q) => q.status === 'active'));
  const goalsOf = (areaId) => direction.goals.filter((g) => (g.area_id ?? null) === areaId);
  const questsOfGoal = (goalId) => activeQuests.filter((q) => q.goal_id === goalId);
  // Quests directly in an area (no goal): own area, or the study area for course quests.
  const directQuests = (area) => activeQuests.filter((q) => !q.goal_id && areaOfQuest(q)?.id === area.id);
  const looseGoals = $derived(goalsOf(null));
  const unlinked = $derived(unlinkedQuests());

  async function run(fn) {
    error = '';
    try {
      await fn();
    } catch (e) {
      error = e.message;
    }
    await load();
  }

  // ---- order (‹ ›) ----
  function moveArea(a, dir) {
    const ids = direction.areas.map((x) => x.id);
    const i = ids.indexOf(a.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    run(() => api.put('/api/quests/areas/order', { ids }));
  }
  function moveGoal(g, dir) {
    const siblings = goalsOf(g.area_id ?? null).filter((x) => x.status === 'active');
    const ids = siblings.map((x) => x.id);
    const i = ids.indexOf(g.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    // Keep every other goal's place: send the full order with this pair swapped.
    const all = direction.goals.map((x) => x.id);
    const a = all.indexOf(ids[i]);
    const b = all.indexOf(ids[j]);
    [all[a], all[b]] = [all[b], all[a]];
    run(() => api.put('/api/quests/goals/order', { ids: all }));
  }

  // ---- adding ----
  function openBreak(key) {
    breaking = key;
    newQuestTitle = '';
  }
  function addQuest(e, { goal = null, area = null }) {
    e.preventDefault();
    const title = newQuestTitle.trim();
    if (!title) return;
    newQuestTitle = '';
    const color = area?.color || direction.areas.find((x) => x.id === goal?.area_id)?.color;
    run(() => api.post('/api/quests', { title, goal_id: goal?.id ?? null, area_id: goal ? null : area?.id ?? null, ...(color ? { color } : {}) }));
  }
  function addGoal(e, areaId) {
    e.preventDefault();
    const title = newGoalTitle.trim();
    if (!title) return;
    newGoalTitle = '';
    run(() => api.post('/api/quests/goals', { title, area_id: areaId === 'none' ? null : areaId }));
  }
  // Link a loose quest: value "g:ID" (a goal) or "a:ID" (an area).
  function link(q, value) {
    if (!value) return;
    const [k, id] = value.split(':');
    run(() => api.patch(`/api/quests/${q.id}`, k === 'g' ? { goal_id: Number(id) } : { goal_id: null, area_id: Number(id) }));
  }
  // Vision, edited in place.
  function saveVision(a, text) {
    if ((a.vision || '') === text) return;
    run(() => api.patch(`/api/quests/areas/${a.id}`, { vision: text }));
  }

  const openArea = (item = null) => (dialog = { open: true, kind: 'area', item });
  const openGoal = (item) => (dialog = { open: true, kind: 'goal', item });
  function openQuest(q) {
    questDialogQuest = q;
    questDialogOpen = true;
  }
  function toggleDone(id) {
    const s = new Set(showDone);
    s.has(id) ? s.delete(id) : s.add(id);
    showDone = s;
  }
  const byDate = (d) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
</script>

<div class="flex flex-wrap items-end justify-between gap-3">
  <div>
    <h2 class="text-xl font-semibold tracking-tight text-zinc-100">Direction</h2>
    <p class="mt-0.5 text-sm text-zinc-500">Where you want to be in five years → this year's goals → the quests that get you there → today's tasks.</p>
  </div>
  <div class="flex gap-2">
    <button type="button" class="btn btn-ghost text-sm ring-1 ring-zinc-800" onclick={() => (setupOpen = true)} title="Walk from your 5-year vision down to first tasks — e.g. at the start of a semester"><Icon name="compass" cls="w-4 h-4" /> Start from the top</button>
    <button type="button" class="btn btn-primary text-sm" onclick={() => openArea()}><Icon name="plus" cls="w-4 h-4" /> Area</button>
  </div>
</div>
{#if error}<p class="mt-2 text-sm text-rose-400" role="alert">{error}</p>{/if}

{#if direction.loaded && !direction.areas.length && !direction.goals.length}
  <div class="card mt-4">
    <EmptyState
      icon="compass"
      title="Start from the top"
      text="Pick the few areas of life that matter most — study, health, career… — and write where you want to be in each in five years. Then break each one down into goals and quests."
      action={{ label: 'Start from the top', onclick: () => (setupOpen = true) }}
      secondary={{ label: 'Just add an area', onclick: () => openArea() }}
    />
  </div>
{/if}

<div class="mt-4 flex flex-col gap-4">
  {#each direction.areas as a, ai (a.id)}
    {@const goals = goalsOf(a.id)}
    {@const activeGoals = goals.filter((g) => g.status === 'active')}
    {@const doneGoals = goals.filter((g) => g.status !== 'active')}
    {@const direct = directQuests(a)}
    {@const exams = examsFor(a)}
    <section class="card relative overflow-hidden">
      <span class="absolute inset-y-0 left-0 w-1" style="background: {a.color}"></span>
      <div class="flex items-start gap-3 p-4 pl-5">
        <div class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-800/70 text-lg" style="color: {a.color}">
          {#if a.icon}{a.icon}{:else}<Icon name="compass" cls="w-5 h-5" />{/if}
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <h3 class="truncate text-[16px] font-semibold text-zinc-100">{a.title}</h3>
            {#if a.kind}<span class="chip bg-zinc-800/60 text-[10.5px] text-zinc-400 ring-zinc-700">{a.kind === 'study' ? 'Study' : 'Work'}</span>{/if}
          </div>
          <!-- The vision: plain text you can click into. -->
          <textarea
            class="mt-1 w-full resize-none rounded-md bg-transparent px-1 py-0.5 -mx-1 text-[13px] leading-relaxed text-zinc-300 placeholder-zinc-600 outline-none ring-zinc-700 field-sizing-content hover:ring-1 focus:bg-zinc-900 focus:ring-1"
            rows="1"
            placeholder="In 5 years I… (click to write your vision)"
            value={a.vision}
            aria-label="Vision for {a.title}"
            onblur={(e) => saveVision(a, e.currentTarget.value)}
          ></textarea>
        </div>
        <div class="flex shrink-0 items-center">
          <button type="button" class="btn btn-ghost !p-1.5 disabled:!opacity-20" aria-label="Move up" disabled={ai === 0} onclick={() => moveArea(a, -1)}><Icon name="chevronUp" cls="w-3.5 h-3.5" /></button>
          <button type="button" class="btn btn-ghost !p-1.5 disabled:!opacity-20" aria-label="Move down" disabled={ai === direction.areas.length - 1} onclick={() => moveArea(a, 1)}><Icon name="chevronDown" cls="w-3.5 h-3.5" /></button>
          <button type="button" class="btn btn-ghost !p-1.5" aria-label="Edit {a.title}" onclick={() => openArea(a)}><Icon name="edit" cls="w-3.5 h-3.5" /></button>
        </div>
      </div>

      <div class="flex flex-col gap-2 border-t border-zinc-800/70 px-4 py-3 pl-5">
        {#each activeGoals as g, gi (g.id)}
          {@render goalBlock(g, gi, activeGoals.length, a)}
        {/each}

        {#if direct.length || breaking === `a${a.id}`}
          <div class="rounded-lg px-2 py-1.5">
            <p class="text-[11px] text-zinc-500">Directly in {a.title}</p>
            {@render questList(direct)}
            {#if breaking === `a${a.id}`}{@render newQuestForm({ area: a })}{/if}
          </div>
        {/if}

        {#if exams.length}
          <div class="rounded-lg border border-dashed border-zinc-700/80 px-2 py-1.5">
            <p class="text-[11px] text-zinc-500">Upcoming exams — not quests yet</p>
            <ul class="mt-1.5 flex flex-col gap-1 pl-5">
              {#each exams as e (e.id)}
                <li class="flex items-center gap-2 text-[13px]">
                  <span class="shrink-0 leading-none">🎓</span>
                  <span class="min-w-0 flex-1 truncate text-zinc-300">{taskTitle(e)}</span>
                  <span class="shrink-0 text-[11px] text-zinc-500">{e.due ? relDay(e.due.slice(0, 10)) : 'no date yet'}</span>
                  <button type="button" class="btn btn-ghost !px-2 !py-0.5 text-[11px] text-indigo-300" onclick={() => makeQuest(e)}>Make it a quest</button>
                  <button type="button" class="btn btn-ghost !p-1 text-zinc-500" aria-label="Don't suggest “{taskTitle(e)}”" title="Don't suggest this" onclick={() => dismissExam(e.id)}><Icon name="x" cls="w-3 h-3" /></button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}

        {#if addingGoal === a.id}
          <form class="flex gap-2" onsubmit={(e) => addGoal(e, a.id)}>
            <!-- svelte-ignore a11y_autofocus -->
            <input class="input min-w-0 flex-1 !py-1.5 text-sm" placeholder="A goal for this year, e.g. Run a half marathon" bind:value={newGoalTitle} autofocus onkeydown={(e) => e.key === 'Escape' && (addingGoal = null)} />
            <button class="btn btn-primary !py-1.5 text-sm" type="submit" disabled={!newGoalTitle.trim()}>Add</button>
          </form>
        {/if}
        <div class="flex flex-wrap gap-1">
          <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs" onclick={() => ((addingGoal = a.id), (newGoalTitle = ''))}><Icon name="plus" cls="w-3.5 h-3.5" /> Goal</button>
          <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs text-zinc-500" onclick={() => openBreak(`a${a.id}`)}><Icon name="plus" cls="w-3.5 h-3.5" /> Quest without a goal</button>
          {#if doneGoals.length}
            <button type="button" class="btn btn-ghost ml-auto !px-2 !py-1 text-xs text-zinc-500" onclick={() => toggleDone(a.id)}>{showDone.has(a.id) ? 'Hide' : 'Show'} {doneGoals.length} achieved / dropped</button>
          {/if}
        </div>
        {#if showDone.has(a.id)}
          {#each doneGoals as g (g.id)}
            <button type="button" class="flex items-center gap-2 rounded-lg px-2 py-1 text-left text-[13px] text-zinc-500 hover:bg-zinc-800/40" onclick={() => openGoal(g)}>
              <Icon name={g.status === 'achieved' ? 'check' : 'x'} cls="w-3.5 h-3.5 {g.status === 'achieved' ? 'text-emerald-400' : ''}" />
              <span class="truncate {g.status === 'dropped' ? 'line-through' : ''}">{g.title}</span>
            </button>
          {/each}
        {/if}
      </div>
    </section>
  {/each}

  {#if looseGoals.length || addingGoal === 'none'}
    <section class="card p-4">
      <h3 class="text-sm font-semibold text-zinc-300">Goals without an area</h3>
      <div class="mt-2 flex flex-col gap-2">
        {#each looseGoals.filter((g) => g.status === 'active') as g, gi (g.id)}
          {@render goalBlock(g, gi, looseGoals.length, null)}
        {/each}
      </div>
    </section>
  {/if}

  {#if unlinked.length}
    <section class="card p-4">
      <h3 class="text-sm font-semibold text-zinc-300">Not linked yet <span class="font-normal text-zinc-500">· {unlinked.length}</span></h3>
      <p class="mt-0.5 text-xs text-zinc-500">These quests don't lead anywhere yet — link each to the goal (or area) it serves.</p>
      <ul class="mt-2 flex flex-col gap-1.5">
        {#each unlinked as q (q.id)}
          <li class="flex items-center gap-2">
            <span class="h-2 w-2 shrink-0 rounded-full" style="background: {q.color}"></span>
            <button type="button" class="min-w-0 flex-1 truncate text-left text-[13px] text-zinc-200 hover:text-white" onclick={() => openQuest(q)}>{q.icon ? `${q.icon} ` : ''}{q.title}</button>
            <select class="input !w-48 !py-1 text-xs" aria-label="Link {q.title} to" onchange={(e) => link(q, e.currentTarget.value)}>
              <option value="">Link to…</option>
              {#each direction.areas as a (a.id)}
                <optgroup label={a.title}>
                  {#each goalsOf(a.id).filter((g) => g.status === 'active') as g (g.id)}<option value="g:{g.id}">{g.title}</option>{/each}
                  <option value="a:{a.id}">{a.title} (no goal)</option>
                </optgroup>
              {/each}
              {#if looseGoals.length}
                <optgroup label="Goals without an area">
                  {#each looseGoals.filter((g) => g.status === 'active') as g (g.id)}<option value="g:{g.id}">{g.title}</option>{/each}
                </optgroup>
              {/if}
            </select>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

{#snippet goalBlock(g, gi, count, area)}
  {@const qs = questsOfGoal(g.id)}
  {@const left = g.target_date ? daysUntil(g.target_date) : null}
  <div class="rounded-lg bg-zinc-900/50 px-3 py-2 ring-1 ring-zinc-800/80">
    <div class="flex items-center gap-2">
      <Icon name="target" cls="w-3.5 h-3.5 shrink-0 text-zinc-500" />
      <button type="button" class="min-w-0 flex-1 truncate text-left text-[14px] font-medium text-zinc-100 hover:text-white" onclick={() => openGoal(g)}>{g.title}</button>
      {#if g.target_date}
        <span class="shrink-0 text-[11px] {left != null && left < 30 ? 'text-amber-300' : 'text-zinc-500'}" title={g.target_date}>by {byDate(g.target_date)}</span>
      {/if}
      <button type="button" class="btn btn-ghost !p-1 disabled:!opacity-20" aria-label="Move goal up" disabled={gi === 0} onclick={() => moveGoal(g, -1)}><Icon name="chevronUp" cls="w-3 h-3" /></button>
      <button type="button" class="btn btn-ghost !p-1 disabled:!opacity-20" aria-label="Move goal down" disabled={gi === count - 1} onclick={() => moveGoal(g, 1)}><Icon name="chevronDown" cls="w-3 h-3" /></button>
    </div>
    {@render questList(qs)}
    {#if breaking === g.id}
      {@render newQuestForm({ goal: g, area })}
    {:else}
      <button type="button" class="mt-1 flex items-center gap-1 pl-5 text-[12px] {qs.length ? 'text-zinc-500' : 'text-indigo-300'} hover:text-indigo-200" onclick={() => openBreak(g.id)}>
        <Icon name="plus" cls="w-3 h-3" /> {qs.length ? 'Another quest' : 'Break it down into a quest'}
      </button>
    {/if}
  </div>
{/snippet}

{#snippet questList(qs)}
  {#if qs.length}
    <ul class="mt-1.5 flex flex-col gap-1 pl-5">
      {#each qs as q (q.id)}
        <li class="flex items-center gap-2 text-[13px]">
          <span class="h-2 w-2 shrink-0 rounded-full" style="background: {q.color}"></span>
          <button type="button" class="min-w-0 flex-1 truncate text-left text-zinc-300 hover:text-white" onclick={() => openQuest(q)}>{q.icon ? `${q.icon} ` : ''}{q.title}</button>
          <span class="shrink-0 text-[11px] tabular-nums text-zinc-500" title="This week · open tasks">{fmtHours(q.range_seconds || 0)} · {q.open_tasks} open</span>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet newQuestForm(target)}
  <form class="mt-1.5 flex gap-2 pl-5" onsubmit={(e) => addQuest(e, target)}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="input min-w-0 flex-1 !py-1 text-[13px]" placeholder="A quest — a push of a few weeks" bind:value={newQuestTitle} autofocus onkeydown={(e) => e.key === 'Escape' && (breaking = null)} />
    <button class="btn btn-ghost !px-2.5 !py-1 text-xs ring-1 ring-zinc-700" type="submit" disabled={!newQuestTitle.trim()}>Add</button>
  </form>
{/snippet}

<SetupFromTop bind:open={setupOpen} ondone={load} />
<DirectionDialog bind:open={dialog.open} kind={dialog.kind} item={dialog.item} onsaved={load} />
<QuestDialog bind:open={questDialogOpen} quest={questDialogQuest} onsaved={load} />
<ExamQuestDialog bind:open={examOpen} exam={examFor} onsaved={load} />
