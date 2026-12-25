<script>
  import { tr } from '../i18n/index.js';
  import { onRefresh } from '../lib/refresh.js';
  import { tick } from 'svelte';
  import { registerShortcut } from '../lib/shortcuts.js';
  import EmptyState from '../components/EmptyState.svelte';
  import { confirmDialog } from '../lib/dialog.svelte.js';
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { todayIso, isoDate, addDays, WEEKDAYS_FULL } from '../lib/util.js';
  import { isEnabled } from '../modules/state.svelte.js';
  import { quests, loadQuests, questById } from '../lib/quests.svelte.js';
  import QuestChip from '../components/quests/QuestChip.svelte';
  import QuestSelect from '../components/quests/QuestSelect.svelte';

  // With the Quests section on, a routine can count toward a quest (its weekly
  // review). Off: nothing quest-related is shown or sent.
  const questsOn = isEnabled('quests');
  if (questsOn) loadQuests();
  const withQuest = (body) => {
    if (questsOn) return body;
    const { quest_id, ...rest } = body;
    return rest;
  };

  const today = todayIso();
  const yesterday = isoDate(addDays(new Date(), -1));
  let due = $state([]);
  // Yesterday's open check-ins, for ticking off what was done but forgotten.
  // One ticked here stays in the list until the page is left.
  let missed = $state([]);
  const ticked = new Set();
  let all = $state([]);
  let loading = $state(true); // only the first time: later the list stays while it reloads

  let form = $state({ name: '', description: '', frequency: 'daily', time_of_day: 'morning', weekday: 1, repeat_count: 1, repeat_period: 'week', quest_id: null });
  let editing = $state(null); // routine id being edited, or null
  let draft = $state({ name: '', description: '', frequency: 'daily', time_of_day: 'morning', weekday: 1, repeat_count: 1, repeat_period: 'week', quest_id: null });
  // "Manage" shows the list of all routines and the create form. Without any
  // routines there is nothing to hide, so it's always open then.
  let manage = $state(/[?&]manage=1/.test(window.location.hash));
  const showManage = $derived(manage || all.length === 0);

  const SECTIONS = [
    { id: 'morning', label: tr('Morning') },
    { id: 'afternoon', label: tr('Afternoon') },
    { id: 'evening', label: tr('Evening') },
  ];

  async function load() {
    try {
      let before;
      [due, all, before] = await Promise.all([
        api.get(`/api/routines/due?date=${today}`),
        api.get('/api/routines'),
        api.get(`/api/routines/due?date=${yesterday}`).catch(() => []),
      ]);
      missed = before.filter(
        (r) => ticked.has(r.id) || (!r.done && !r.period_satisfied && (!r.created_at || isoDate(new Date(r.created_at)) <= yesterday))
      );
    } finally {
      loading = false;
    }
  }
  load();
  $effect(() => onRefresh(load));

  // A routine for one weekday is done once a week: its streak counts weeks.
  const streakLabel = (r) => {
    if (r.frequency === 'weekly') return r.streak === 1 ? tr('1 week') : tr('{streak} weeks', { streak: r.streak });
    return r.streak === 1 ? tr('1 day') : tr('{streak} days', { streak: r.streak });
  };

  async function toggleMissed(r) {
    const done = !r.done;
    ticked.add(r.id);
    await api.post(`/api/routines/${r.id}/log`, { date: yesterday, done });
    r.done = done;
    load().catch(() => {}); // the streak follows
  }

  async function toggle(r) {
    const done = !r.done;
    r.done = done;
    try {
      await api.post(`/api/routines/${r.id}/log`, { date: today, done });
    } catch {
      r.done = !done;
    }
  }

  async function saveNew(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    await api.post('/api/routines', withQuest(form));
    form = { ...form, name: '', description: '' };
    load();
  }

  // A weekly routine without a stored weekday is due on Sundays (older versions lost the 0 when editing).
  const weekdayOf = (r) => r.weekday ?? (r.frequency === 'weekly' ? 0 : null);

  function startEdit(r) {
    draft = {
      name: r.name,
      description: r.description,
      frequency: r.frequency,
      time_of_day: r.time_of_day,
      weekday: weekdayOf(r) ?? 1,
      repeat_count: r.repeat_count ?? 1,
      repeat_period: r.repeat_period ?? 'week',
      quest_id: r.quest_id ?? null,
    };
    editing = r.id;
  }

  function freqLabel(r) {
    if (r.frequency === 'weekly') return tr('every {WEEKDAYS_FULL}', { WEEKDAYS_FULL: WEEKDAYS_FULL[weekdayOf(r)] });
    if (r.frequency === 'custom') return r.repeat_period === 'month' ? tr('{repeat_count}× per month', { repeat_count: r.repeat_count }) : tr('{repeat_count}× per week', { repeat_count: r.repeat_count });
    return { daily: tr('daily##freq'), weekdays: tr('weekdays##freq'), weekends: tr('weekends##freq') }[r.frequency] || r.frequency;
  }

  async function saveEdit() {
    await api.patch(`/api/routines/${editing}`, withQuest(draft));
    editing = null;
    load();
  }

  // Deleting a routine also deletes its check-in history (streaks), so ask
  // first and point to Disable, which keeps it.
  async function remove(r) {
    const ok = await confirmDialog({
      title: tr('Delete “{name}”?', { name: r.name }),
      message: tr('Its check-ins and streak are deleted too. To pause it and keep its history, use Disable instead.'),
      confirmLabel: tr('Delete'),
      danger: true,
    });
    if (!ok) return;
    await api.del(`/api/routines/${r.id}`);
    if (editing === r.id) editing = null;
    load();
  }

  async function flipActive(r) {
    await api.patch(`/api/routines/${r.id}`, { active: !r.active });
    load();
  }

  async function focusNewRoutine() {
    manage = true;
    await tick();
    const el = document.getElementById('new-routine');
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  }

  // N: add a routine (the create form lives under "All routines")
  $effect(() =>
    registerShortcut('new', () => focusNewRoutine())
  );
</script>

<div>
  <header class="flex items-center justify-between mb-6">
    <div>
      <h1 class="text-xl font-semibold text-zinc-100">{tr('Routines')}</h1>
      <p class="mt-1 text-sm text-zinc-500">{tr('Habit check-ins for today — streaks keep counting if you finish before day end.')}</p>
    </div>
    {#if all.length > 0}
      <button class="btn btn-ghost" onclick={() => (manage = !manage)} aria-expanded={manage}>
        {manage ? tr('Done') : tr('Manage')}
      </button>
    {/if}
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">{tr('Loading…')}</p>
  {:else}
    <div class="space-y-5">
      {#each SECTIONS as sec}
        {#if due.filter((r) => r.time_of_day === sec.id).length}
          <section class="card p-4">
            <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">{sec.label}</h2>
            <div class="space-y-1">
              {#each due.filter((r) => r.time_of_day === sec.id) as r (r.id)}
                <button
                  type="button"
                  class="w-full flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-zinc-800/40 -mx-2 cursor-pointer text-left"
                  onclick={() => toggle(r)}
                >
                  <span
                    class="w-5 h-5 shrink-0 rounded-full grid place-items-center ring-1 transition-colors {r.done
                      ? 'bg-emerald-500/20 ring-emerald-500/60 text-emerald-400'
                      : 'ring-zinc-700 text-transparent'}"
                  >
                    <Icon name="check" cls="w-3 h-3" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="text-sm block truncate {r.done ? 'text-zinc-500 line-through' : 'text-zinc-200'}">{r.name}</span>
                    {#if r.description}
                      <span class="text-xs text-zinc-600 block truncate">{r.description}</span>
                    {/if}
                  </span>
                  {#if r.frequency === 'custom'}
                    <span
                      class="chip {r.period_satisfied
                        ? 'ring-emerald-500/30 text-emerald-300 bg-emerald-500/10'
                        : 'ring-sky-500/30 text-sky-300 bg-sky-500/10'}"
                      title={r.repeat_period === 'month' ? tr('Completed this month') : tr('Completed this week')}
                    >
                      {r.period_count}/{r.period_target} {r.repeat_period === 'month' ? tr('this month') : tr('this week')}
                    </span>
                  {:else if r.streak > 0}
                    <span class="chip ring-orange-500/30 text-orange-300 bg-orange-500/10" title={tr('Current streak')}>{streakLabel(r)}</span>
                  {/if}
                </button>
              {/each}
            </div>
          </section>
        {/if}
      {/each}
      {#if all.length === 0}
        <EmptyState
          icon="routines"
          title={tr('No routines yet')}
          text={tr('Habits you tick off — every day, on certain weekdays, or a few times a week. Today\'s show up on the Today page, with a streak.')}
          action={{
            label: tr('Add a routine'),
            onclick: focusNewRoutine,
          }}
        />
      {:else if due.length === 0}
        <p class="text-zinc-600 text-sm py-8 text-center">
          {tr('Nothing due today.')}
          {#if !manage}<button type="button" class="text-indigo-300 hover:text-indigo-200" onclick={() => (manage = true)}>{tr('Manage routines')}</button>{/if}
        </p>
      {/if}
      {#if missed.length}
        <section class="card p-4">
          <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{tr('Yesterday')}</h2>
          <p class="mb-2 mt-0.5 text-xs text-zinc-500">{tr('Done but not ticked off? Add it here, the streak continues.')}</p>
          <div class="flex flex-wrap gap-2">
            {#each missed as r (r.id)}
              <button
                type="button"
                class="tap flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm ring-1 {r.done ? 'text-zinc-400 ring-emerald-500/40' : 'text-zinc-300 ring-zinc-700 hover:ring-zinc-500'}"
                aria-pressed={r.done}
                onclick={() => toggleMissed(r)}
              >
                <span class="grid h-4 w-4 shrink-0 place-items-center rounded-full ring-1 {r.done ? 'bg-emerald-500/20 text-emerald-400 ring-emerald-500/60' : 'text-transparent ring-zinc-600'}">
                  <Icon name="check" cls="w-2.5 h-2.5" />
                </span>
                <span class="truncate">{r.name}</span>
              </button>
            {/each}
          </div>
        </section>
      {/if}
    </div>

    <!-- Management (behind "Manage" once there are routines) -->
    {#if showManage}
    <div class="mt-8 pt-6 border-t border-zinc-800/60">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-semibold text-zinc-200">{tr('All routines')}</h2>
      </div>

      <!-- Create -->
      <form class="card mt-3 p-4 flex flex-col gap-2" onsubmit={saveNew}>
        <div class="flex flex-col sm:flex-row gap-2">
          <input id="new-routine" class="input flex-1" placeholder={tr('New routine (e.g. Stretch 10 min)')} bind:value={form.name} />
          <button class="btn btn-primary" type="submit">{tr('Add')}</button>
        </div>
        <div class="flex flex-wrap gap-2">
          <input class="input flex-1 min-w-40" placeholder={tr('Description (optional)')} bind:value={form.description} />
          <select class="input" bind:value={form.frequency} aria-label={tr('Frequency')}>
            <option value="daily">{tr('Every day')}</option>
            <option value="weekdays">{tr('Weekdays')}</option>
            <option value="weekend">{tr('Weekends')}</option>
            <option value="weekly">{tr('Weekly')}</option>
            <option value="custom">{tr('Custom…')}</option>
          </select>
          {#if form.frequency === 'weekly'}
            <select class="input" bind:value={form.weekday} aria-label={tr('Weekday')}>
              {#each WEEKDAYS_FULL as wd, i}
                <option value={i}>{wd}s</option>
              {/each}
            </select>
          {:else if form.frequency === 'custom'}
            <div class="flex items-center gap-2">
              <input
                class="input w-20"
                type="number"
                min="1"
                max={form.repeat_period === 'month' ? 28 : 7}
                bind:value={form.repeat_count}
                aria-label={tr('Times')}
              />
              <select class="input" bind:value={form.repeat_period} aria-label={tr('Period')}>
                <option value="week">{tr('times / week')}</option>
                <option value="month">{tr('times / month')}</option>
              </select>
            </div>
          {/if}
          <select class="input" bind:value={form.time_of_day} aria-label={tr('Time of day')}>
            <option value="morning">{tr('Morning')}</option>
            <option value="afternoon">{tr('Afternoon')}</option>
            <option value="evening">{tr('Evening')}</option>
          </select>
          {#if questsOn && quests.list.some((q) => q.status === 'active')}
            <QuestSelect bind:value={form.quest_id} />
          {/if}
        </div>
      </form>

      <!-- List / edit -->
      <div class="mt-3 space-y-1">
        {#each all as r (r.id)}
          <div class="card px-3 py-2.5">
            <div class="flex items-center gap-3">
              <span class="w-2 h-2 rounded-full shrink-0 {r.active ? 'bg-emerald-400' : 'bg-zinc-700'}"></span>
              <button type="button" class="flex-1 min-w-0 text-left cursor-pointer" onclick={() => startEdit(r)}>
                <span class="text-sm {r.active ? 'text-zinc-200' : 'text-zinc-500 line-through'}">{r.name}</span>
                  <span class="text-xs text-zinc-500 ml-2 capitalize">
                    {freqLabel(r)} · {{ morning: tr('morning##day'), afternoon: tr('afternoon##day'), evening: tr('evening##day') }[r.time_of_day] || r.time_of_day}
                  </span>
              </button>
              {#if questsOn && r.quest_id}
                <QuestChip quest={questById(r.quest_id)} cls="hidden sm:inline-flex" />
              {/if}
              <button class="btn btn-ghost text-xs" onclick={() => flipActive(r)}>{r.active ? tr('Disable') : tr('Enable')}</button>
              <button class="btn btn-ghost px-1.5" aria-label={tr('Edit')} onclick={() => startEdit(r)}>
                <Icon name="chevronRight" cls="w-3.5 h-3.5" />
              </button>
              <button class="btn btn-danger px-1.5" aria-label={tr('Delete')} onclick={() => remove(r)}>
                <Icon name="trash" cls="w-3.5 h-3.5" />
              </button>
            </div>
            {#if editing === r.id}
              <div class="mt-3 pl-5 flex flex-col gap-2">
                <input class="input" bind:value={draft.name} aria-label={tr('Name')} />
                <input class="input" bind:value={draft.description} placeholder={tr('Description (optional)')} aria-label={tr('Description')} />
                <div class="flex flex-wrap gap-2">
                  <select class="input" bind:value={draft.frequency} aria-label={tr('Frequency')}>
                    <option value="daily">{tr('Every day')}</option>
                    <option value="weekdays">{tr('Weekdays')}</option>
                    <option value="weekend">{tr('Weekends')}</option>
                    <option value="weekly">{tr('Weekly')}</option>
                    <option value="custom">{tr('Custom…')}</option>
                  </select>
                  {#if draft.frequency === 'weekly'}
                    <select class="input" bind:value={draft.weekday} aria-label={tr('Weekday')}>
                      {#each WEEKDAYS_FULL as wd, i}
                        <option value={i}>{wd}s</option>
                      {/each}
                    </select>
                  {:else if draft.frequency === 'custom'}
                    <div class="flex items-center gap-2">
                      <input
                        class="input w-20"
                        type="number"
                        min="1"
                        max={draft.repeat_period === 'month' ? 28 : 7}
                        bind:value={draft.repeat_count}
                        aria-label={tr('Times')}
                      />
                      <select class="input" bind:value={draft.repeat_period} aria-label={tr('Period')}>
                        <option value="week">{tr('times / week')}</option>
                        <option value="month">{tr('times / month')}</option>
                      </select>
                    </div>
                  {/if}
                  <select class="input" bind:value={draft.time_of_day} aria-label={tr('Time of day')}>
                    <option value="morning">{tr('Morning')}</option>
                    <option value="afternoon">{tr('Afternoon')}</option>
                    <option value="evening">{tr('Evening')}</option>
                  </select>
                  {#if questsOn}
                    <QuestSelect bind:value={draft.quest_id} />
                  {/if}
                  <button class="btn btn-primary" onclick={saveEdit}>{tr('Save')}</button>
                  <button class="btn btn-ghost" onclick={() => (editing = null)}>{tr('Cancel')}</button>
                </div>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
    {/if}
  {/if}
</div>
