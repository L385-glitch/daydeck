<script>
  // Direction tab: the four layers as one board.
  //   Area  — a column group side by side with the others, separated by a
  //           vertical line in its colour; the vision under its name.
  //   Goal  — a column inside its area.
  //   Quest — a card in its goal's column; it grows with its open tasks.
  //   Task  — small horizontal cards inside the quest card, with ✓ and ▶.
  // Too many areas for the screen → the board scrolls sideways. Quests in an
  // area but in no goal get a "No goal" column; the Study area also gets an
  // "Exams to plan" column (exams that aren't quests yet). Goals without an
  // area and quests linked to nothing sit in a "No area" group at the end.
  // Only tasks can be timed — never a quest or anything above it.
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import EmptyState from '../EmptyState.svelte';
  import DirectionDialog from './DirectionDialog.svelte';
  import SetupFromTop from './SetupFromTop.svelte';
  import QuestDialog from './QuestDialog.svelte';
  import ExamQuestDialog from './ExamQuestDialog.svelte';
  import { api } from '../../lib/api.js';
  import { quests, loadQuests, fmtHours, daysUntil, timer, watchTimer, startTimer, stopTimer } from '../../lib/quests.svelte.js';
  import { direction, loadDirection, areaOfQuest, unlinkedQuests } from '../../lib/direction.svelte.js';
  import { loadExamSuggestions, visibleExams, dismissExam, studyArea } from '../../lib/examSuggestions.svelte.js';
  import { relDay, taskTitle, todayIso } from '../../lib/util.js';

  let dialog = $state({ open: false, kind: 'area', item: null });
  let questDialogOpen = $state(false);
  let questDialogQuest = $state(null);
  let breaking = $state(null); // goal id, 'a<areaId>' (no goal) with the "new quest" field open
  let newQuestTitle = $state('');
  let addingGoal = $state(null); // area id ('none' for goals without an area)
  let newGoalTitle = $state('');
  let addingTask = $state(null); // quest id with the "new task" field open
  let newTaskTitle = $state('');
  let showDone = $state(new Set()); // area ids (or 'none') showing their achieved/dropped goals
  let error = $state('');
  let setupOpen = $state(false);
  let examOpen = $state(false);
  let examFor = $state(null);
  let tasks = $state([]);
  const today = todayIso();

  async function load() {
    await Promise.all([
      loadDirection(),
      loadQuests(),
      loadExamSuggestions(),
      api
        .get('/api/tasks?all=1')
        .then((t) => (tasks = t))
        .catch(() => {}),
    ]);
  }
  load();
  $effect(() => onRefresh(load));
  $effect(() => watchTimer());

  const activeQuests = $derived(quests.list.filter((q) => q.status === 'active'));
  const goalsOf = (areaId) => direction.goals.filter((g) => (g.area_id ?? null) === areaId);
  const questsOfGoal = (goalId) => activeQuests.filter((q) => q.goal_id === goalId);
  // Quests directly in an area (no goal): own area, or the study area for course/exam quests.
  const directQuests = (area) => activeQuests.filter((q) => !q.goal_id && areaOfQuest(q)?.id === area.id);
  const looseGoals = $derived(goalsOf(null));
  const unlinked = $derived(unlinkedQuests());
  // Exams that could be quests: in the (first) Study area; without one, in the
  // "No area" group (or above the empty board on a fresh setup).
  const examsFor = (area) => (area.id === studyArea()?.id ? visibleExams() : []);
  const looseExams = $derived(studyArea() ? [] : visibleExams());
  const openTasksOf = (questId) =>
    tasks
      .filter((t) => t.quest_id === questId && !t.done && t.kind !== 'exam')
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (b.priority || 0) - (a.priority || 0));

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
  function openAddTask(q) {
    addingTask = q.id;
    newTaskTitle = '';
  }
  function addTask(e, q) {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;
    newTaskTitle = '';
    run(() => api.post('/api/tasks', { title, quest_id: q.id }));
  }
  const toggleTask = (t) => run(() => api.patch(`/api/tasks/${t.id}`, { done: !t.done }));
  // Focus works on tasks only: ▶ times this task (and stops whatever ran before).
  const playTask = (t) => run(() => (timer.running?.task_id === t.id ? stopTimer() : startTimer({ task_id: t.id })));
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
  const makeQuest = (exam) => ((examFor = exam), (examOpen = true));
  function toggleDone(id) {
    const s = new Set(showDone);
    s.has(id) ? s.delete(id) : s.add(id);
    showDone = s;
  }
  const byDate = (d) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const hasBoard = $derived(direction.areas.length || direction.goals.length || unlinked.length);
</script>

<div class="flex flex-wrap items-end justify-between gap-3">
  <div>
    <h2 class="text-xl font-semibold tracking-tight text-zinc-100">Direction</h2>
    <p class="mt-0.5 flex flex-wrap items-center gap-1 text-sm text-zinc-500">
      <span class="text-zinc-300">Areas</span> (5 years) › <span class="text-zinc-300">goals</span> (this year) › <span class="text-zinc-300">quests</span> (weeks) › <span class="text-zinc-300">tasks</span> (today)
    </p>
  </div>
  <div class="flex gap-2">
    <button type="button" class="btn btn-ghost text-sm ring-1 ring-zinc-800" onclick={() => (setupOpen = true)} title="Walk from your 5-year vision down to first tasks — e.g. at the start of a semester"><Icon name="compass" cls="w-4 h-4" /> Start from the top</button>
    <button type="button" class="btn btn-primary text-sm" onclick={() => openArea()}><Icon name="plus" cls="w-4 h-4" /> Area</button>
  </div>
</div>
{#if error}<p class="mt-2 text-sm text-rose-400" role="alert">{error}</p>{/if}

{#if direction.loaded && !hasBoard}
  {#if visibleExams().length}
    <div class="mt-4 flex flex-wrap items-start gap-3">{@render examColumn(visibleExams())}</div>
  {/if}
  <div class="card mt-4">
    <EmptyState
      icon="compass"
      title="Start from the top"
      text="Pick the few areas of life that matter most — study, health, career… — and write where you want to be in each in five years. Then break each one down into goals, quests and tasks."
      action={{ label: 'Start from the top', onclick: () => (setupOpen = true) }}
      secondary={{ label: 'Just add an area', onclick: () => openArea() }}
    />
  </div>
{:else}
  <!-- The board: areas side by side, scrolls sideways when they don't fit. -->
  <div class="board -mx-3 mt-5 overflow-x-auto px-3 pb-4 sm:-mx-4 sm:px-4 md:-mx-5 md:px-5">
    <div class="flex w-max items-stretch gap-6">
      {#each direction.areas as a, ai (a.id)}
        {@const goals = goalsOf(a.id)}
        {@const activeGoals = goals.filter((g) => g.status === 'active')}
        {@const doneGoals = goals.filter((g) => g.status !== 'active')}
        {@const direct = directQuests(a)}
        {@const exams = examsFor(a)}
        <section class="flex min-w-[18rem] flex-col border-l-2 pl-4" style="border-color: {a.color}" aria-label="Area: {a.title}">
          <!-- area head: as wide as its goal columns -->
          <div class="w-0 min-w-full">
            <p class="layer">Area</p>
            <div class="flex items-center gap-2">
              <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-zinc-800/70 text-base" style="color: {a.color}">
                {#if a.icon}{a.icon}{:else}<Icon name="compass" cls="w-4 h-4" />{/if}
              </span>
              <h3 class="min-w-0 truncate text-[17px] font-semibold text-zinc-100">{a.title}</h3>
              {#if a.kind}<span class="chip shrink-0 bg-zinc-800/60 text-[10.5px] text-zinc-400 ring-zinc-700">{a.kind === 'study' ? 'Study' : 'Work'}</span>{/if}
              <span class="ml-auto flex shrink-0 items-center">
                <button type="button" class="btn btn-ghost !p-1.5 disabled:!opacity-20" aria-label="Move {a.title} left" disabled={ai === 0} onclick={() => moveArea(a, -1)}><Icon name="chevronLeft" cls="w-3.5 h-3.5" /></button>
                <button type="button" class="btn btn-ghost !p-1.5 disabled:!opacity-20" aria-label="Move {a.title} right" disabled={ai === direction.areas.length - 1} onclick={() => moveArea(a, 1)}><Icon name="chevronRight" cls="w-3.5 h-3.5" /></button>
                <button type="button" class="btn btn-ghost !p-1.5" aria-label="Edit {a.title}" onclick={() => openArea(a)}><Icon name="edit" cls="w-3.5 h-3.5" /></button>
              </span>
            </div>
            <!-- The vision: plain text you can click into. -->
            <textarea
              class="mt-1 w-full resize-none rounded-md bg-transparent px-1 py-0.5 -mx-1 text-[13px] italic leading-relaxed text-zinc-400 placeholder-zinc-600 outline-none ring-zinc-700 field-sizing-content hover:ring-1 focus:bg-zinc-900 focus:not-italic focus:text-zinc-200 focus:ring-1"
              rows="1"
              placeholder="In 5 years I… (click to write your vision)"
              value={a.vision}
              aria-label="Vision for {a.title}"
              onblur={(e) => saveVision(a, e.currentTarget.value)}
            ></textarea>
            {#if doneGoals.length}
              <button type="button" class="tap mt-0.5 text-[11px] text-zinc-500 hover:text-zinc-300" onclick={() => toggleDone(a.id)}>{showDone.has(a.id) ? 'Hide' : 'Show'} {doneGoals.length} achieved / dropped goal{doneGoals.length === 1 ? '' : 's'}</button>
              {#if showDone.has(a.id)}{@render doneList(doneGoals)}{/if}
            {/if}
          </div>

          <!-- goal columns -->
          <div class="mt-3 flex flex-1 items-start gap-3">
            {#each activeGoals as g, gi (g.id)}
              {@render goalColumn(g, gi, activeGoals.length, a)}
            {/each}

            {#if direct.length || breaking === `a${a.id}`}
              <div class="column">
                <div class="column-head">
                  <p class="layer">No goal</p>
                  <p class="text-[13px] text-zinc-400">Quests right in {a.title}</p>
                </div>
                {#each direct as q (q.id)}{@render questCard(q)}{/each}
                {#if breaking === `a${a.id}`}{@render newQuestForm({ area: a })}{/if}
              </div>
            {/if}

            {#if exams.length}{@render examColumn(exams)}{/if}

            <!-- + Goal / + Quest without a goal -->
            <div class="flex w-44 shrink-0 flex-col gap-1.5">
              {#if addingGoal === a.id}
                {@render newGoalForm(a.id)}
              {:else}
                <button type="button" class="add-col" onclick={() => ((addingGoal = a.id), (newGoalTitle = ''))}><Icon name="plus" cls="w-4 h-4" /> Goal</button>
              {/if}
              {#if breaking !== `a${a.id}`}
                <button type="button" class="tap px-2 py-1 text-left text-[11.5px] text-zinc-500 hover:text-zinc-300" onclick={() => openBreak(`a${a.id}`)}>+ Quest without a goal</button>
              {/if}
            </div>
          </div>
        </section>
      {/each}

      <!-- No area: goals without an area, quests linked to nothing -->
      {#if looseGoals.length || unlinked.length || looseExams.length || addingGoal === 'none'}
        {@const activeLoose = looseGoals.filter((g) => g.status === 'active')}
        <section class="flex min-w-[18rem] flex-col border-l-2 border-dashed border-zinc-700 pl-4" aria-label="No area">
          <div class="w-0 min-w-full">
            <p class="layer">No area</p>
            <h3 class="text-[17px] font-semibold text-zinc-400">Not linked yet</h3>
            <p class="text-[12.5px] text-zinc-500">Link each quest to the goal (or area) it serves.</p>
          </div>
          <div class="mt-3 flex flex-1 items-start gap-3">
            {#each activeLoose as g, gi (g.id)}
              {@render goalColumn(g, gi, activeLoose.length, null)}
            {/each}
            {#if unlinked.length}
              <div class="column">
                <div class="column-head">
                  <p class="layer">No goal</p>
                  <p class="text-[13px] text-zinc-400">Quests in no area</p>
                </div>
                {#each unlinked as q (q.id)}{@render questCard(q, true)}{/each}
              </div>
            {/if}
            {#if looseExams.length}{@render examColumn(looseExams)}{/if}
          </div>
        </section>
      {/if}

      <!-- + Area -->
      <button type="button" class="add-col !h-auto min-h-40 w-44 self-stretch" onclick={() => openArea()}><Icon name="plus" cls="w-5 h-5" /> Area</button>
    </div>
  </div>
{/if}

{#snippet examColumn(exams)}
  <div class="column" aria-label="Exams to plan">
    <div class="column-head">
      <p class="layer">Exams to plan</p>
      <p class="text-[13px] text-zinc-400">From Study — not quests yet</p>
      <p class="mt-1 text-[11px] leading-snug text-zinc-500">“Make it a quest”: it ends on the exam day, goes under <span class="text-zinc-300">Pass all exams this semester</span> and starts with a “Learn the course” task.</p>
    </div>
    {#each exams as e (e.id)}
      <div class="rounded-xl border border-dashed border-zinc-700 p-3">
        <div class="flex items-start gap-2">
          <span class="leading-none">🎓</span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13.5px] font-medium text-zinc-200">{taskTitle(e)}</p>
            <p class="text-[11px] text-zinc-500">{e.due ? relDay(e.due.slice(0, 10)) : 'No date yet'}{#if e.course_tasks.length} · {e.course_tasks.length} course task{e.course_tasks.length === 1 ? '' : 's'}{/if}</p>
          </div>
          <button type="button" class="btn btn-ghost !p-1 text-zinc-500" aria-label="Don't suggest “{taskTitle(e)}”" title="Don't suggest this" onclick={() => dismissExam(e.id)}><Icon name="x" cls="w-3.5 h-3.5" /></button>
        </div>
        <button type="button" class="btn btn-ghost mt-2 !px-2 !py-1 text-xs text-indigo-300 ring-1 ring-zinc-700" onclick={() => makeQuest(e)}><Icon name="sparkles" cls="w-3.5 h-3.5" /> Make it a quest</button>
      </div>
    {/each}
  </div>
{/snippet}

{#snippet goalColumn(g, gi, count, area)}
  {@const qs = questsOfGoal(g.id)}
  {@const left = g.target_date ? daysUntil(g.target_date) : null}
  <div class="column" aria-label="Goal: {g.title}">
    <div class="column-head">
      <div class="flex items-center gap-1">
        <p class="layer flex-1">Goal</p>
        <button type="button" class="btn btn-ghost !p-1 disabled:!opacity-20" aria-label="Move goal left" disabled={gi === 0} onclick={() => moveGoal(g, -1)}><Icon name="chevronLeft" cls="w-3 h-3" /></button>
        <button type="button" class="btn btn-ghost !p-1 disabled:!opacity-20" aria-label="Move goal right" disabled={gi === count - 1} onclick={() => moveGoal(g, 1)}><Icon name="chevronRight" cls="w-3 h-3" /></button>
      </div>
      <button type="button" class="tap flex w-full items-start gap-1.5 text-left" onclick={() => openGoal(g)}>
        <Icon name="target" cls="mt-0.5 w-3.5 h-3.5 shrink-0 text-zinc-500" />
        <span class="min-w-0 flex-1 text-[14px] font-semibold leading-snug text-zinc-100 hover:text-white">{g.title}</span>
      </button>
      {#if g.target_date}
        <p class="mt-0.5 pl-5 text-[11px] {left != null && left < 30 ? 'text-amber-300' : 'text-zinc-500'}" title={g.target_date}>by {byDate(g.target_date)}</p>
      {/if}
    </div>
    {#each qs as q (q.id)}{@render questCard(q)}{/each}
    {#if breaking === g.id}
      {@render newQuestForm({ goal: g, area })}
    {:else}
      <button type="button" class="tap flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12.5px] {qs.length ? 'text-zinc-500' : 'text-indigo-300'} hover:bg-zinc-900 hover:text-indigo-200" onclick={() => openBreak(g.id)}>
        <Icon name="plus" cls="w-3.5 h-3.5" /> {qs.length ? 'Quest' : 'Break it down into a quest'}
      </button>
    {/if}
  </div>
{/snippet}

{#snippet questCard(q, linkable = false)}
  {@const open = openTasksOf(q.id)}
  {@const target = q.weekly_hours ? q.weekly_hours * 3600 : 0}
  {@const week = q.range_seconds || 0}
  {@const questRunning = !!timer.running && timer.running.quest_id === q.id}
  <article class="overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-zinc-800 {questRunning ? 'dd-running-ring' : ''}" style="box-shadow: inset 3px 0 0 {q.color}; --dd-ring: {q.color}" aria-label="Quest: {q.title}">
    <div class="px-3 pb-2 pl-4 pt-2.5">
      <p class="layer">Quest</p>
      <button type="button" class="tap w-full text-left text-[14px] font-semibold leading-snug text-zinc-100 hover:text-white" onclick={() => openQuest(q)}>{q.icon ? `${q.icon} ` : ''}{q.title}</button>
      <p class="mt-0.5 flex flex-wrap gap-x-2 text-[11px] tabular-nums text-zinc-500">
        <span title="This week">{fmtHours(week)}{target ? ` / ${fmtHours(target)}` : ''} this week</span>
        {#if q.ends_on}<span title={q.ends_on}>· ends {relDay(q.ends_on)}</span>{/if}
      </p>
      {#if target}
        <div class="mt-1.5 h-1 overflow-hidden rounded-full bg-zinc-800"><div class="h-full rounded-full" style="width: {Math.min(100, (week / target) * 100)}%; background: {q.color}"></div></div>
      {/if}
    </div>
    <!-- tasks: small horizontal cards -->
    <ul class="flex flex-col gap-1 px-2 pb-2 pl-3">
      {#each open as t (t.id)}
        {@const running = timer.running?.task_id === t.id}
        {@const overdue = t.due && t.due.slice(0, 10) < today}
        <li class="group flex items-center gap-2 rounded-lg bg-zinc-800/50 px-2 py-1.5 ring-1 ring-zinc-800 {running ? 'dd-running-ring' : ''}" style="--dd-ring: {q.color}">
          <button type="button" class="tap grid h-4 w-4 shrink-0 place-items-center rounded ring-1 ring-zinc-600 hover:ring-zinc-400" aria-label="Mark “{taskTitle(t)}” done" onclick={() => toggleTask(t)}></button>
          <span class="min-w-0 flex-1 truncate text-[12.5px] text-zinc-200" title={taskTitle(t)}>{taskTitle(t)}</span>
          {#if t.due}<span class="shrink-0 text-[10.5px] {overdue ? 'text-rose-300' : 'text-zinc-500'}">{relDay(t.due.slice(0, 10))}</span>{/if}
          <button
            type="button"
            class="btn btn-ghost shrink-0 !p-1 {running ? 'text-indigo-200' : 'text-zinc-500 opacity-70 group-hover:opacity-100'}"
            aria-label={running ? `Stop timing “${taskTitle(t)}”` : `Focus on “${taskTitle(t)}”`}
            title={running ? 'Stop' : 'Focus on this task'}
            onclick={() => playTask(t)}
          ><Icon name={running ? 'stop' : 'play'} cls="w-3.5 h-3.5" /></button>
        </li>
      {/each}
      {#if addingTask === q.id}
        <li>
          <form class="flex gap-1.5" onsubmit={(e) => addTask(e, q)}>
            <!-- svelte-ignore a11y_autofocus -->
            <input class="input min-w-0 flex-1 !py-1 text-[12.5px]" placeholder="A task for this quest" bind:value={newTaskTitle} autofocus onkeydown={(e) => e.key === 'Escape' && (addingTask = null)} />
            <button class="btn btn-ghost !px-2 !py-1 text-xs ring-1 ring-zinc-700" type="submit" disabled={!newTaskTitle.trim()}>Add</button>
          </form>
        </li>
      {:else}
        <li>
          <button type="button" class="tap flex w-full items-center gap-1 rounded-lg px-2 py-1 text-[12px] {open.length ? 'text-zinc-500' : 'text-indigo-300'} hover:bg-zinc-800/50 hover:text-zinc-200" onclick={() => openAddTask(q)}>
            <Icon name="plus" cls="w-3 h-3" /> {open.length ? 'Task' : 'Add the first task'}
          </button>
        </li>
      {/if}
    </ul>
    {#if linkable}
      <div class="border-t border-zinc-800 px-3 py-2 pl-4">
        <select class="input w-full !py-1 text-xs" aria-label="Link {q.title} to" onchange={(e) => link(q, e.currentTarget.value)}>
          <option value="">Link to a goal or area…</option>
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
      </div>
    {/if}
  </article>
{/snippet}

{#snippet newQuestForm(target)}
  <form class="flex gap-1.5" onsubmit={(e) => addQuest(e, target)}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="input min-w-0 flex-1 !py-1.5 text-[13px]" placeholder="A quest — a push of a few weeks" bind:value={newQuestTitle} autofocus onkeydown={(e) => e.key === 'Escape' && (breaking = null)} />
    <button class="btn btn-ghost !px-2.5 !py-1 text-xs ring-1 ring-zinc-700" type="submit" disabled={!newQuestTitle.trim()}>Add</button>
  </form>
{/snippet}

{#snippet newGoalForm(areaId)}
  <form class="flex flex-col gap-1.5 rounded-xl bg-zinc-900/60 p-2 ring-1 ring-zinc-800" onsubmit={(e) => addGoal(e, areaId)}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="input !py-1.5 text-[13px]" placeholder="A goal for this year" bind:value={newGoalTitle} autofocus onkeydown={(e) => e.key === 'Escape' && (addingGoal = null)} />
    <div class="flex gap-1.5">
      <button class="btn btn-primary flex-1 !py-1 text-xs" type="submit" disabled={!newGoalTitle.trim()}>Add goal</button>
      <button class="btn btn-ghost !py-1 text-xs" type="button" onclick={() => (addingGoal = null)}>Cancel</button>
    </div>
  </form>
{/snippet}

{#snippet doneList(list)}
  <div class="mt-1 flex flex-col">
    {#each list as g (g.id)}
      <button type="button" class="tap flex items-center gap-2 rounded-md px-1 py-0.5 text-left text-[12.5px] text-zinc-500 hover:bg-zinc-800/40" onclick={() => openGoal(g)}>
        <Icon name={g.status === 'achieved' ? 'check' : 'x'} cls="w-3.5 h-3.5 {g.status === 'achieved' ? 'text-emerald-400' : ''}" />
        <span class="truncate {g.status === 'dropped' ? 'line-through' : ''}">{g.title}</span>
      </button>
    {/each}
  </div>
{/snippet}

<SetupFromTop bind:open={setupOpen} ondone={load} />
<DirectionDialog bind:open={dialog.open} kind={dialog.kind} item={dialog.item} onsaved={load} />
<QuestDialog bind:open={questDialogOpen} quest={questDialogQuest} onsaved={load} />
<ExamQuestDialog bind:open={examOpen} exam={examFor} onsaved={load} />

<style>
  /* the small layer label above each level's name */
  .layer {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--dd-zinc-500);
  }
  /* a goal (or "No goal" / "Exams to plan") column */
  .column {
    display: flex;
    width: 17.5rem;
    flex-shrink: 0;
    flex-direction: column;
    gap: 0.5rem;
    border-radius: 0.875rem;
    background: color-mix(in srgb, var(--dd-zinc-900) 55%, transparent);
    padding: 0.5rem;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dd-zinc-800) 80%, transparent);
  }
  .column-head {
    padding: 0.25rem 0.375rem 0.25rem;
  }
  /* dashed "+ Goal" / "+ Area" */
  .add-col {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    height: 3rem;
    border-radius: 0.875rem;
    border: 1px dashed var(--dd-zinc-800);
    font-size: 0.875rem;
    color: var(--dd-zinc-500);
    transition: color 0.15s, border-color 0.15s;
  }
  .add-col:hover {
    border-color: var(--dd-zinc-600);
    color: var(--dd-zinc-300);
  }
</style>
