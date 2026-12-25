<script>
  // Quests tab: your quests as small cards, grouped by area, at most five in a
  // row (fewer on narrow windows and phones). A card shows the name, until
  // when, the hours this week (or, where time isn't tracked, how many tasks are
  // done) and ▶ to focus on it; a click opens the quest with its tasks
  // (QuestWindow). Area headings only appear once there is an area. Exams that
  // aren't quests yet are one line each under the Study area's cards.
  // #/quests/quests?id=12 opens that quest.
  import { tr } from '../../i18n/index.js';
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import EmptyState from '../EmptyState.svelte';
  import AreaDialog from './AreaDialog.svelte';
  import QuestDialog from './QuestDialog.svelte';
  import FocusButton from './FocusButton.svelte';
  import QuestWindow from './QuestWindow.svelte';
  import TaskDialog from '../TaskDialog.svelte';
  import RoutineDialog from '../RoutineDialog.svelte';
  import { removedTasks } from '../../lib/taskActions.svelte.js';
  import EndQuestDialog from './EndQuestDialog.svelte';
  import ExamQuestDialog from './ExamQuestDialog.svelte';
  import { api } from '../../lib/api.js';
  import { registerShortcut } from '../../lib/shortcuts.js';
  import { quests, loadQuests, fmtHours, tracksTime, daysUntil, timer, watchTimer } from '../../lib/quests.svelte.js';
  import { areas, loadAreas, areaOfQuest, studyArea } from '../../lib/areas.svelte.js';
  import { examSuggestions, loadExamSuggestions, visibleExams, dismissExam } from '../../lib/examSuggestions.svelte.js';
  import { relDayIn, todayIso, fmtDate, taskTitle } from '../../lib/util.js';

  let tasks = $state([]);
  let view = $state('active'); // 'active' | 'ended'
  let openId = $state(Number((window.location.hash.match(/[?&]id=(\d+)/) || [])[1]) || null);
  let windowOpen = $state(!!openId);
  let formOpen = $state(false);
  let editing = $state(null);
  let endOpen = $state(false);
  let ending = $state(null);
  let examOpen = $state(false);
  let examFor = $state(null);
  let areaOpen = $state(false);
  let areaFor = $state(null);
  let routines = $state([]);
  let routine = $state(null);
  let routineOpen = $state(false);
  let task = $state(null); // opened from a quest's window, on top of it
  let taskOpen = $state(false);
  const today = todayIso();

  $effect(() => watchTimer());

  async function load() {
    await Promise.all([
      loadQuests(),
      loadAreas(),
      loadExamSuggestions(),
      api
        .get('/api/tasks?all=1')
        .then((t) => (tasks = t))
        .catch(() => {}), // offline: keep what we have
      api
        .get(`/api/routines?date=${today}`)
        .then((r) => (routines = r))
        .catch(() => {}),
    ]);
  }
  load();
  $effect(() => onRefresh(load));

  const active = $derived(quests.list.filter((q) => q.status === 'active'));
  const ended = $derived(quests.list.filter((q) => q.status !== 'active'));
  const exams = $derived(view === 'active' ? visibleExams() : []);

  // Areas in their order, then quests in no area. Empty areas show too
  // (otherwise they couldn't be renamed or deleted), but only under Active.
  const groups = $derived.by(() => {
    const list = view === 'active' ? active : ended;
    const study = studyArea();
    const out = areas.list
      .map((a) => ({ key: `a${a.id}`, area: a, items: list.filter((q) => areaOfQuest(q)?.id === a.id), exams: a.id === study?.id ? exams : [] }))
      .filter((g) => g.items.length || view === 'active');
    const rest = list.filter((q) => !areaOfQuest(q));
    const loose = study ? [] : exams;
    if (rest.length || loose.length) out.push({ key: 'none', area: null, items: rest, exams: loose });
    return out;
  });
  const opened = $derived(quests.list.find((q) => q.id === openId) || null);
  const siblings = $derived(opened ? groups.find((g) => g.items.some((q) => q.id === opened.id))?.items || [] : []);
  const at = $derived(siblings.findIndex((q) => q.id === openId));

  function show(q) {
    openId = q.id;
    windowOpen = true;
  }
  function openNew() {
    editing = null;
    formOpen = true;
  }
  function edit(q) {
    windowOpen = false;
    editing = q;
    formOpen = true;
  }
  function end(q) {
    windowOpen = false;
    ending = q;
    endOpen = true;
  }
  function makeQuest(exam) {
    examFor = exam;
    examOpen = true;
  }
  function editArea(a) {
    areaFor = a;
    areaOpen = true;
  }
  $effect(() => registerShortcut('new', openNew));

  // Earlier / later within its group: swaps places with the neighbour there.
  async function move(q, delta) {
    const other = siblings[at + delta];
    if (!other) return;
    const ids = active.map((x) => x.id);
    const [i, j] = [ids.indexOf(q.id), ids.indexOf(other.id)];
    [ids[i], ids[j]] = [ids[j], ids[i]];
    quests.list = [...ids.map((id) => quests.list.find((x) => x.id === id)), ...ended];
    await api.put('/api/quests/order', { ids }).catch(() => {});
    load();
  }

  async function saveAim(a, text) {
    const vision = text.trim();
    if ((a.vision || '') === vision) return;
    a.vision = vision;
    await api.patch(`/api/quests/areas/${a.id}`, { vision }).catch(() => {});
    loadAreas();
  }

  function dateLine(q) {
    if (q.status !== 'active') return `${q.status === 'completed' ? tr('Completed') : tr('Archived')}${q.completed_at ? ` ${fmtDate(q.completed_at)}` : ''}`;
    if (q.ends_on) {
      const d = daysUntil(q.ends_on);
      if (d < 0) return tr('Ended {date}', { date: fmtDate(`${q.ends_on}T12:00`) });
      if (d === 0) return tr('Until today');
      if (d === 1) return tr('Until tomorrow');
      return tr('Until {date}', { date: fmtDate(`${q.ends_on}T12:00`) });
    }
    if (q.starts_on && q.starts_on > today) return tr('Starts {date}', { date: fmtDate(`${q.starts_on}T12:00`) });
    return tr('No end date');
  }
</script>

<div class="flex flex-wrap items-center justify-between gap-2">
  <div class="flex rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-800" role="group" aria-label={tr('Which quests')}>
    {#each [['active', tr('Active'), active.length], ['ended', tr('Completed'), ended.length]] as [id, label, n] (id)}
      <button type="button" aria-pressed={view === id} class="rounded-md px-3 py-1.5 text-[13px] {view === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}" onclick={() => (view = id)}>{label} <span class="text-zinc-500">{n}</span></button>
    {/each}
  </div>
  <button type="button" class="btn btn-primary text-sm" onclick={openNew}><Icon name="plus" cls="w-4 h-4" /> {tr('New quest')}</button>
</div>

{#if quests.loaded && !active.length && view === 'active' && !groups.length}
  <div class="card mt-5">
    <EmptyState
      icon="quests"
      title={tr('No active quests')}
      text={tr('A quest is something you work towards for a few weeks, like an exam, a thesis or a trip. Its tasks go inside.')}
      action={{ label: tr('New quest'), onclick: openNew }}
    />
  </div>
{:else if view === 'ended' && !ended.length}
  <p class="mt-6 text-sm text-zinc-500">{tr('No completed quests yet.')}</p>
{/if}

{#each groups as g (g.key)}
  <section class="mt-6 first-of-type:mt-5">
    {#if areas.list.length}
      <div class="mb-2.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
        {#if g.area}
          <h2 class="flex items-center">
            <button type="button" class="tap group flex items-center gap-1.5 text-[16px] font-semibold text-zinc-100" title={tr('Edit this area')} onclick={() => editArea(g.area)}>
              {g.area.icon ? `${g.area.icon} ` : ''}{g.area.title}
              <Icon name="edit" cls="w-3.5 h-3.5 text-zinc-600 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 max-md:opacity-100" />
            </button>
          </h2>
          <input
            class="-mx-1 min-w-0 flex-[1_1_14rem] rounded-md bg-transparent px-1 py-1 text-[13px] text-zinc-400 placeholder-zinc-600 outline-none hover:bg-zinc-900 focus:bg-zinc-900 focus:text-zinc-200 focus:ring-1 focus:ring-zinc-700"
            value={g.area.vision}
            placeholder={tr('What are you aiming for? (optional)')}
            aria-label={tr('What are you aiming for in {title}?', { title: g.area.title })}
            onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onblur={(e) => saveAim(g.area, e.currentTarget.value)}
          />
        {:else}
          <h2 class="text-[16px] font-semibold text-zinc-400">{tr('No area')}</h2>
        {/if}
      </div>
    {/if}
    {#if g.items.length}
      <div class="quest-grid">
        {#each g.items as q (q.id)}
          {@const running = !!timer.running && timer.running.quest_id === q.id}
          <div
            class="card relative flex min-h-[7.75rem] flex-col p-3.5 transition-colors hover:bg-zinc-800/60 {q.status !== 'active' ? 'opacity-80' : ''} {running ? 'dd-running-ring' : ''}"
            style="--dd-ring: {q.color}"
            data-quest-card={q.id}
            data-running={running || undefined}
          >
            <!-- The whole card opens the quest; ▶ sits on top of it. -->
            <button type="button" class="flex gap-2 rounded text-left after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-indigo-400" onclick={() => show(q)}>
              <span class="mt-[5px] h-2.5 w-2.5 shrink-0 rounded-full" style="background: {q.color}"></span>
              <span class="line-clamp-3 min-w-0 text-[14.5px] font-semibold leading-snug text-zinc-100 [overflow-wrap:anywhere]">{q.icon ? `${q.icon} ` : ''}{q.title}</span>
            </button>
            <span class="mb-3 ml-[18px] mt-0.5 text-xs text-zinc-400">{dateLine(q)}</span>
            <div class="mt-auto flex items-end gap-2">
              <span class="min-w-0 flex-1 text-xs text-zinc-400">
                {#if !tracksTime(q) && !(q.done_tasks + q.open_tasks)}{tr('No tasks yet')}
                {:else if !tracksTime(q)}<span class="text-[19px] font-semibold tabular-nums text-zinc-50">{tr('{done_tasks} of {n}', { done_tasks: q.done_tasks, n: q.done_tasks + q.open_tasks })}</span> {tr('tasks done')}
                {:else if q.status === 'active'}<span class="text-[19px] font-semibold tabular-nums text-zinc-50">{fmtHours(q.range_seconds)}</span> {tr('this week')}
                {:else}<span class="text-[19px] font-semibold tabular-nums text-zinc-50">{fmtHours(q.total_seconds)}</span> {tr('in total')}{/if}
              </span>
              {#if q.status === 'active'}<FocusButton quest={q} big cls="relative z-[1] -mb-1 -mr-1" />{/if}
            </div>
          </div>
        {/each}
      </div>
    {:else if g.area}
      <p class="text-[13px] text-zinc-500">{tr('No quests here yet.')}</p>
    {/if}
    {#each g.exams as e (e.id)}
      <div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-zinc-400">
        <span>{tr('From Study:')} <span class="text-zinc-200">{taskTitle(e)}</span>{tr('{part} has no quest yet.', { part: e.due ? `, ${relDayIn(e.due)},` : '' })}</span>
        <button type="button" class="btn btn-line !px-2.5 !py-1 text-xs" onclick={() => makeQuest(e)}>{tr('Make it a quest')}</button>
        <button type="button" class="tap btn btn-ghost !p-1 text-zinc-500" aria-label={tr('Don’t suggest “{title}”', { title: taskTitle(e) })} title={tr('Don’t suggest this')} onclick={() => dismissExam(e.id)}><Icon name="x" cls="w-3.5 h-3.5" /></button>
      </div>
    {/each}
  </section>
{/each}

<QuestWindow
  bind:open={windowOpen}
  quest={opened}
  tasks={tasks.filter((t) => t.quest_id === openId && !removedTasks.has(t.id))}
  routines={routines.filter((r) => r.quest_id === openId && r.active !== 0)}
  toAdd={examSuggestions.add_tasks.find((x) => x.quest_id === openId)?.tasks || []}
  canMove={opened?.status === 'active' ? [at > 0, at >= 0 && at < siblings.length - 1] : [false, false]}
  onchange={load}
  onopen={(t) => ((task = t), (taskOpen = true))}
  onroutine={(r) => ((routine = r), (routineOpen = true))}
  onedit={edit}
  onend={end}
  onmove={move}
/>
<TaskDialog bind:open={taskOpen} {task} onchange={load} />
<RoutineDialog bind:open={routineOpen} {routine} onchange={load} />
<QuestDialog bind:open={formOpen} quest={editing} onsaved={load} />
<ExamQuestDialog bind:open={examOpen} exam={examFor} onsaved={load} />
<EndQuestDialog bind:open={endOpen} quest={ending} onsaved={load} />
<AreaDialog bind:open={areaOpen} area={areaFor} onsaved={load} />

<style>
  /* At most five in a row; a card never gets narrower than 10.5rem. */
  .quest-grid {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fill, minmax(max(10.5rem, calc((100% - 3rem) / 5)), 1fr));
  }
  @media (max-width: 480px) {
    .quest-grid {
      grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
    }
  }
</style>
