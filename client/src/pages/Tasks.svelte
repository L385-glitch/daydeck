<script>
  // Tasks: one field to add (it understands dates, lib/quickDate.js; "Details"
  // has date, time, repeat and quest to click), then two columns. Left: to-dos
  // without a quest, by date — today (with what's late, its date in red) and the
  // next 7 days are open; later, undated and completed ones are folded with
  // their count (remembered on this device). Right: the tasks of each quest, the
  // next three and the rest behind "n more", with ▶ to focus on the quest.
  // Without quest tasks there's only the list. A click on a task opens it
  // (TaskDialog): notes, repeat, type, quest and delete. With a repeat it becomes
  // a routine, which isn't listed here but on the Routines page.
  // #/tasks?id=12 (e.g. a task clicked on Today) opens that task.
  import { tr } from '../i18n/index.js';
  import { onRefresh } from '../lib/refresh.js';
  import { tick } from 'svelte';
  import { registerShortcut } from '../lib/shortcuts.js';
  import Icon from '../components/Icon.svelte';
  import EmptyState from '../components/EmptyState.svelte';
  import TaskDialog from '../components/TaskDialog.svelte';
  import WhenLabel from '../components/WhenLabel.svelte';
  import RepeatPicker from '../components/RepeatPicker.svelte';
  import QuestSelect from '../components/quests/QuestSelect.svelte';
  import FocusButton from '../components/quests/FocusButton.svelte';
  import { api } from '../lib/api.js';
  import { toast } from '../lib/toast.svelte.js';
  import { removedTasks } from '../lib/taskActions.svelte.js';
  import { addTyped } from '../lib/routines.js';
  import { parseQuickTask } from '../lib/quickDate.js';
  import { todayIso, isoDate, addDays, relDay, dueLabel, repeatLabel, taskTitle } from '../lib/util.js';
  import { isEnabled } from '../modules/state.svelte.js';
  import { quests, loadQuests, questById } from '../lib/quests.svelte.js';

  // With the Quests section off, nothing quest-related is shown or sent.
  const questsOn = isEnabled('quests');
  if (questsOn) loadQuests();

  const today = todayIso();
  const weekEnd = isoDate(addDays(new Date(), 7));
  let all = $state([]);
  const tasks = $derived(all.filter((t) => !removedTasks.has(t.id)));
  let loading = $state(true);
  let loads = 0;
  // The list stays on screen while it reloads, so ticking a task doesn't jump
  // to the top. Several quick ticks: only the latest answer counts.
  async function load() {
    const mine = ++loads;
    try {
      const list = await api.get('/api/tasks?all=1');
      if (mine === loads) all = list;
    } catch {
      /* offline: keep what we have */
    } finally {
      loading = false;
    }
  }

  // ---------- the list ----------
  const day = (t) => t.due?.slice(0, 10); // without the time, if it has one
  const byDue = (a, b) => a.due.localeCompare(b.due) || a.id - b.id;
  // A task of an active quest is listed under it; everything else is a to-do.
  const questOf = (t) => {
    const q = questsOn ? questById(t.quest_id) : null;
    return q?.status === 'active' ? q : null;
  };
  const late = (t) => !t.done && t.due && day(t) < today;
  const groupOf = (t) => (t.done ? 'done' : questOf(t) ? `quest-${t.quest_id}` : !t.due ? 'none' : day(t) <= today ? 'today' : day(t) <= weekEnd ? 'week' : 'later');
  const GROUPS = [
    ['today', tr('Today')],
    ['week', tr('Next 7 days')],
    ['later', tr('Later')],
    ['none', tr('No date')],
    ['done', tr('Completed')],
  ];
  const groups = $derived.by(() => {
    const by = Object.fromEntries(GROUPS.map(([key]) => [key, []]));
    for (const t of tasks) by[groupOf(t)]?.push(t);
    for (const key of ['today', 'week', 'later']) by[key].sort(byDue);
    by.done.sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''));
    return GROUPS.map(([key, label]) => ({ key, label, items: by[key] })).filter((g) => g.items.length);
  });
  // The quest with the nearest date first.
  const byQuest = $derived.by(() => {
    const by = new Map();
    for (const t of tasks) if (!t.done && questOf(t)) by.set(t.quest_id, [...(by.get(t.quest_id) || []), t]);
    const at = (t) => t.due || '9999';
    return [...by]
      .map(([id, items]) => ({ quest: questById(id), items: items.sort((a, b) => at(a).localeCompare(at(b)) || a.id - b.id) }))
      .sort((a, b) => at(a.items[0]).localeCompare(at(b.items[0])) || (a.quest.ends_on || '9999').localeCompare(b.quest.ends_on || '9999') || a.quest.id - b.quest.id);
  });
  const FIRST = 3; // tasks shown per quest
  let wide = $state([]); // quests showing all their tasks
  const openCount = $derived(tasks.filter((t) => !t.done).length);
  const lateCount = $derived(tasks.filter(late).length);

  const FOLDS = ['later', 'none', 'done'];
  const FOLD_KEY = 'daydeck.tasks.unfolded';
  let unfolded = $state(
    (() => {
      try {
        return JSON.parse(localStorage.getItem(FOLD_KEY)) || [];
      } catch {
        return [];
      }
    })()
  );
  function fold(key, open) {
    unfolded = open ? [...new Set([...unfolded, key])] : unfolded.filter((k) => k !== key);
    try {
      localStorage.setItem(FOLD_KEY, JSON.stringify(unfolded));
    } catch {
      /* private mode */
    }
  }
  const SHOWN = 50; // completed tasks pile up forever
  let allDone = $state(false);

  // ---------- opening a task ----------
  let opened = $state(null);
  let dialogOpen = $state(false);
  function show(t) {
    opened = t;
    dialogOpen = true;
  }
  let marked = $state(null); // just added or linked to: lit up briefly
  async function point(t) {
    const g = groupOf(t);
    if (FOLDS.includes(g) && !unfolded.includes(g)) fold(g, true);
    if (questOf(t) && !wide.includes(t.quest_id)) wide = [...wide, t.quest_id];
    marked = t.id;
    await tick();
    document.getElementById(`task-${t.id}`)?.scrollIntoView({ block: 'nearest' });
    setTimeout(() => marked === t.id && (marked = null), 2500);
  }
  function openLinked() {
    const id = Number((window.location.hash.match(/^#\/tasks\?.*\bid=(\d+)/) || [])[1]);
    const t = id && all.find((x) => x.id === id);
    if (!t) return;
    history.replaceState(null, '', '#/tasks');
    show(t);
  }
  load().then(openLinked);
  $effect(() => onRefresh(load));
  $effect(() => {
    window.addEventListener('hashchange', openLinked);
    return () => window.removeEventListener('hashchange', openLinked);
  });

  // ---------- adding ----------
  let text = $state('');
  let ignoreDate = $state(false);
  let details = $state(false);
  let own = $state({}); // picked under Details: beats what the text says
  let newQuest = $state(null);
  let error = $state('');
  const parsed = $derived(ignoreDate ? { title: text.trim(), due: null, routine: null } : parseQuickTask(text));
  const date = $derived(own.date ?? parsed.due?.slice(0, 10) ?? '');
  const time = $derived(own.time ?? parsed.due?.slice(11, 16) ?? '');
  // How often: picked under Details, or written.
  const rule = $derived(own.rule ?? parsed.routine ?? { frequency: '' });
  const named = $derived(parsed.routine?.name ?? [parsed.title, time].filter(Boolean).join(' '));
  const routine = $derived(rule.frequency ? { ...rule, name: named } : null);
  const hasQuests = $derived(questsOn && quests.list.some((q) => q.status === 'active'));

  async function add(e) {
    e.preventDefault();
    if (!parsed.title) return;
    // Put together before the field is cleared: all of it follows from the text.
    // A time needs a day: today.
    const on = date || (time ? today : '');
    const what = { title: parsed.title, due: on ? `${on}${time ? `T${time}` : ''}` : null, routine };
    const typed = text;
    text = '';
    error = '';
    try {
      const { task } = await addTyped(what, { quest_id: questsOn ? newQuest : null });
      own = {};
      ignoreDate = false;
      await load();
      const added = all.find((x) => x.id === task?.id);
      if (added) point(added);
    } catch (err) {
      if (!text) text = typed;
      error = tr('Couldn’t add it: {message}', { message: err.message });
    }
  }

  // ---------- ticking off ----------
  async function toggle(t) {
    const before = { done: t.done, due: t.due };
    t.done = t.done ? 0 : 1;
    try {
      const r = await api.patch(`/api/tasks/${t.id}`, { done: !!t.done });
      if (r?.reminder_error) toast({ text: tr('Done here, but the calendar reminder wasn’t updated: {reminder_error}', { reminder_error: r.reminder_error }), error: true });
      // A repeating reminder's task opens again with the reminder's next date.
      if (t.done && r && !r.done && r.source === 'reminder') {
        t.done = 0;
        t.due = r.due;
        toast({ text: tr('“{title}” done — it repeats, next one {date}', { title: taskTitle(t), date: relDay(r.due.slice(0, 10)) }) });
        return;
      }
      if (t.done) {
        // Undo: a recurring task rolled over to its next date, so put the
        // date back; a normal one is simply reopened.
        const title = taskTitle(t);
        toast({
          text: t.repeat && r?.due ? tr('“{title}” done — next one {date}', { title, date: dueLabel(r.due) }) : tr('“{title}” done', { title }),
          action: {
            label: tr('Undo'),
            run: async () => {
              await api.patch(`/api/tasks/${t.id}`, t.repeat ? { due: before.due, done: false } : { done: false });
              load();
            },
          },
        });
      }
    } catch (e) {
      t.done = before.done;
      toast({ text: tr('Couldn’t update “{title}”: {message}', { title: taskTitle(t), message: e.message }), error: true });
    }
    // Recurring tasks roll over to the next due date — refresh to pick that up
    load();
  }

  const KIND = { exam: { label: tr('Exam'), cls: 'text-rose-300' }, deadline: { label: tr('Deadline'), cls: 'text-amber-300' } };
  const when = (t, group) => (group === 'today' && !late(t) ? t.due.slice(11, 16) : dueLabel(t.due));

  // N: add a task
  $effect(() => registerShortcut('new', () => document.getElementById('new-task')?.focus()));
</script>

<div>
  <header class="mb-4">
    <h1 class="text-xl font-semibold text-zinc-100">{tr('Tasks')}</h1>
    {#if !loading}<p class="mt-1 text-sm text-zinc-400">{tr('{openCount} open', { openCount })}{#if lateCount}<span class="text-rose-300">{tr(', {late} overdue', { late: lateCount })}</span>{/if}</p>{/if}
  </header>

  <form class="rounded-xl bg-zinc-900 p-1.5 ring-1 ring-zinc-700 focus-within:ring-indigo-500/70" onsubmit={add}>
    <div class="flex items-center gap-1.5">
      <input
        id="new-task"
        class="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-[15px] text-zinc-100 placeholder-zinc-500 outline-none"
        placeholder={tr('Add a task, e.g. Call the dentist fri 14:00')}
        aria-label={tr('Add a task')}
        bind:value={text}
        oninput={() => ((ignoreDate = false), (error = ''))}
        autocomplete="off"
      />
      <button type="button" class="btn btn-ghost shrink-0 !px-2.5 text-[13px] text-zinc-400" aria-expanded={details} onclick={() => (details = !details)}>{tr('Details')}</button>
      <button type="submit" class="btn btn-primary shrink-0" disabled={!parsed.title}>{tr('Add')}</button>
    </div>
    {#if date || time || routine || (newQuest && !details)}
      <div class="flex flex-wrap items-center gap-2 px-2 pb-1.5 pt-1">
        {#if date || time || routine}<WhenLabel due={`${date || today}${time ? `T${time}` : ''}`} {routine} onclear={() => ((ignoreDate = true), (own = {}))} />{/if}
        {#if newQuest && !details}<span class="text-[13px] text-zinc-400">{tr('in {title}', { title: questById(newQuest)?.title })}</span>{/if}
      </div>
    {/if}
    {#if details}
      <div class="flex flex-wrap gap-x-3 gap-y-4 border-t border-zinc-800 px-2.5 pb-2 pt-3">
        <div class="w-full"><RepeatPicker bind:rule={() => rule, (r) => (own.rule = r)} note={false} today={date || today} /></div>
        {#if !routine}
          <label class="flex-[1_1_9rem] text-xs text-zinc-400 sm:max-w-44">{tr('Date')}
            <input class="input mt-1 w-full" type="date" value={date} oninput={(e) => (own.date = e.currentTarget.value)} />
          </label>
          <label class="flex-[1_1_7rem] text-xs text-zinc-400 sm:max-w-32">{tr('Time')}
            <input class="input mt-1 w-full" type="time" value={time} oninput={(e) => (own.time = e.currentTarget.value)} />
          </label>
        {/if}
        {#if hasQuests}
          <label class="flex-[1_1_9rem] text-xs text-zinc-400 sm:max-w-56">{tr('Quest')}
            <QuestSelect bind:value={newQuest} cls="mt-1 w-full" />
          </label>
        {/if}
      </div>
    {/if}
  </form>
  {#if error}<p class="mt-2 text-sm text-rose-400" role="alert">{error}</p>{/if}

  {#if loading}
    <p class="py-8 text-center text-sm text-zinc-600">{tr('Loading…')}</p>
  {:else if !groups.length && !byQuest.length}
    <EmptyState icon="tasks" title={tr('No tasks yet')} text={tr('Add one above. With a date it also shows on Today and in the calendar, and Daydeck reminds you when it’s due.')} />
  {:else}
    <div class="mt-6 grid items-start gap-4 {byQuest.length ? 'lg:grid-cols-2' : ''}">
      <section class="card p-2.5 pt-3.5" aria-label={tr('To-dos')}>
        {#if byQuest.length}<h2 class="px-2 text-[16px] font-semibold text-zinc-100">{tr('To-dos')}</h2>{/if}
        {#each groups as g, i (g.key)}
          {@const folds = FOLDS.includes(g.key)}
          {@const open = !folds || unfolded.includes(g.key)}
          <div class={i || byQuest.length ? 'mt-3' : ''}>
            {#if folds}
              <h3>
                <button type="button" class="tap flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-zinc-400 hover:text-zinc-100" aria-expanded={open} onclick={() => fold(g.key, !open)}>
                  <Icon name="chevronRight" cls="w-3.5 h-3.5 text-zinc-500 transition-transform {open ? 'rotate-90' : ''}" />{g.label} <span class="font-normal text-zinc-500">{g.items.length}</span>
                </button>
              </h3>
            {:else}
              <h3 class="px-2 py-1 text-[13px] font-medium text-zinc-400">{g.label}</h3>
            {/if}
            {#if open}
              <ul>{#each g.key === 'done' && !allDone ? g.items.slice(0, SHOWN) : g.items as t (t.id)}{@render row(t, g.key)}{/each}</ul>
              {#if g.key === 'done' && !allDone && g.items.length > SHOWN}
                <button type="button" class="btn btn-ghost ml-1 !px-2 text-[13px] text-zinc-400" onclick={() => (allDone = true)}>{tr('Show all {n}', { n: g.items.length })}</button>
              {/if}
            {/if}
          </div>
        {:else}
          <p class="px-2 py-3 text-sm text-zinc-400">{tr('No to-dos.')}</p>
        {/each}
      </section>
      {#if byQuest.length}
        <section class="card p-2.5 pt-3.5" aria-label={tr('Quests')}>
          <h2 class="px-2 text-[16px] font-semibold text-zinc-100">{tr('Quests')}</h2>
          {#each byQuest as { quest, items } (quest.id)}
            {@const all = wide.includes(quest.id)}
            <div class="mt-3">
              <div class="flex items-center gap-2 pl-2">
                <span class="h-[9px] w-[9px] shrink-0 rounded-full" style="background: {quest.color}"></span>
                <h3 class="min-w-0 flex-1"><a href="#/quests/quests?id={quest.id}" class="block truncate text-sm font-semibold text-zinc-200 hover:text-white">{quest.icon ? `${quest.icon} ` : ''}{quest.title}</a></h3>
                <FocusButton {quest} />
              </div>
              <ul>{#each all ? items : items.slice(0, FIRST) as t (t.id)}{@render row(t, 'quest')}{/each}</ul>
              {#if items.length > FIRST}
                <button type="button" class="btn btn-ghost ml-8 !px-2 !py-1.5 text-[13px] text-zinc-400" aria-expanded={all} onclick={() => (wide = all ? wide.filter((x) => x !== quest.id) : [...wide, quest.id])}>{all ? tr('Show fewer') : tr('{n} more', { n: items.length - FIRST })}</button>
              {/if}
            </div>
          {/each}
        </section>
      {/if}
    </div>
  {/if}
</div>

{#snippet row(t, group)}
  {@const kind = t.done ? null : KIND[t.kind]}
  {@const date = t.due ? when(t, group) : ''}
  <li id="task-{t.id}" class="flex min-h-11 items-center gap-0.5 rounded-lg pr-2 transition-colors duration-700 {marked === t.id ? 'bg-indigo-500/20' : 'hover:bg-zinc-800/50'}">
    <button type="button" class="tap grid h-9 w-9 shrink-0 place-items-center rounded-full" aria-label={t.done ? tr('Mark “{title}” not done', { title: taskTitle(t) }) : tr('Mark “{title}” done', { title: taskTitle(t) })} onclick={() => toggle(t)}>
      <span class="grid h-5 w-5 place-items-center rounded-full ring-[1.5px] transition-colors {t.done ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/70' : 'text-transparent ring-zinc-600 hover:ring-indigo-400'}"><Icon name="check" cls="w-3 h-3" /></span>
    </button>
    <button type="button" class="flex min-w-0 flex-1 items-center gap-3 self-stretch py-1.5 text-left" onclick={() => show(t)}>
      <span class="min-w-0 flex-1">
        <span class="block text-[15px] leading-snug [overflow-wrap:anywhere] {t.done ? 'text-zinc-500 line-through' : 'text-zinc-100'}">{t.title}{#if t.source === 'reminder'}<span title={tr('From a calendar reminder. Ticking it off ticks the reminder off too.')}><Icon name="bell" cls="ml-1.5 inline w-3 h-3 -translate-y-px text-zinc-500" /></span>{/if}</span>
        {#if group !== 'quest' && t.course_name}<span class="block truncate text-[12.5px] text-zinc-500">{t.course_name}</span>{/if}
      </span>
      {#if t.repeat && !t.done}<span title={repeatLabel(t.repeat)} class="shrink-0 text-zinc-500"><Icon name="routines" cls="w-3.5 h-3.5" /><span class="sr-only">{repeatLabel(t.repeat)}</span></span>{/if}
      {#if kind || date}<span class="shrink-0 text-right text-[13px] tabular-nums {late(t) ? 'text-rose-300' : kind ? kind.cls : 'text-zinc-400'}">{[kind?.label, date].filter(Boolean).join(' · ')}</span>{/if}
    </button>
  </li>
{/snippet}

<TaskDialog bind:open={dialogOpen} task={opened} onchange={load} />
