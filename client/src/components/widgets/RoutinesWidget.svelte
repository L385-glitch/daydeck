<script>
  import { tr } from '../../i18n/index.js';
  import Icon from '../../components/Icon.svelte';
  import { WEEKDAYS } from '../../lib/util.js';

  let { routines, onToggle } = $props();

  const WEEK_TITLES = { done: 'done', open: tr('not done'), na: '' };
</script>

<div class="space-y-1">
  {#if routines.length === 0}
    <p class="py-4 text-center text-sm text-zinc-400">
      {tr('Nothing due today.')} <a href="#/routines" class="tap text-indigo-300 hover:text-indigo-200">{tr('Add a routine →')}</a>
    </p>
  {/if}
  {#each routines as r (r.id)}
    <button
      type="button"
      class="-mx-2 w-full flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-zinc-800/40 cursor-pointer text-left"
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
      {#if r.streak > 0}
        <span class="chip bg-amber-500/10 text-amber-300 ring-amber-500/30" title={r.frequency === 'weekly' ? tr('{streak}-week streak', { streak: r.streak }) : tr('{streak}-day streak', { streak: r.streak })}>{r.streak}{r.frequency === 'weekly' ? 'w' : 'd'}</span>
      {/if}
      {#if r.week}
        <span class="flex shrink-0 items-center gap-[3px]" title={tr('This week (Mon–Sun)')}>
          {#each r.week as status, i (i)}
            <span
              class="h-1.5 w-1.5 rounded-full {status === 'done'
                ? 'bg-emerald-500'
                : status === 'open'
                  ? 'ring-1 ring-zinc-600'
                  : 'bg-zinc-800'}"
              title={status === 'na' ? WEEKDAYS[i] : `${WEEKDAYS[i]}: ${WEEK_TITLES[status]}`}
            ></span>
          {/each}
        </span>
      {/if}
    </button>
  {/each}
</div>
