<script>
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import { dueLabel } from '../lib/util.js';

  let {
    course,
    color,
    open = false,
    items = [],
    form = null,
    groups = null,
    today,
    onToggle,
    onForm,
    onAddItem,
    onToggleItem,
    onRemoveItem,
    onStatus,
    onRemove,
    onGroup,
    onGrade,
    onTags = null,
    onUnassignSemester = null,
    // Its semester is over and it's still active: show "Add your grade".
    needsGrade = false,
    // Retries: the failed attempt this course retries (null = a first attempt),
    // where the retry can move, and the actions.
    retryOf = null,
    retrySemesters = [],
    onRetrySemester = null,
    onNoRetry = null,
    onAddRetry = null, // set on a failed first attempt without a retry
    nextSemester = '',
    // Grading scale of the study program (FHNW: 1–6, 6 best).
    grading = { min: 1, max: 6, higherIsBetter: true },
  } = $props();

  const KINDS = [
    { v: 'task', label: tr('Task'), cls: 'ring-zinc-700 text-zinc-400 bg-zinc-800/50' },
    { v: 'deadline', label: tr('Deadline'), cls: 'ring-amber-500/30 text-amber-300 bg-amber-500/10' },
    { v: 'exam', label: tr('Exam'), cls: 'ring-rose-500/30 text-rose-300 bg-rose-500/10' },
  ];
  const kind = (v) => KINDS.find((k) => k.v === v) || KINDS[0];

  const meta = $derived([course.code, course.semester, course.module_group].filter(Boolean).join(' · '));
</script>

<section class="card overflow-hidden" id="course-{course.id}">
  <div class="flex items-center gap-3 px-4 py-3">
    <button
      type="button"
      class="flex items-center gap-3 flex-1 min-w-0 cursor-pointer text-left group"
      aria-expanded={open}
      onclick={onToggle}
    >
      <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {color}"></span>
      <span class="text-sm font-semibold text-zinc-100 truncate group-hover:text-white transition-colors">{course.name}</span>
      {#if course.retry_of != null}
        <span class="shrink-0 text-zinc-400" title={retryOf?.semester ? tr('Retry of the {semester} attempt', { semester: retryOf.semester }) : tr('Retry of the failed attempt')} aria-label={retryOf?.semester ? tr('Retry of the {semester} attempt', { semester: retryOf.semester }) : tr('Retry of the failed attempt')}>
          <Icon name="retry" cls="w-3.5 h-3.5" />
        </span>
      {/if}
      {#if needsGrade && !open}
        <span class="chip shrink-0 ring-amber-500/30 text-amber-300 bg-amber-500/10">{tr('Add your grade')}</span>
      {/if}
    </button>
    {#if open}
      <select class="input !py-1 text-xs" value={course.status} onchange={(e) => onStatus(e.target.value)} aria-label={tr('Status')}>
        <option value="active">{tr('active')}</option>
        <option value="passed">{tr('passed')}</option>
        <option value="failed">{tr('failed')}</option>
      </select>
      <button class="btn btn-danger px-1.5 -my-1" aria-label={tr('Delete course')} onclick={onRemove}>
        <Icon name="trash" cls="w-3.5 h-3.5" />
      </button>
    {/if}
    {#if onUnassignSemester}
      <button
        class="btn btn-ghost px-1.5 -my-1"
        aria-label={tr('Remove from this semester')}
        title={tr('Remove from this semester')}
        onclick={onUnassignSemester}
      >
        <Icon name="x" cls="w-3.5 h-3.5" />
      </button>
    {/if}
    <Icon name="chevronRight" cls="w-4 h-4 text-zinc-600 shrink-0 transition-transform {open && 'rotate-90'}" />
  </div>

  {#if open}
    <div class="border-t border-zinc-800/60">
      {#if meta}
        <p class="px-4 pt-2.5 text-xs text-zinc-500">{meta}</p>
      {/if}
      <div class="flex items-center gap-2 px-4 pt-2.5">
        <label class="text-xs text-zinc-500 shrink-0" for="grade-{course.id}">{tr('Grade')}</label>
        <input
          id="grade-{course.id}"
          type="text"
          inputmode="decimal"
          class="input !py-1 text-xs w-20"
          value={course.grade ?? ''}
          placeholder="–"
          aria-label={tr('Grade ({min}–{max})', { min: grading.min, max: grading.max })}
          onchange={(e) => onGrade(e.currentTarget)}
        />
        <span class="text-[11px] text-zinc-600">{tr('{min}–{max} · {part} = best', { min: grading.min, max: grading.max, part: grading.higherIsBetter ? grading.max : grading.min })}</span>
      </div>
      {#if course.retry_of != null && onRetrySemester}
        <div class="flex flex-wrap items-center gap-2 px-4 pt-2.5 text-xs text-zinc-500">
          <Icon name="retry" cls="w-3.5 h-3.5 text-zinc-400" />
          <span>{tr('Retry of {part}, in', { part: retryOf ? tr('the {semester} attempt{part}', { semester: retryOf.semester, part: retryOf.grade != null ? ` (${retryOf.grade})` : '' }) : tr('a failed attempt') })}</span>
          <select class="input !py-1 text-xs" value={course.semester} onchange={(e) => onRetrySemester(e.target.value)} aria-label={tr('Semester of the retry')}>
            {#if !retrySemesters.includes(course.semester)}<option value={course.semester}>{course.semester}</option>{/if}
            {#each retrySemesters as s (s)}<option value={s}>{s}</option>{/each}
          </select>
          <button type="button" class="ml-auto text-zinc-400 underline decoration-zinc-700 hover:text-zinc-200" onclick={onNoRetry}>{tr('Not retrying')}</button>
        </div>
      {/if}
      {#if onAddRetry}
        <div class="flex flex-wrap items-center gap-2 px-4 pt-2.5 text-xs text-zinc-500">
          <span>{tr('Failed. Retaking it?')}</span>
          <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs ring-zinc-700!" onclick={onAddRetry}>
            <Icon name="retry" cls="w-3.5 h-3.5" /> {tr('Add a retry{part}', { part: nextSemester ? ` ${tr('in {nextSemester}', { nextSemester })}` : '' })}
          </button>
        </div>
      {/if}
      {#if needsGrade}
        <p class="px-4 pt-1.5 text-[11.5px] text-amber-300/80">
          {tr('{semester} is over: add your grade and the course counts as passed or failed.', { semester: course.semester })}
          <button type="button" class="ml-1 text-zinc-400 underline decoration-zinc-700 hover:text-zinc-200" onclick={() => onStatus('passed')}>{tr('Passed without a grade')}</button>
        </p>
      {/if}
      {#if groups}
        <div class="flex items-center gap-2 px-4 pt-2.5">
          <label class="text-xs text-zinc-500 shrink-0" for="group-{course.id}">{tr('Module group')}</label>
          <select
            id="group-{course.id}"
            class="input !py-1 text-xs flex-1"
            value={course.module_group}
            onchange={(e) => onGroup(e.target.value)}
          >
            {#if course.source !== 'roadmap'}
              <option value="">{tr('— no group —')}</option>
            {/if}
            {#each groups as g}
              <option value={g.name}>{g.name}</option>
            {/each}
          </select>
        </div>
      {/if}
      {#if onTags}
        <div class="flex flex-wrap items-center gap-1.5 px-4 pt-2.5">
          <span class="text-xs text-zinc-500 shrink-0 mr-1">{tr('Tags')}</span>
          {#each course.tags || [] as tag (tag)}
            <span class="chip ring-zinc-700 text-zinc-300 bg-zinc-800/60">
              {tag}
              <button type="button" class="text-zinc-500 hover:text-zinc-200" aria-label={tr('Remove tag {tag}', { tag })} onclick={() => onTags((course.tags || []).filter((t) => t !== tag))}>×</button>
            </span>
          {/each}
          <input
            class="input !py-0.5 !px-2 text-xs w-28"
            placeholder={tr('Add tag')}
            aria-label={tr('Add a tag to {name}', { name: course.name })}
            onkeydown={(e) => {
              if (e.key !== 'Enter' && e.key !== ',') return;
              e.preventDefault();
              const v = e.currentTarget.value.trim();
              if (v) onTags([...(course.tags || []), v]);
              e.currentTarget.value = '';
            }}
          />
        </div>
      {/if}
      <div class="divide-y divide-zinc-800/50">
        {#each items as i (i.id)}
          <div class="flex items-center gap-3 px-4 py-2">
            <button
              type="button"
              class="w-[18px] h-[18px] shrink-0 rounded-full ring-1 cursor-pointer transition-colors grid place-items-center {i.done
                ? 'bg-emerald-500/20 ring-emerald-500/60 text-emerald-400'
                : 'ring-zinc-700 hover:ring-indigo-400 text-transparent'}"
              aria-label={tr('Toggle done')}
              onclick={() => onToggleItem(i)}
            >
              <Icon name="check" cls="w-3 h-3" />
            </button>
            <span class="flex-1 min-w-0 text-sm {i.done ? 'text-zinc-600 line-through' : 'text-zinc-200'} truncate">{i.title}</span>
            <span class="chip {kind(i.kind).cls}">{kind(i.kind).label}</span>
            {#if i.due}
              <span class="chip {i.due < today && !i.done ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">
                {dueLabel(i.due)}
              </span>
            {/if}
            <button class="btn btn-danger px-1.5 -my-1" aria-label={tr('Delete item')} onclick={() => onRemoveItem(i)}>
              <Icon name="trash" cls="w-3.5 h-3.5" />
            </button>
          </div>
        {:else}
          <p class="px-4 py-3 text-sm text-zinc-600">{tr('No tasks, deadlines or exams yet.')}</p>
        {/each}

        <div class="flex flex-col sm:flex-row gap-2 px-4 py-2.5 bg-zinc-950/30">
          <input
            class="input flex-1 !py-1.5 text-xs"
            placeholder={tr('Add deadline, exam or task…')}
            value={form?.title ?? ''}
            oninput={(e) => onForm({ title: e.target.value })}
            onkeydown={(e) => e.key === 'Enter' && onAddItem()}
          />
          <select
            class="input !py-1.5 text-xs sm:w-28"
            value={form?.kind ?? 'task'}
            onchange={(e) => onForm({ kind: e.target.value })}
          >
            {#each KINDS as k}
              <option value={k.v}>{k.label}</option>
            {/each}
          </select>
          <input
            type="date"
            class="input !py-1.5 text-xs sm:w-36"
            value={form?.due ?? ''}
            oninput={(e) => onForm({ due: e.target.value })}
          />
          <button class="btn btn-ghost !py-1.5 text-xs" onclick={onAddItem}><Icon name="plus" cls="w-3.5 h-3.5" /></button>
        </div>
      </div>
    </div>
  {/if}
</section>
