<script>
  // How often something repeats: Once, Every day, Weekdays, Weekly, Monthly or
  // Custom — a fixed rhythm (every n days, weeks, months) or a number of times
  // per week or month. `rule`: see lib/routines.js; frequency '' = once.
  import { tr } from '../i18n/index.js';
  import { repeatText } from '../lib/routines.js';
  import { WEEKDAYS, todayIso } from '../lib/util.js';

  // once: offer "Once" (a task); note: say that it becomes a routine.
  let { rule = $bindable({ frequency: '' }), once = true, note = true, today = todayIso() } = $props();

  const weekdayNow = new Date(`${today}T12:00`).getDay();
  const kind = $derived(['every', 'custom'].includes(rule.frequency) ? 'own' : rule.frequency || '');
  const KINDS = $derived([
    ...(once ? [['', tr('Once')]] : []),
    ['daily', tr('Every day')],
    ['weekdays', tr('Weekdays')],
    ...(rule.frequency === 'weekend' ? [['weekend', tr('Weekends')]] : []),
    ['weekly', tr('Weekly')],
    ['monthly', tr('Monthly')],
    ['own', tr('Custom')],
  ]);
  const withDays = $derived(rule.frequency === 'weekly' || (rule.frequency === 'every' && rule.every_unit === 'week'));
  const withDay = $derived(rule.frequency === 'monthly' || (rule.frequency === 'every' && rule.every_unit === 'month'));
  const days = $derived(rule.days?.length ? rule.days : [weekdayNow]);

  // Everything a rule can have, so switching back and forth keeps it; the server drops what doesn't belong.
  const set = (more) => (rule = { days: [weekdayNow], month_day: Number(today.slice(8, 10)), every_n: 2, every_unit: 'week', start_on: today, repeat_count: 3, repeat_period: 'week', ...rule, ...more });
  const pick = (k) => set({ frequency: k === 'own' ? 'every' : k });
  function flip(d) {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d];
    if (next.length) set({ days: next });
  }
  const int = (e, min, max) => Math.min(max, Math.max(min, Math.round(Number(e.currentTarget.value)) || min));
  const pill = (on) => `tap rounded-lg px-3 py-1.5 text-[13px] ring-1 transition-colors ${on ? 'bg-indigo-500/20 text-indigo-100 ring-indigo-500/50' : 'text-zinc-300 ring-zinc-700 hover:bg-zinc-800'}`;
</script>

{#snippet choice(on, label, onclick)}<button type="button" class={pill(on)} aria-pressed={on} {onclick}>{label}</button>{/snippet}

<div role="group" aria-label={tr('Repeat')} class="flex flex-col gap-2.5">
  <div>
    <p class="text-xs text-zinc-400">{tr('Repeat')}</p>
    <div class="mt-1.5 flex flex-wrap gap-1.5">{#each KINDS as [k, label] (k)}{@render choice(kind === k, label, () => pick(k))}{/each}</div>
  </div>
  {#if kind === 'own'}
    <div class="flex flex-col gap-2.5 rounded-xl bg-zinc-800/40 p-3 ring-1 ring-zinc-800">
      <div class="flex flex-wrap gap-1.5">
        {@render choice(rule.frequency === 'every', tr('In a fixed rhythm'), () => set({ frequency: 'every' }))}
        {@render choice(rule.frequency === 'custom', tr('A number of times'), () => set({ frequency: 'custom' }))}
      </div>
      {#if rule.frequency === 'every'}
        <div class="flex flex-wrap items-center gap-1.5 text-sm text-zinc-300">
          <span class="mr-1">{tr('Every##n')}</span>
          <input class="input w-16" type="number" min="1" max="99" value={rule.every_n} aria-label={tr('How many')} onchange={(e) => (set({ every_n: int(e, 1, 99) }), (e.currentTarget.value = rule.every_n))} />
          {#each [['day', tr('days')], ['week', tr('weeks')], ['month', tr('months')]] as [u, label] (u)}{@render choice(rule.every_unit === u, label, () => set({ every_unit: u }))}{/each}
        </div>
      {:else}
        <div class="flex flex-wrap items-center gap-1.5 text-sm text-zinc-300">
          <input class="input w-16" type="number" min="1" max={rule.repeat_period === 'month' ? 28 : 7} value={rule.repeat_count} aria-label={tr('How many times')} onchange={(e) => (set({ repeat_count: int(e, 1, rule.repeat_period === 'month' ? 28 : 7) }), (e.currentTarget.value = rule.repeat_count))} />
          <span class="mx-1">{tr('times per')}</span>
          {#each [['week', tr('week')], ['month', tr('month')]] as [p, label] (p)}{@render choice(rule.repeat_period === p, label, () => set({ repeat_period: p, repeat_count: p === 'week' ? Math.min(7, rule.repeat_count) : rule.repeat_count }))}{/each}
        </div>
      {/if}
    </div>
  {/if}
  {#if withDays}
    <div class="flex flex-wrap gap-1.5" role="group" aria-label={tr('On these days')}>
      {#each WEEKDAYS as label, i (i)}{@render choice(days.includes((i + 1) % 7), label, () => flip((i + 1) % 7))}{/each}
    </div>
  {/if}
  {#if withDay}
    <label class="flex items-center gap-2 text-sm text-zinc-300">{tr('Day of the month')}
      <input class="input w-16" type="number" min="1" max="31" value={rule.month_day} onchange={(e) => (set({ month_day: int(e, 1, 31) }), (e.currentTarget.value = rule.month_day))} />
    </label>
  {/if}
  {#if rule.frequency === 'every' && rule.every_n > 1}
    <label class="flex items-center gap-2 text-sm text-zinc-300">{tr('First time')}
      <input class="input" type="date" value={rule.start_on} onchange={(e) => e.currentTarget.value && set({ start_on: e.currentTarget.value })} />
    </label>
  {/if}
  {#if note && rule.frequency}
    <p class="flex flex-wrap items-center gap-2 text-[13px] text-zinc-400" role="status"><span class="chip bg-indigo-500/10 text-indigo-200 ring-indigo-500/30">{tr('Routine')}</span>{tr('{repeat}, shows up under Routines', { repeat: repeatText({ ...rule, days }) })}</p>
  {/if}
</div>
