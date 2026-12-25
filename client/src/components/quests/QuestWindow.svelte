<script>
  // One quest, opened from its card: Focus, its routines and tasks (tick off, add;
  // a new one can repeat and is a routine then), tasks of its
  // course that could join, and the ways to edit, complete or reopen it.
  // The lists come from the Quests tab, which reloads after every change.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import WeekDots from '../WeekDots.svelte';
  import WhenLabel from '../WhenLabel.svelte';
  import { addTyped, isForToday, logRoutine, repeatText } from '../../lib/routines.js';
  import { parseQuickTask } from '../../lib/quickDate.js';
  import { dueLabel, fmtDate, taskTitle, todayIso } from '../../lib/util.js';
  import { fmtHours, tracksTime, timer, focusOn, stopTimer } from '../../lib/quests.svelte.js';

  let {
    open = $bindable(false),
    quest = null,
    tasks = [], // all of the quest's tasks
    routines = [], // its routines (not paused)
    toAdd = [], // open tasks of its course that aren't in a quest
    canMove = [false, false], // earlier / later in its group
    onchange = () => {},
    onopen = () => {}, // a task was clicked
    onroutine = () => {}, // a routine was clicked, or a new one needs more than the chips offer
    onedit = () => {},
    onend = () => {},
    onmove = () => {},
  } = $props();

  let title = $state('');
  let freq = $state(''); // picked under the add field
  let ignoreDate = $state(false);
  const parsed = $derived(ignoreDate ? { title: title.trim(), due: null, routine: null } : parseQuickTask(title));
  let error = $state('');
  let showDone = $state(false);
  let lastId = null;
  $effect(() => {
    if (open && quest?.id !== lastId) {
      lastId = quest?.id ?? null;
      title = error = freq = '';
      ignoreDate = showDone = false;
    }
    if (!open) lastId = null;
  });

  const today = todayIso();
  const active = $derived(quest?.status === 'active');
  const openTasks = $derived(
    tasks.filter((t) => !t.done && t.kind !== 'exam').sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.id - b.id)
  );
  const doneTasks = $derived(tasks.filter((t) => t.done).sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || '')));
  const tracked = $derived(tracksTime(quest));
  const line = $derived.by(() => {
    if (!quest) return '';
    if (!active) return `${quest.status === 'completed' ? tr('Completed') : tr('Archived')}${quest.completed_at ? ` ${fmtDate(quest.completed_at)}` : ''}${quest.total_seconds ? tr(', {time} in total', { time: fmtHours(quest.total_seconds) }) : ''}`;
    return [quest.ends_on ? tr('Until {date}', { date: fmtDate(`${quest.ends_on}T12:00`) }) : tr('No end date'), ...(tracked ? [tr('{time} this week', { time: fmtHours(quest.range_seconds) }), tr('{time} in total', { time: fmtHours(quest.total_seconds) })] : [tr('time isn’t tracked')])].join(', ');
  });

  async function run(fn) {
    error = '';
    try {
      await fn();
    } catch (e) {
      error = e.message;
    }
    onchange();
  }
  const toggle = (t) => run(() => api.patch(`/api/tasks/${t.id}`, { done: !t.done }));
  const join = (ids) => run(() => api.post(`/api/quests/${quest.id}/tasks`, { task_ids: ids }));
  const reopen = () => run(async () => (await api.post(`/api/quests/${quest.id}/reopen`), (open = false)));
  const running = $derived(!!quest && timer.running?.quest_id === quest.id);
  const focus = () => run(async () => (running ? await stopTimer() : (await focusOn(quest), (open = false))));
  const toggleRoutine = (r) => run(() => logRoutine(r, !r.done));
  // The name of what's being added, with a time if there is one: routines have none.
  const named = () => [parsed.title, parsed.due?.slice(11, 16)].filter(Boolean).join(' ');
  function add(e) {
    e.preventDefault();
    if (!parsed.title) return;
    const what = freq && !parsed.routine ? { ...parsed, routine: { name: named(), frequency: freq } } : parsed;
    title = freq = '';
    ignoreDate = false;
    run(() => addTyped(what, { quest_id: quest.id }, false));
  }
  function custom() {
    onroutine({ name: named(), quest_id: quest.id, frequency: 'weekly' });
    title = freq = '';
  }
</script>

<Modal bind:open title={quest ? `${quest.icon ? `${quest.icon} ` : ''}${quest.title}` : ''}>
  {#if quest}
    <div class="-mt-3 flex items-center gap-2">
      <p class="min-w-0 flex-1 text-[13px] text-zinc-400">{line}</p>
      {#if canMove[0] || canMove[1]}
        <span class="flex shrink-0">
          <button type="button" class="btn btn-ghost !p-1.5 disabled:!opacity-20" aria-label={tr('Move the quest earlier')} title={tr('Move earlier')} disabled={!canMove[0]} onclick={() => onmove(quest, -1)}><Icon name="chevronLeft" cls="w-3.5 h-3.5" /></button>
          <button type="button" class="btn btn-ghost !p-1.5 disabled:!opacity-20" aria-label={tr('Move the quest later')} title={tr('Move later')} disabled={!canMove[1]} onclick={() => onmove(quest, 1)}><Icon name="chevronRight" cls="w-3.5 h-3.5" /></button>
        </span>
      {/if}
    </div>
    {#if active && (tracked || running)}
      <button type="button" class="btn mt-3 {running ? 'bg-rose-600 text-white hover:bg-rose-500' : 'btn-primary'}" onclick={focus}><Icon name={running ? 'stop' : 'play'} cls="w-4 h-4" /> {running ? tr('Stop focusing') : tr('Focus on this quest')}</button>
    {/if}
    {#if quest.description}<p class="mt-2 whitespace-pre-line text-[13px] text-zinc-400">{quest.description}</p>{/if}

    {#if active && routines.length}
      <h3 class="mt-5 text-[13px] font-medium text-zinc-400">{tr('Routines')}</h3>
      <ul class="flex flex-col divide-y divide-zinc-800">
        {#each routines as r (r.id)}
          <li class="flex min-h-11 items-center gap-3 py-1">
            <button type="button" class="tap grid h-5 w-5 shrink-0 place-items-center rounded-full ring-1 {r.done ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/60' : `text-transparent hover:ring-indigo-400 ${isForToday(r) ? 'ring-zinc-600' : 'ring-zinc-700'}`}" aria-label={r.done ? tr('Mark “{title}” not done', { title: r.name }) : tr('Mark “{title}” done', { title: r.name })} onclick={() => toggleRoutine(r)}><Icon name="check" cls="w-3 h-3" /></button>
            <button type="button" class="min-w-0 flex-1 py-1.5 text-left" onclick={() => onroutine(r)}>
              <span class="block text-sm {r.done ? 'text-zinc-500 line-through' : 'text-zinc-100'}">{r.name}</span>
              <span class="block text-xs text-zinc-500">{repeatText(r)}</span>
            </button>
            <WeekDots week={r.week} today={r.week_today} color={quest.color} size={9} />
          </li>
        {/each}
      </ul>
      <h3 class="mt-5 text-[13px] font-medium text-zinc-400">{tr('Tasks')}</h3>
    {/if}
    <ul class="{active && routines.length ? '' : 'mt-3'} flex flex-col divide-y divide-zinc-800">
      {#each openTasks as t (t.id)}
        <li class="flex min-h-11 items-center gap-3 py-1">
          <button type="button" class="tap h-5 w-5 shrink-0 rounded-full ring-1 ring-zinc-600 hover:ring-indigo-400" aria-label={tr('Mark “{title}” done', { title: taskTitle(t) })} onclick={() => toggle(t)}></button>
          <button type="button" class="min-w-0 flex-1 py-1.5 text-left text-sm text-zinc-100 hover:text-white" onclick={() => onopen(t)}>{taskTitle(t)}</button>
          {#if t.due}<span class="shrink-0 text-xs {t.due.slice(0, 10) < today ? 'text-rose-300' : 'text-zinc-500'}">{dueLabel(t.due)}</span>{/if}
        </li>
      {:else}
        {#if active}<li class="py-2 text-sm text-zinc-500">{tr('What’s the next step? Add a task.')}</li>{/if}
      {/each}
    </ul>

    {#if active}
      <form class="mt-3 flex gap-2" onsubmit={add}>
        <input class="input min-w-0 flex-1" placeholder={tr('Add a task')} bind:value={title} oninput={() => (ignoreDate = false)} aria-label={tr('New task')} autocomplete="off" />
        <button type="submit" class="btn btn-line" disabled={!parsed.title}>{tr('Add')}</button>
      </form>
      {#if parsed.due || parsed.routine}
        <div class="mt-2"><WhenLabel due={parsed.due} routine={parsed.routine} onclear={() => (ignoreDate = true)} /></div>
      {/if}
      {#if parsed.title && !parsed.routine}
        <div class="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={tr('Repeat')}>
          {#each [['', tr('Once')], ['daily', tr('Every day')], ['weekdays', tr('Weekdays')]] as [f, label] (f)}
            <button type="button" class="tap rounded-lg px-2.5 py-1 text-[13px] ring-1 {freq === f ? 'bg-indigo-500/20 text-indigo-100 ring-indigo-500/50' : 'text-zinc-300 ring-zinc-700 hover:bg-zinc-800'}" aria-pressed={freq === f} onclick={() => (freq = f)}>{label}</button>
          {/each}
          <button type="button" class="tap rounded-lg px-2.5 py-1 text-[13px] text-zinc-300 ring-1 ring-zinc-700 hover:bg-zinc-800" onclick={custom}>{tr('More…')}</button>
        </div>
      {/if}
      {#if toAdd.length}
        <div class="mt-3 rounded-lg bg-indigo-500/[0.06] p-2.5 ring-1 ring-indigo-500/20">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-indigo-200">{tr('Open in {course_name}, not in this quest yet', { course_name: quest.course_name })}</span>
            <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs text-indigo-200" onclick={() => join(toAdd.map((t) => t.id))}>{tr('Add all')}</button>
          </div>
          <ul class="mt-1">
            {#each toAdd as t (t.id)}
              <li class="flex items-center gap-2 py-0.5 text-[13px] text-zinc-300">
                <span class="min-w-0 flex-1 truncate">{t.title}</span>
                {#if t.due}<span class="text-xs text-zinc-500">{dueLabel(t.due)}</span>{/if}
                <button type="button" class="tap btn btn-ghost !p-1.5 text-indigo-300" aria-label={tr('Add “{title}” to this quest', { title: t.title })} onclick={() => join([t.id])}><Icon name="plus" cls="w-3.5 h-3.5" /></button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    {/if}

    {#if doneTasks.length}
      <button type="button" class="btn btn-ghost -ml-2.5 mt-3 !px-2.5 !py-1.5 text-[13px] text-zinc-400" aria-expanded={showDone} onclick={() => (showDone = !showDone)}>
        <Icon name="chevronRight" cls="w-3.5 h-3.5 transition-transform {showDone ? 'rotate-90' : ''}" />{tr('{n} done', { n: doneTasks.length })}
      </button>
      {#if showDone}
        <ul class="mt-1 max-h-56 overflow-y-auto">
          {#each doneTasks as t (t.id)}
            <li class="flex items-center gap-3 py-1.5">
              <button type="button" class="tap grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/60" aria-label={tr('Mark “{title}” not done', { title: taskTitle(t) })} onclick={() => toggle(t)}><Icon name="check" cls="w-3 h-3" /></button>
              <span class="min-w-0 flex-1 text-sm text-zinc-500 line-through">{taskTitle(t)}</span>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
    {#if error}<p class="mt-2 text-sm text-rose-400" role="alert">{error}</p>{/if}
  {/if}
  {#snippet footer()}
    {#if active}
      <button type="button" class="btn btn-ghost mr-auto text-sm" onclick={() => onend(quest)}><Icon name="check" cls="w-4 h-4" /> {tr('Complete quest')}</button>
    {:else}
      <button type="button" class="btn btn-ghost mr-auto text-sm" onclick={reopen}>{tr('Reopen')}</button>
    {/if}
    <button type="button" class="btn btn-line text-sm" onclick={() => onedit(quest)}>{tr('Edit quest')}</button>
  {/snippet}
</Modal>
