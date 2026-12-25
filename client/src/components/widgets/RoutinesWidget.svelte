<script>
  // Today's routines to tick off, with their week.
  import { tr } from '../../i18n/index.js';
  import Icon from '../../components/Icon.svelte';
  import WeekDots from '../../components/WeekDots.svelte';
  import { isForToday, streakText } from '../../lib/routines.js';

  let { routines, onToggle } = $props();

  const list = $derived(routines.filter(isForToday));
  // "12d", "3w"; other rhythms count times.
  const short = (r) => (['daily', 'weekdays', 'weekend'].includes(r.frequency) ? `${r.streak}d` : r.frequency === 'weekly' && (r.days?.length || 1) === 1 ? `${r.streak}w` : `${r.streak}×`);
</script>

<div class="space-y-1">
  {#if list.length === 0}
    <p class="py-4 text-center text-sm text-zinc-400">
      {tr('Nothing due today.')} <a href="#/routines" class="tap text-indigo-300 hover:text-indigo-200">{routines.length ? tr('All routines →') : tr('Add a routine →')}</a>
    </p>
  {/if}
  {#each list as r (r.id)}
    <button
      type="button"
      class="-mx-2 w-full flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-zinc-800/40 cursor-pointer text-left"
      aria-pressed={r.done}
      onclick={() => onToggle(r)}
    >
      <span
        class="grid h-5 w-5 shrink-0 place-items-center rounded-full ring-1 transition-colors {r.done
          ? 'bg-emerald-500/20 ring-emerald-500/60 text-emerald-400'
          : 'ring-zinc-700 text-transparent'}"
      >
        <Icon name="check" cls="w-3 h-3" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="line-clamp-2 block text-sm leading-snug {r.done ? 'text-zinc-400 line-through' : 'font-medium text-zinc-100'}" title={r.name}>{r.name}</span>
      </span>
      {#if r.frequency === 'custom' && r.period_target > 1}
        <span class="chip bg-zinc-800/50 text-zinc-400 ring-zinc-700" title={r.repeat_period === 'month' ? tr('{n} of {of} this month', { n: r.period_count, of: r.period_target }) : tr('{n} of {of} this week', { n: r.period_count, of: r.period_target })}>{r.period_count}/{r.period_target}</span>
      {:else if r.streak > 1}
        <span class="chip bg-amber-500/10 text-amber-300 ring-amber-500/30" title={streakText(r)}>{short(r)}</span>
      {/if}
      {#if r.week}<WeekDots week={r.week} today={r.week_today} size={6} />{/if}
    </button>
  {/each}
</div>
