<script>
  // Quests tab: the active quests with their progress (tasks done, hours this
  // week against the target), their open tasks, and the ended ones.
  import Icon from '../Icon.svelte';
  import EmptyState from '../EmptyState.svelte';
  import QuestDialog from './QuestDialog.svelte';
  import EndQuestDialog from './EndQuestDialog.svelte';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { registerShortcut } from '../../lib/shortcuts.js';
  import { quests, loadQuests, fmtHours, daysUntil } from '../../lib/quests.svelte.js';
  import { relDay, todayIso, fmtDate, taskTitle } from '../../lib/util.js';

  let tasks = $state([]);
  let expanded = $state(new Set());
  let showEnded = $state(false);
  let dialogOpen = $state(false);
  let editing = $state(null);
  let endOpen = $state(false);
  let ending = $state(null);
  let newTask = $state({});
  const today = todayIso();

  async function load() {
    await loadQuests();
    try {
      tasks = await api.get('/api/tasks?all=1');
    } catch {
      /* keep what we have */
    }
  }
  load();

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
</script>

<div class="flex items-center justify-between gap-3">
  <p class="text-sm text-zinc-500">{active.length} active quest{active.length === 1 ? '' : 's'}</p>
  <button type="button" class="btn btn-primary text-sm" onclick={openNew}><Icon name="plus" cls="w-4 h-4" /> New quest</button>
</div>

{#if quests.loaded && !quests.list.length}
  <div class="card mt-4">
    <EmptyState
      icon="quests"
      title="No quests yet"
      text="A quest is a goal you work towards over weeks — a thesis, a trip, getting fit. Give tasks a quest and track the time you put in."
      action={{ label: 'Create your first quest', onclick: openNew }}
    />
  </div>
{/if}

<div class="mt-4 flex flex-col gap-3">
  {#each active as q, i (q.id)}
    {@const total = q.open_tasks + q.done_tasks}
    {@const week = q.range_seconds || 0}
    {@const target = q.weekly_hours ? q.weekly_hours * 3600 : 0}
    {@const open = expanded.has(q.id)}
    <section class="card group relative overflow-hidden">
      <div class="absolute inset-y-0 left-0 w-1" style="background: {q.color}"></div>
      <div class="flex items-start gap-3 p-4 pl-5">
        <div class="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-lg" style="background: {q.color}22; color: {q.color}">
          {#if q.icon}{q.icon}{:else}<Icon name="quests" cls="w-5 h-5" />{/if}
        </div>
        <div class="min-w-0 flex-1">
          <button type="button" class="block w-full text-left" onclick={() => toggleExpanded(q.id)} aria-expanded={open}>
            <h2 class="truncate text-[15px] font-semibold text-zinc-100">{q.title}</h2>
            {#if q.description}<p class="mt-0.5 line-clamp-2 text-xs text-zinc-500">{q.description}</p>{/if}
          </button>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <div class="flex justify-between text-[11px] text-zinc-500"><span>Tasks</span><span class="tabular-nums">{q.done_tasks} / {total} done</span></div>
              <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div class="h-full rounded-full" style="width: {total ? (q.done_tasks / total) * 100 : 0}%; background: {q.color}"></div>
              </div>
            </div>
            <div>
              <div class="flex justify-between text-[11px] text-zinc-500">
                <span>This week</span>
                <span class="tabular-nums">{fmtHours(week)}{target ? ` / ${fmtHours(target)}` : ''}</span>
              </div>
              {#if target}
                <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                  <div class="h-full rounded-full" style="width: {Math.min(100, (week / target) * 100)}%; background: {q.color}"></div>
                </div>
              {:else}
                <p class="mt-0.5 text-[11px] text-zinc-600">No weekly target · {fmtHours(q.total_seconds)} in total</p>
              {/if}
            </div>
          </div>
          {#if dateLine(q)}<p class="mt-2 text-[11px] text-zinc-500">{dateLine(q)}</p>{/if}
        </div>
        <div class="flex shrink-0 items-center gap-0.5">
          <button type="button" class="btn btn-ghost !p-1.5 opacity-60 group-hover:opacity-100 disabled:!opacity-20" aria-label="Move up" disabled={i === 0} onclick={() => move(q, -1)}><Icon name="chevronUp" cls="w-4 h-4" /></button>
          <button type="button" class="btn btn-ghost !p-1.5 opacity-60 group-hover:opacity-100 disabled:!opacity-20" aria-label="Move down" disabled={i === active.length - 1} onclick={() => move(q, 1)}><Icon name="chevronDown" cls="w-4 h-4" /></button>
          <button type="button" class="btn btn-ghost !p-1.5" aria-label="Edit {q.title}" title="Edit" onclick={() => openEdit(q)}><Icon name="edit" cls="w-4 h-4" /></button>
          <button type="button" class="btn btn-ghost !p-1.5" aria-label="End {q.title}" title="End quest" onclick={() => openEnd(q)}><Icon name="check" cls="w-4 h-4" /></button>
        </div>
      </div>

      <button
        type="button"
        class="flex w-full items-center gap-1.5 border-t border-zinc-800/70 px-5 py-2 text-left text-xs text-zinc-400 hover:bg-zinc-800/30"
        onclick={() => toggleExpanded(q.id)}
        aria-expanded={open}
      >
        <Icon name="chevronRight" cls="w-3.5 h-3.5 transition-transform {open ? 'rotate-90' : ''}" />
        {q.open_tasks} open task{q.open_tasks === 1 ? '' : 's'}
      </button>
      {#if open}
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
          <form class="mt-2 flex gap-2" onsubmit={(e) => addTask(e, q)}>
            <input class="input flex-1 !py-1.5" placeholder="Add a task to this quest…" bind:value={newTask[q.id]} />
            <button type="submit" class="btn btn-ghost ring-1 ring-zinc-700 text-xs">Add</button>
          </form>
        </div>
      {/if}
    </section>
  {/each}
</div>

{#if ended.length}
  <button type="button" class="mt-6 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300" onclick={() => (showEnded = !showEnded)} aria-expanded={showEnded}>
    <Icon name="chevronRight" cls="w-3.5 h-3.5 transition-transform {showEnded ? 'rotate-90' : ''}" />
    Ended · {ended.length}
  </button>
  {#if showEnded}
    <ul class="card mt-2 divide-y divide-zinc-800/70">
      {#each ended as q (q.id)}
        <li class="flex items-center gap-3 px-4 py-2.5">
          <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {q.color}"></span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm text-zinc-300">{q.icon ? `${q.icon} ` : ''}{q.title}</span>
            <span class="block text-[11px] text-zinc-500">
              {q.status === 'completed' ? 'Completed' : 'Archived'}{q.completed_at ? ` ${fmtDate(q.completed_at)}` : ''} · {q.done_tasks} tasks done · {fmtHours(q.total_seconds)}
            </span>
          </span>
          <button type="button" class="btn btn-ghost text-xs" onclick={() => reopen(q)}>Reopen</button>
          <button type="button" class="btn btn-danger !p-1.5" aria-label="Delete {q.title}" onclick={() => remove(q)}><Icon name="trash" cls="w-3.5 h-3.5" /></button>
        </li>
      {/each}
    </ul>
  {/if}
{/if}

<QuestDialog bind:open={dialogOpen} quest={editing} onsaved={load} />
<EndQuestDialog bind:open={endOpen} quest={ending} onsaved={load} />
