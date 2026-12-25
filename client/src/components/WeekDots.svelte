<script>
  // A routine's week, Monday to Sunday: filled = done, ring = due and not done,
  // nothing = not due.
  import { tr } from '../i18n/index.js';
  import { WEEKDAYS } from '../lib/util.js';
  let { week, today = 6, color = '#10b981', size = 11 } = $props();
  const say = (s, i) => `${WEEKDAYS[i]}: ${s === 'done' ? tr('done##day') : i < today ? tr('missed') : tr('open##day')}`;
</script>

<span class="flex shrink-0 items-center gap-[5px]" role="img" aria-label={week.map((s, i) => (s === 'na' ? '' : say(s, i))).filter(Boolean).join(', ')}>
  {#each week as s, i (i)}
    <span
      class="rounded-full"
      title={s === 'na' ? WEEKDAYS[i] : say(s, i)}
      style="width: {size}px; height: {size}px; {s === 'done' ? `background: ${color}` : s === 'open' ? `box-shadow: inset 0 0 0 1.5px ${i > today ? '#3f3f46' : '#71717a'}` : ''}"
    ></span>
  {/each}
</span>
