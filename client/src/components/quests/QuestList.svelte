<script>
  // What there is to tick off in one quest: today's routines, then its open
  // tasks by date, then a field to add one. Used while focusing (FocusView) and
  // in the menu-bar panel. What was ticked off since `since` stays, struck
  // through, so a wrong click can be undone right there.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';
  import { onRefresh } from '../../lib/refresh.js';
  import { toast } from '../../lib/toast.svelte.js';
  import { parseQuickTask } from '../../lib/quickDate.js';
  import { removedTasks } from '../../lib/taskActions.svelte.js';
  import { dueLabel, taskTitle, todayIso } from '../../lib/util.js';
  import WhenLabel from '../WhenLabel.svelte';

  let { questId, since = null, onopen = () => {}, onopenroutine = () => {} } = $props();

  let tasks = $state([]);
  let routines = $state([]);
  let loaded = $state(false);
  let loads = 0;
  async function load() {
    const mine = ++loads;
    const [t, r] = await Promise.all([
      api.get('/api/tasks?all=1').catch(() => null), // offline without a copy: keep what we have
      api.get(`/api/routines/due?date=${todayIso()}`).catch(() => null),
    ]);
    if (mine !== loads) return;
    if (t) tasks = t;
    if (r) routines = r;
    loaded = true;
  }
  load();
  $effect(() => onRefresh(load));

  const today = todayIso();
  const recent = (t) => since && t.completed_at && Date.parse(t.completed_at) >= Date.parse(since) - 1000;
  const list = $derived(
    tasks
      .filter((t) => t.quest_id === questId && t.kind !== 'exam' && (!t.done || recent(t)) && !removedTasks.has(t.id))
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.id - b.id)
  );
  const mine = $derived(routines.filter((r) => r.quest_id === questId && (r.done || !r.period_satisfied)));

  const failed = (name, e) => toast({ text: tr('Couldn’t update “{title}”: {message}', { title: name, message: e.message }), error: true });
  async function toggleTask(t) {
    const done = !t.done;
    t.done = done ? 1 : 0;
    t.completed_at = done ? new Date().toISOString() : null;
    try {
      const r = await api.patch(`/api/tasks/${t.id}`, { done });
      if (done && r && !r.done && r.due) toast({ text: tr('“{title}” done — next one {date}', { title: taskTitle(t), date: dueLabel(r.due) }) }); // a repeating reminder
    } catch (e) {
      t.done = done ? 0 : 1;
      failed(taskTitle(t), e);
    }
    load();
  }
  async function toggleRoutine(r) {
    const done = !r.done;
    r.done = done;
    try {
      await api.post(`/api/routines/${r.id}/log`, { date: today, done });
    } catch (e) {
      r.done = !done;
      failed(r.name, e);
    }
    load();
  }

  let text = $state('');
  let ignoreDate = $state(false);
  const parsed = $derived(ignoreDate ? { title: text.trim(), due: null, repeat: null } : parseQuickTask(text));
  async function add(e) {
    e.preventDefault();
    if (!parsed.title) return;
    const typed = text;
    const task = { title: parsed.title, due: parsed.due, repeat: parsed.repeat, quest_id: questId };
    text = '';
    try {
      await api.post('/api/tasks', task);
      ignoreDate = false;
      load();
    } catch (err) {
      if (!text) text = typed;
      toast({ text: tr('Couldn’t add it: {message}', { message: err.message }), error: true });
    }
  }
</script>

{#snippet row(key, title, done, toggle, open, label)}
  <li class="flex min-h-12 items-center gap-1 rounded-lg pr-2 hover:bg-zinc-900">
    <button type="button" class="tap grid h-10 w-10 shrink-0 place-items-center rounded-full" aria-label={done ? tr('Mark “{title}” not done', { title }) : tr('Mark “{title}” done', { title })} onclick={toggle}>
      <span class="grid h-[22px] w-[22px] place-items-center rounded-full ring-[1.5px] transition-colors {done ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/70' : 'text-transparent ring-zinc-600 hover:ring-indigo-400'}"><Icon name="check" cls="w-3 h-3" /></span>
    </button>
    <button type="button" class="min-w-0 flex-1 self-stretch py-2 text-left text-[15px] leading-snug [overflow-wrap:anywhere] {done ? 'text-zinc-500 line-through' : 'text-zinc-100 hover:text-white'}" onclick={open}>{title}</button>
    {@render label()}
  </li>
{/snippet}

{#if list.length || mine.length}
  <ul>
    {#each mine as r (r.id)}
      {#snippet pill()}<span class="chip shrink-0 bg-indigo-500/10 text-indigo-200 ring-indigo-500/30">{tr('Routine')}</span>{/snippet}
      {@render row(`r${r.id}`, r.name, r.done, () => toggleRoutine(r), () => onopenroutine(r), pill)}
    {/each}
    {#each list as t (t.id)}
      {#snippet date()}{#if t.due && !t.done}<span class="shrink-0 pl-2 text-[13px] tabular-nums {t.due.slice(0, 10) < today ? 'text-rose-300' : 'text-zinc-400'}">{dueLabel(t.due)}</span>{/if}{/snippet}
      {@render row(`t${t.id}`, taskTitle(t), !!t.done, () => toggleTask(t), () => onopen(t), date)}
    {/each}
  </ul>
{:else if loaded}
  <p class="px-3 py-2 text-sm text-zinc-400">{tr('Nothing open in this quest.')}</p>
{/if}
<form class="mt-0.5 flex items-center gap-1" onsubmit={add}>
  <span class="grid h-10 w-10 shrink-0 place-items-center text-zinc-500"><Icon name="plus" cls="w-4 h-4" /></span>
  <input class="min-h-11 min-w-0 flex-1 rounded-md bg-transparent text-[15px] text-zinc-100 placeholder-zinc-500 outline-none" placeholder={tr('Add a task')} aria-label={tr('Add a task to this quest')} bind:value={text} oninput={() => (ignoreDate = false)} autocomplete="off" />
  {#if parsed.title}<button type="submit" class="btn btn-line !py-1.5 text-[13px]">{tr('Add')}</button>{/if}
</form>
{#if parsed.due}<div class="ml-11"><WhenLabel due={parsed.due} repeat={parsed.repeat} onclear={() => (ignoreDate = true)} /></div>{/if}
