<script>
  // A task's quest, as a small chip: colour dot + icon + title.
  import { tr } from '../../i18n/index.js';
  let { quest, cls = '' } = $props();
</script>

{#if quest}
  <span
    class="chip max-w-40 ring-zinc-700/70 bg-zinc-800/50 text-zinc-300 {cls}"
    title={tr('Quest: {title}', { title: quest.title })}
  >
    <span class="h-2 w-2 shrink-0 rounded-full" style="background: {quest.color}"></span>
    <span class="truncate">{quest.icon ? `${quest.icon} ` : ''}{quest.title}</span>
  </span>
{/if}
