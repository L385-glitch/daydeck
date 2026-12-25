<script>
  // What's coming up in Study: the next deadlines and exams, with how many
  // days are left. Adding new ones is the "Add to Study" widget.
  import { tr } from '../../i18n/index.js';
  import Icon from '../../components/Icon.svelte';
  import { relDay, todayIso, taskTitle } from '../../lib/util.js';

  let { upcoming = [] } = $props();

  const today = todayIso();
  function daysLeft(due) {
    const [y, m, d] = due.slice(0, 10).split('-').map(Number);
    const [ty, tm, td] = today.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 864e5);
  }
  function whenLabel(due) {
    const n = daysLeft(due);
    if (n <= 1) return relDay(due.slice(0, 10));
    if (n < 14) return tr('in {n} days', { n });
    return relDay(due.slice(0, 10));
  }
</script>

{#if upcoming.length}
  <ul class="space-y-1">
    {#each upcoming as t (t.id)}
      {@const n = daysLeft(t.due)}
      <li class="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5">
        <span
          class="grid h-7 w-7 shrink-0 place-items-center rounded-lg ring-1 {t.kind === 'exam'
            ? 'bg-rose-500/10 text-rose-300 ring-rose-500/30'
            : 'bg-amber-500/10 text-amber-300 ring-amber-500/30'}"
          title={t.kind === 'exam' ? tr('Exam') : tr('Deadline')}
        >
          <Icon name={t.kind === 'exam' ? 'study' : 'calendar'} cls="w-3.5 h-3.5" />
        </span>
        <a href="#/tasks?id={t.id}" class="min-w-0 flex-1">
          <span class="block truncate text-sm text-zinc-100" title={taskTitle(t)}>{t.title}</span>
          <span class="block truncate text-[11px] text-zinc-500">{t.kind === 'exam' ? tr('Exam') : tr('Deadline')}{t.course_name ? ` · ${t.course_name}` : ''}</span>
        </a>
        <span class="shrink-0 text-[12px] tabular-nums {n <= 3 ? (t.kind === 'exam' ? 'text-rose-300' : 'text-amber-300') : 'text-zinc-400'}">{whenLabel(t.due)}</span>
      </li>
    {/each}
  </ul>
{:else}
  <p class="py-2 text-center text-sm text-zinc-400">{tr('No deadlines or exams coming up.')}</p>
{/if}
