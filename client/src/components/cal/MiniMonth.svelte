<script>
  // Small month for navigating the day view: dots mark days with events.
  import { loc, tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import { monthGrid, fmtMonthYear, WEEKDAYS, isoDate } from '../../lib/util.js';
  import { eventDays, evColor } from '../../lib/calLayout.js';

  let { selected, events = [], today, onSelect } = $props();

  let shown = $state(null); // { y, m } while browsing other months
  const base = $derived(shown ?? { y: Number(selected.slice(0, 4)), m: Number(selected.slice(5, 7)) - 1 });
  $effect(() => {
    selected;
    shown = null; // follow the selected day
  });
  const cells = $derived(monthGrid(base.y, base.m));

  const colorsByDay = $derived.by(() => {
    const map = new Map();
    for (const ev of events) {
      const { first, last } = eventDays(ev);
      for (let d = new Date(`${first}T12:00`); isoDate(d) <= last; d.setDate(d.getDate() + 1)) {
        const iso = isoDate(d);
        if (!map.has(iso)) map.set(iso, new Set());
        map.get(iso).add(evColor(ev));
      }
    }
    return map;
  });

  function shift(delta) {
    const d = new Date(base.y, base.m + delta, 1);
    shown = { y: d.getFullYear(), m: d.getMonth() };
  }
</script>

<div>
  <div class="mb-2 flex items-center justify-between">
    <span class="text-sm font-semibold capitalize text-zinc-200">{fmtMonthYear(base.y, base.m)}</span>
    <span class="flex">
      <button class="btn btn-ghost !p-1" onclick={() => shift(-1)} aria-label={tr('Previous month')}><Icon name="chevronLeft" cls="w-4 h-4" /></button>
      <button class="btn btn-ghost !p-1" onclick={() => shift(1)} aria-label={tr('Next month')}><Icon name="chevronRight" cls="w-4 h-4" /></button>
    </span>
  </div>
  <div class="grid grid-cols-7 text-center">
    {#each WEEKDAYS as wd (wd)}
      <span class="pb-1 text-[10.5px] text-zinc-500">{wd.slice(0, 2)}</span>
    {/each}
    {#each cells as c (c.iso)}
      {@const colors = [...(colorsByDay.get(c.iso) || [])].slice(0, 3)}
      <button
        type="button"
        class="flex h-9 flex-col items-center justify-start gap-0.5 rounded-md pt-0.5 hover:bg-zinc-800/60"
        onclick={() => onSelect(c.iso)}
        aria-label={c.date.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' })}
        aria-current={c.iso === selected ? 'date' : undefined}
      >
        <span
          class="grid h-6 w-6 place-items-center rounded-full text-xs tabular-nums {c.iso === today
            ? 'bg-today font-semibold text-white'
            : c.iso === selected
              ? 'bg-zinc-100 font-semibold text-zinc-900'
              : c.inMonth
                ? 'text-zinc-300'
                : 'text-zinc-600'}">{c.date.getDate()}</span>
        <span class="flex h-1 gap-0.5">
          {#each colors as col (col)}<span class="ev-dot h-1 w-1 rounded-full" style="--ev: {col}"></span>{/each}
        </span>
      </button>
    {/each}
  </div>
</div>
