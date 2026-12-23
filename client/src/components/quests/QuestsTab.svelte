<script>
  // Quests tab: totals on top (hours all time, in progress, completed), then
  // the quests as big cards — this week's hours, a small trend line of the
  // last 8 weeks and the total; tap the title to edit, "open tasks" to see and
  // add tasks. Active / Completed switch between the two lists. Exams that
  // could be quests sit in a small dropdown and, when there's a Study area,
  // as cards in that area's group.
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import EmptyState from '../EmptyState.svelte';
  import QuestDialog from './QuestDialog.svelte';
  import EndQuestDialog from './EndQuestDialog.svelte';
  import ExamQuestDialog from './ExamQuestDialog.svelte';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { registerShortcut } from '../../lib/shortcuts.js';
  import { quests, loadQuests, fmtHours, daysUntil, weekRange, timer, watchTimer } from '../../lib/quests.svelte.js';
  import { direction, loadDirection, areaOfQuest } from '../../lib/direction.svelte.js';
  import { examSuggestions, loadExamSuggestions, visibleExams, dismissExam, studyArea } from '../../lib/examSuggestions.svelte.js';
  import { relDay, todayIso, fmtDate, taskTitle } from '../../lib/util.js';

  let tasks = $state([]);
  let expanded = $state(new Set());
  let view = $state('active'); // 'active' | 'ended'
  let sugOpen = $state(false);
  let weekly = $state({}); // quest id -> seconds per week, last SPARK_WEEKS (oldest first)
  const SPARK_WEEKS = 8;
  let dialogOpen = $state(false);
  let editing = $state(null);
  let endOpen = $state(false);
  let ending = $state(null);
  let newTask = $state({});
  const today = todayIso();

  // Suggestions (lib/examSuggestions): upcoming exams that could be quests,
  // and course tasks that could join a course's quest (tasks and deadlines
  // are never quests).
  // While one of a quest's tasks is being timed, its card gets the running light.
  $effect(() => watchTimer());
  const isRunning = (q) => !!timer.running && timer.running.quest_id === q.id;
  let examOpen = $state(false);
  let examFor = $state(null);

  async function load() {
    await Promise.all([loadQuests(), loadDirection(), loadExamSuggestions()]);
    try {
      const { from, to } = weekRange();
      const [t, wk] = await Promise.all([
        api.get('/api/tasks?all=1'),
        api.get(`/api/quests?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&weeks=${SPARK_WEEKS}`),
      ]);
      tasks = t;
      weekly = Object.fromEntries(wk.map((q) => [q.id, q.weekly_seconds || []]));
    } catch {
      /* keep what we have */
    }
  }
  load();
  $effect(() => onRefresh(load));

  const suggestedExams = $derived(visibleExams());
  const toAdd = (questId) => examSuggestions.add_tasks.find((x) => x.quest_id === questId)?.tasks || [];
  function makeQuest(exam) {
    examFor = exam;
    examOpen = true;
  }
  async function addToQuest(q, ids) {
    await api.post(`/api/quests/${q.id}/tasks`, { task_ids: ids });
    load();
  }

  const active = $derived(quests.list.filter((q) => q.status === 'active'));
  const ended = $derived(quests.list.filter((q) => q.status !== 'active'));
  const openTasksOf = (id) =>
    tasks
      .filter((t) => t.quest_id === id && !t.done)
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || b.priority - a.priority);

  function toggleExpanded(id) {
    const next = new Set(expanded);
    next.has(id) ? next.delete(id) : next.add(id);
    expanded = next;
  }

  function openNew() {
    editing = null;
    dialogOpen = true;
  }
  function openEdit(q) {
    editing = q;
    dialogOpen = true;
  }
  function openEnd(q) {
    ending = q;
    endOpen = true;
  }

  async function move(q, delta) {
    const ids = active.map((x) => x.id);
    const i = ids.indexOf(q.id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    quests.list = [...ids.map((id) => quests.list.find((x) => x.id === id)), ...ended];
    await api.put('/api/quests/order', { ids });
  }

  async function toggleTask(t) {
    await api.patch(`/api/tasks/${t.id}`, { done: !t.done });
    load();
  }

  async function addTask(e, q) {
    e.preventDefault();
    const title = (newTask[q.id] || '').trim();
    if (!title) return;
    newTask[q.id] = '';
    await api.post('/api/tasks', { title, quest_id: q.id });
    load();
  }

  async function reopen(q) {
    await api.post(`/api/quests/${q.id}/reopen`);
    load();
  }

  async function remove(q) {
    const ok = await confirmDialog({
      title: `Delete “${q.title}”?`,
      message: 'Its tasks stay in Tasks (without a quest) and its logged time stays in the log.',
      confirmLabel: 'Delete quest',
      danger: true,
    });
    if (!ok) return;
    await api.del(`/api/quests/${q.id}`);
    load();
  }

  function dateLine(q) {
    if (q.ends_on) {
      const d = daysUntil(q.ends_on);
      if (d > 1) return `${d} days left`;
      if (d === 1) return 'Ends tomorrow';
      if (d === 0) return 'Ends today';
      return `End date passed (${fmtDate(q.ends_on)})`;
    }
    if (q.starts_on && q.starts_on > today) return `Starts ${fmtDate(q.starts_on)}`;
    return '';
  }

  $effect(() => registerShortcut('new', openNew));

  const allTime = $derived(quests.list.reduce((n, q) => n + (q.total_seconds || 0), 0));
  const completedCount = $derived(quests.list.filter((q) => q.status === 'completed').length);
  const shownQuests = $derived(view === 'active' ? active : ended);

  // Grouped by area (Direction), in the areas' order; quests in no area last.
  // Without any areas it's one group with no heading, as before. Exams that
  // could be quests show up in the Study area (active view only).
  const groups = $derived.by(() => {
    const list = shownQuests;
    const study = view === 'active' ? studyArea() : null;
    const out = direction.areas
      .map((a) => ({
        key: `a${a.id}`,
        area: a,
        items: list.filter((q) => areaOfQuest(q)?.id === a.id),
        exams: a.id === study?.id ? suggestedExams : [],
      }))
      .filter((g) => g.items.length || g.exams.length);
    const rest = list.filter((q) => !areaOfQuest(q));
    // No Study area: exams to plan sit with the quests in no area.
    const loose = view === 'active' && !study ? suggestedExams : [];
    if (rest.length || loose.length || !out.length) out.push({ key: 'none', area: null, items: rest, exams: loose });
    out[out.length - 1].last = true;
    return out;
  });

  // Trend line: points in a 100×36 box (y grows down), and where it ends.
  function spark(id) {
    const w = weekly[id] || [];
    if (w.length < 2) return null;
    const max = Math.max(...w, 1);
    const pts = w.map((v, i) => ({ x: (i / (w.length - 1)) * 100, y: 34 - (v / max) * 30 }));
    return { line: pts.map((p) => `${p.x},${p.y}`).join(' '), end: pts[pts.length - 1] };
  }

  // Close the suggestions dropdown on an outside click or Escape.
  $effect(() => {
    if (!sugOpen) return;
    const onDown = (e) => !e.target.closest?.('[data-sug]') && (sugOpen = false);
    const onKey = (e) => e.key === 'Escape' && (sugOpen = false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  });
</script>

<!-- totals -->
<div class="card grid grid-cols-3 divide-x divide-zinc-800/70">
  <div class="p-4">
    <p class="text-[11px] text-zinc-500 sm:text-xs">Quest hours · all time</p>
    <p class="mt-1 text-xl font-semibold tabular-nums text-zinc-100 sm:text-2xl">{fmtHours(allTime)}</p>
  </div>
  <div class="p-4">
    <p class="text-[11px] text-zinc-500 sm:text-xs">In progress</p>
    <p class="mt-1 text-xl font-semibold tabular-nums text-zinc-100 sm:text-2xl">{active.length}</p>
  </div>
  <div class="p-4">
    <p class="flex items-center gap-1.5 text-[11px] text-zinc-500 sm:text-xs"><Icon name="trophy" cls="w-3.5 h-3.5 text-amber-300" />Completed</p>
    <p class="mt-1 text-xl font-semibold tabular-nums text-zinc-100 sm:text-2xl">{completedCount}</p>
  </div>
</div>

<!-- Active / Completed, suggestions, new -->
<div class="mt-4 flex flex-wrap items-center gap-2">
  <div class="flex rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-800" role="tablist" aria-label="Which quests">
    <button type="button" role="tab" aria-selected={view === 'active'} class="rounded-md px-3 py-1.5 text-[13px] {view === 'active' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}" onclick={() => (view = 'active')}>Active · {active.length}</button>
    <button type="button" role="tab" aria-selected={view === 'ended'} class="rounded-md px-3 py-1.5 text-[13px] {view === 'ended' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}" onclick={() => (view = 'ended')}>Completed · {ended.length}</button>
  </div>

  {#if suggestedExams.length}
    <div class="relative" data-sug>
      <button type="button" class="btn btn-ghost !px-2.5 !py-1.5 text-xs ring-1 ring-zinc-800" aria-expanded={sugOpen} aria-haspopup="true" onclick={() => (sugOpen = !sugOpen)}>
        <Icon name="sparkles" cls="w-3.5 h-3.5 text-indigo-400" />
        {suggestedExams.length} from exams
        <Icon name="chevronDown" cls="w-3.5 h-3.5 transition-transform {sugOpen ? 'rotate-180' : ''}" />
      </button>
      {#if sugOpen}
        <div class="absolute left-0 top-full z-30 mt-1 w-[min(22rem,calc(100vw-2rem))] rounded-xl bg-zinc-900 p-1.5 shadow-2xl ring-1 ring-zinc-700" role="menu">
          <p class="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">Exams that could be quests</p>
          <ul class="flex flex-col">
            {#each suggestedExams as e (e.id)}
              <li class="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-800/60">
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[13px] text-zinc-200">{taskTitle(e)}</span>
                  <span class="block text-[11px] text-zinc-500">
                    {#if e.due}{relDay(e.due.slice(0, 10))}{:else}No date yet{/if}{#if e.course_tasks.length} · {e.course_tasks.length} course task{e.course_tasks.length === 1 ? '' : 's'}{/if}
                  </span>
                </span>
                <button type="button" class="btn btn-ghost !px-2 !py-1 text-[11px] text-indigo-300" onclick={() => ((sugOpen = false), makeQuest(e))}>Make quest</button>
                <button type="button" class="btn btn-ghost !p-1 text-zinc-500" aria-label="Don't suggest “{taskTitle(e)}”" title="Don't suggest this" onclick={() => dismissExam(e.id)}><Icon name="x" cls="w-3.5 h-3.5" /></button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  {/if}

  <button type="button" class="btn btn-primary ml-auto text-sm" onclick={openNew}><Icon name="plus" cls="w-4 h-4" /> New quest</button>
</div>

{#if quests.loaded && !quests.list.length}
  {#if suggestedExams.length}
    <!-- A fresh setup with exams in Study: start from those. -->
    <section class="mt-4">
      <h3 class="text-[13px] font-semibold text-zinc-200">Your exams from Study — start here</h3>
      <p class="mt-0.5 text-xs text-zinc-500">“Make it a quest”: it ends on the exam day, goes under the goal <span class="text-zinc-300">Pass all exams this semester</span> and starts with a “Learn the course” task you can focus on.</p>
      <div class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {#each suggestedExams as e (e.id)}{@render examCard(e)}{/each}
      </div>
    </section>
  {/if}
  <div class="card mt-4">
    <EmptyState
      icon="quests"
      title={suggestedExams.length ? 'Or start your own quest' : 'No quests yet'}
      text="A quest is a goal you work towards over weeks — a thesis, a trip, getting fit. Give tasks a quest and track the time you put in."
      action={{ label: suggestedExams.length ? 'New quest' : 'Create your first quest', onclick: openNew }}
    />
  </div>
{:else}
  <p class="mt-4 text-xs text-zinc-500">{view === 'active' ? 'Tap a quest to edit it; ✓ ends it.' : 'Ended quests keep their tasks and logged time.'}</p>

  {#each groups as grp (grp.key)}
    {#if groups.length > 1 || grp.area}
      <h3 class="mb-2 mt-5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 first:mt-3">
        {#if grp.area}<span class="h-2 w-2 rounded-full" style="background: {grp.area.color}"></span>{grp.area.icon ? `${grp.area.icon} ` : ''}{grp.area.title}{:else}Not in an area{/if}
        <span class="font-normal normal-case tracking-normal text-zinc-600">· {grp.items.length}{#if grp.exams.length} · {grp.exams.length} exam{grp.exams.length === 1 ? '' : 's'} to plan{/if}</span>
        {#if grp.area?.vision}<span class="hidden min-w-0 truncate font-normal normal-case tracking-normal text-zinc-500 md:inline" title={grp.area.vision}>— {grp.area.vision}</span>{/if}
      </h3>
    {/if}
    <div class="{groups.length > 1 || grp.area ? '' : 'mt-3'} grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {#each grp.items as q (q.id)}
        {@render card(q, active.indexOf(q))}
      {/each}
      {#each grp.exams as e (e.id)}
        {@render examCard(e)}
      {/each}
      {#if view === 'active' && grp.last}
        <button type="button" class="flex min-h-48 self-stretch flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-zinc-800 text-sm text-zinc-500 transition-colors hover:border-zinc-600 hover:text-zinc-300" onclick={openNew}>
          <Icon name="plus" cls="w-6 h-6" /> New quest
        </button>
      {/if}
    </div>
  {/each}
  {#if view === 'ended' && !ended.length}
    <p class="py-6 text-sm text-zinc-600">No ended quests yet.</p>
  {/if}
{/if}

<!-- An exam that isn't a quest yet, in the Study area: a dashed card. -->
{#snippet examCard(e)}
  <div class="flex flex-col gap-2 rounded-2xl border border-dashed border-zinc-700 p-4">
    <div class="flex items-start gap-2">
      <span class="text-lg leading-none">🎓</span>
      <div class="min-w-0 flex-1">
        <p class="truncate text-[14px] font-medium text-zinc-200">{taskTitle(e)}</p>
        <p class="mt-0.5 text-[11px] text-zinc-500">
          Exam · {#if e.due}{relDay(e.due.slice(0, 10))}{:else}no date yet{/if}{#if e.course_tasks.length} · {e.course_tasks.length} course task{e.course_tasks.length === 1 ? '' : 's'}{/if}
        </p>
      </div>
      <button type="button" class="btn btn-ghost !p-1 text-zinc-500" aria-label="Don't suggest “{taskTitle(e)}”" title="Don't suggest this" onclick={() => dismissExam(e.id)}><Icon name="x" cls="w-3.5 h-3.5" /></button>
    </div>
    <button type="button" class="btn btn-ghost self-start !px-2.5 !py-1 text-xs text-indigo-300 ring-1 ring-zinc-700" onclick={() => makeQuest(e)}><Icon name="sparkles" cls="w-3.5 h-3.5" /> Make it a quest</button>
  </div>
{/snippet}

{#snippet card(q, i)}
    {@const week = q.range_seconds || 0}
    {@const target = q.weekly_hours ? q.weekly_hours * 3600 : 0}
    {@const sp = spark(q.id)}
    {@const open = expanded.has(q.id)}
    {@const sub = [q.goal_title ? `↑ ${q.goal_title}` : null, q.course_name, view === 'active' ? dateLine(q) : `${q.status === 'completed' ? 'Completed' : 'Archived'}${q.completed_at ? ` ${fmtDate(q.completed_at)}` : ''}`].filter(Boolean).join(' · ')}
    {@const running = isRunning(q)}
    <section class="card group relative flex flex-col overflow-hidden {view === 'ended' ? 'opacity-80' : ''} {running ? 'dd-running-ring' : ''}" style="--dd-ring: {q.color}" data-quest-card={q.id} data-running={running || undefined} title={running ? `Timing “${timer.running.title}”` : undefined}>
      <div class="absolute inset-x-0 top-0 h-0.5" style="background: linear-gradient(90deg, {q.color}, transparent)"></div>
      <div class="flex items-start gap-3 p-5 pb-3">
        <div class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-zinc-800/70 text-lg" style="color: {q.color}">
          {#if q.icon}{q.icon}{:else}<Icon name="quests" cls="w-5 h-5" />{/if}
        </div>
        <button type="button" class="min-w-0 flex-1 text-left" onclick={() => openEdit(q)} title="Edit">
          <h2 class="line-clamp-2 text-[16px] font-semibold leading-snug text-zinc-100">{q.title}</h2>
          {#if sub}<p class="mt-0.5 truncate text-[11px] text-zinc-500">{sub}</p>{/if}
        </button>
        {#if view === 'active'}
          <div class="flex shrink-0 items-center opacity-60 transition-opacity group-hover:opacity-100">
            <button type="button" class="btn btn-ghost !p-1.5 disabled:!opacity-20" aria-label="Move earlier" title="Move earlier" disabled={i === 0} onclick={() => move(q, -1)}><Icon name="chevronLeft" cls="w-3.5 h-3.5" /></button>
            <button type="button" class="btn btn-ghost !p-1.5 disabled:!opacity-20" aria-label="Move later" title="Move later" disabled={i === active.length - 1} onclick={() => move(q, 1)}><Icon name="chevronRight" cls="w-3.5 h-3.5" /></button>
            <button type="button" class="btn btn-ghost !p-1.5" aria-label="End {q.title}" title="End quest" onclick={() => openEnd(q)}><Icon name="check" cls="w-4 h-4" /></button>
          </div>
        {/if}
      </div>

      <div class="mt-auto flex items-end gap-4 px-5 pb-4">
        <div class="shrink-0">
          <p class="text-4xl font-semibold tabular-nums tracking-tight text-zinc-50">{fmtHours(week)}</p>
          <p class="mt-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">This week{target ? ` · of ${fmtHours(target)}` : ''}</p>
        </div>
        <div class="min-w-0 flex-1">
          {#if sp}
            <div class="relative h-9">
              <svg class="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">
                <polyline points={sp.line} fill="none" stroke={q.color} stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
              </svg>
              <span class="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full" style="left: {sp.end.x}%; top: {(sp.end.y / 36) * 100}%; background: {q.color}"></span>
            </div>
          {/if}
          <p class="mt-1 text-right text-[11px] tabular-nums text-zinc-500" title="Last {SPARK_WEEKS} weeks in the line">{fmtHours(q.total_seconds)} total</p>
        </div>
      </div>
      {#if target}
        <div class="mx-5 -mt-1 mb-3 h-1 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true">
          <div class="h-full rounded-full" style="width: {Math.min(100, (week / target) * 100)}%; background: {q.color}"></div>
        </div>
      {/if}

      {#if view === 'active'}
        <button
          type="button"
          class="flex w-full items-center gap-1.5 border-t border-zinc-800/70 px-5 py-2 text-left text-xs text-zinc-400 hover:bg-zinc-800/30"
          onclick={() => toggleExpanded(q.id)}
          aria-expanded={open}
        >
          <Icon name="chevronRight" cls="w-3.5 h-3.5 transition-transform {open ? 'rotate-90' : ''}" />
          {q.open_tasks} open task{q.open_tasks === 1 ? '' : 's'} · {q.done_tasks} done
          {#if toAdd(q.id).length}<span class="text-indigo-300">· {toAdd(q.id).length} could join</span>{/if}
        </button>
      {:else}
        <div class="flex items-center justify-end gap-1 border-t border-zinc-800/70 px-4 py-2">
          <button type="button" class="btn btn-ghost text-xs" onclick={() => reopen(q)}>Reopen</button>
          <button type="button" class="btn btn-danger !p-1.5" aria-label="Delete {q.title}" onclick={() => remove(q)}><Icon name="trash" cls="w-3.5 h-3.5" /></button>
        </div>
      {/if}
      {#if open && view === 'active'}
      <div class="border-t border-zinc-800/70 px-5 pb-3 pt-2">
        <ul class="flex flex-col">
          {#each openTasksOf(q.id) as t (t.id)}
            <li class="flex items-center gap-3 py-1.5">
              <button
                type="button"
                class="tap h-[18px] w-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-indigo-400"
                aria-label="Mark “{taskTitle(t)}” done"
                onclick={() => toggleTask(t)}
              ></button>
              <span class="min-w-0 flex-1 truncate text-sm text-zinc-200">{taskTitle(t)}</span>
              {#if t.due}
                <span class="chip {t.due.slice(0, 10) < today ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">{relDay(t.due.slice(0, 10))}</span>
              {/if}
            </li>
          {/each}
        </ul>
        {#if toAdd(q.id).length}
          {@const extra = toAdd(q.id)}
          <div class="mt-2 rounded-lg bg-indigo-500/[0.06] p-2 ring-1 ring-indigo-500/20">
            <div class="flex items-center justify-between gap-2 px-1">
              <span class="text-[11px] text-indigo-200">Open in {q.course_name}, not in this quest yet</span>
              <button type="button" class="btn btn-ghost !px-2 !py-0.5 text-[11px] text-indigo-200" onclick={() => addToQuest(q, extra.map((t) => t.id))}>Add all</button>
            </div>
            <ul class="mt-1 flex flex-col">
              {#each extra as t (t.id)}
                <li class="flex items-center gap-2 px-1 py-1">
                  <span class="min-w-0 flex-1 truncate text-[13px] text-zinc-300">{t.title}</span>
                  {#if t.kind === 'deadline'}<span class="chip ring-amber-500/30 bg-amber-500/10 text-amber-300">Deadline</span>{/if}
                  {#if t.due}<span class="text-[11px] text-zinc-500">{relDay(t.due.slice(0, 10))}</span>{/if}
                  <button type="button" class="btn btn-ghost !p-1 text-indigo-300" aria-label="Add “{t.title}” to {q.title}" title="Add to this quest" onclick={() => addToQuest(q, [t.id])}><Icon name="plus" cls="w-3.5 h-3.5" /></button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
        <form class="mt-2 flex gap-2" onsubmit={(e) => addTask(e, q)}>
          <input class="input flex-1 !py-1.5" placeholder="Add a task to this quest…" bind:value={newTask[q.id]} />
          <button type="submit" class="btn btn-ghost ring-1 ring-zinc-700 text-xs">Add</button>
        </form>
      </div>
    {/if}
    </section>
{/snippet}

<QuestDialog bind:open={dialogOpen} quest={editing} onsaved={load} />
<ExamQuestDialog bind:open={examOpen} exam={examFor} onsaved={load} />
<EndQuestDialog bind:open={endOpen} quest={ending} onsaved={load} />
