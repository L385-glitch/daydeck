<script>
  import { relDay, todayIso } from '../../lib/util.js';

  let { entries, summary } = $props();
  const today = todayIso();

  const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };
</script>

<div>
  {#if summary}
    <p class="text-xs text-zinc-500 mb-2">
      {summary.open} open · <span class="text-amber-300">{summary.dueThisWeek} due this week</span> ·
      <span class="text-sky-300">{summary.ects} ECTS</span>
    </p>
  {/if}
  <div class="space-y-1">
    {#if entries.length === 0}
      <p class="text-sm text-zinc-600 py-4 text-center">No open study items.</p>
    {/if}
    {#each entries as i (i.id)}
      <div class="flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 -mx-2">
        <span class="w-2 h-2 rounded-full shrink-0 mt-1.5" style="background: {i.courseColor}"></span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="text-sm text-zinc-200 truncate flex-1">{i.title}</span>
            {#if i.due}
              <span class="chip shrink-0 {i.due < today ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">
                {relDay(i.due)}
              </span>
            {/if}
          </div>
          <p class="text-[11px] text-zinc-500 truncate">
            {i.courseName} · <span class="capitalize">{KIND_LABEL[i.kind] || 'task'}</span>
          </p>
        </div>
      </div>
    {/each}
  </div>
</div>
