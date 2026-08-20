<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { todayIso, relDay } from '../lib/util.js';

  const today = todayIso();
  let summary = $state(null);
  let courses = $state([]);
  let items = $state([]);
  let loading = $state(true);
  let syncing = $state(false);
  let syncInfo = $state(null);

  let newItems = $state({}); // courseId -> { title, kind, due }
  let expandedId = $state(null);

  const KINDS = [
    { v: 'task', label: 'Task', cls: 'ring-zinc-700 text-zinc-400 bg-zinc-800/50' },
    { v: 'deadline', label: 'Deadline', cls: 'ring-rose-500/30 text-rose-300 bg-rose-500/10' },
    { v: 'exam', label: 'Exam', cls: 'ring-amber-500/30 text-amber-300 bg-amber-500/10' },
  ];
  const kind = (v) => KINDS.find((k) => k.v === v) || KINDS[0];

  const STATUS_META = [
    { v: 'passed', label: 'Passed', color: '#10b981' },
    { v: 'failed', label: 'Failed', color: '#ef4444' },
    { v: 'active', label: 'In progress', color: '#6366f1' },
    { v: 'planned', label: 'Planned', color: '#71717a' },
  ];

  const R = 40;
  const CIRC = 2 * Math.PI * R;
  const donut = $derived.by(() => {
    const total = summary?.total || 0;
    const segs = [];
    if (!total) return segs;
    let offset = 0;
    for (const m of STATUS_META) {
      const n = summary[m.v] || 0;
      if (!n) continue;
      const frac = n / total;
      segs.push({ ...m, n, dash: `${frac * CIRC} ${CIRC}`, off: -offset * CIRC });
      offset += frac;
    }
    return segs;
  });

  async function load() {
    loading = true;
    try {
      syncInfo = await api.post('/api/study/courses/sync');
      [summary, courses, items] = await Promise.all([
        api.get('/api/study/summary'),
        api.get('/api/study/courses'),
        api.get('/api/study/items'),
      ]);
    } finally {
      loading = false;
    }
  }
  load();

  async function syncCourses() {
    syncing = true;
    try {
      await load();
    } finally {
      syncing = false;
    }
  }

  const itemsFor = (courseId) =>
    items.filter((i) => i.course_id === courseId).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.done - b.done));

  function toggleCourse(c) {
    expandedId = expandedId === c.id ? null : c.id;
  }

  async function addItem(courseId) {
    const f = newItems[courseId];
    if (!f || !f.title.trim()) return;
    await api.post('/api/study/items', { course_id: courseId, title: f.title.trim(), kind: f.kind, due: f.due || null });
    newItems[courseId] = { title: '', kind: 'task', due: '' };
    load();
  }

  async function toggleItem(i) {
    i.done = i.done ? 0 : 1;
    await api.patch(`/api/study/items/${i.id}`, { done: !!i.done });
  }

  async function removeItem(i) {
    await api.del(`/api/study/items/${i.id}`);
    load();
  }

  async function setCourseStatus(c, status) {
    await api.patch(`/api/study/courses/${c.id}`, { status });
    load();
  }

  async function removeCourse(c) {
    if (!confirm(`Delete course “${c.name}” and its items?`)) return;
    await api.del(`/api/study/courses/${c.id}`);
    load();
  }
</script>

<div>
  <header class="flex flex-wrap items-end justify-between gap-3 mb-6">
    <div>
      <h1 class="text-xl font-semibold text-zinc-100">Bachelor Study</h1>
      {#if summary}
        <p class="mt-1 text-sm text-zinc-500">
          {summary.total} courses · <span class="text-emerald-300">{summary.passed} passed</span> ·
          <span class="text-rose-300">{summary.failed} failed</span> · {summary.open} open items ·
          <span class="text-amber-300">{summary.dueThisWeek} due this week</span>
        </p>
      {/if}
    </div>
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
    <!-- Overview -->
    <div class="grid lg:grid-cols-2 gap-5">
      <div class="card p-5">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm font-semibold text-zinc-200">Courses</h2>
          <span class="text-[11px] text-zinc-500 truncate">
            {#if syncInfo?.calendar}from “{syncInfo.calendar}” calendar{:else}no study calendar set{/if}
          </span>
        </div>
        <div class="mt-4 flex items-center gap-6">
          <div class="relative w-36 h-36 shrink-0">
            <svg viewBox="0 0 100 100" class="w-full h-full -rotate-90">
              <circle cx="50" cy="50" r={R} fill="none" stroke="#27272a" stroke-width="12" />
              {#each donut as s}
                <circle
                  cx="50"
                  cy="50"
                  r={R}
                  fill="none"
                  stroke={s.color}
                  stroke-width="12"
                  stroke-dasharray={s.dash}
                  stroke-dashoffset={s.off}
                />
              {/each}
            </svg>
            <div class="absolute inset-0 grid place-items-center">
              <div class="text-center">
                <div class="text-2xl font-semibold text-zinc-100">{summary?.total ?? 0}</div>
                <div class="text-[11px] text-zinc-500">courses</div>
              </div>
            </div>
          </div>
          <div class="flex-1 min-w-0 space-y-2">
            {#each STATUS_META as m}
              <div class="flex items-center gap-2 text-sm">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {m.color}"></span>
                <span class="text-zinc-400 flex-1 truncate">{m.label}</span>
                <span class="text-zinc-200 font-medium">{summary?.[m.v] ?? 0}</span>
              </div>
            {/each}
            {#if summary?.passRate !== null && summary?.passRate !== undefined}
              <div class="pt-2 border-t border-zinc-800/60 text-xs text-zinc-500">
                Pass rate <span class="text-zinc-200 font-medium">{summary.passRate}%</span>
                <span class="text-zinc-600">(of {summary.passed + summary.failed} completed)</span>
              </div>
            {/if}
          </div>
        </div>
      </div>

      <div class="card p-5">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm font-semibold text-zinc-200">By semester</h2>
          <button class="btn btn-ghost text-xs shrink-0" onclick={syncCourses} disabled={syncing}>
            {syncing ? 'Syncing…' : 'Sync from calendar'}
          </button>
        </div>
        <div class="mt-4 space-y-3">
          {#each summary?.bySemester || [] as s (s.key)}
            <div>
              <div class="flex items-baseline justify-between text-xs mb-1">
                <span class="text-zinc-300 font-medium">{s.semester || 'No semester'}</span>
                <span class="text-zinc-500">{s.total} courses</span>
              </div>
              <div class="flex h-2.5 rounded-full overflow-hidden bg-zinc-800/60">
                {#each STATUS_META as m}
                  {#if s[m.v]}
                    <div
                      class="h-full"
                      style="width: {(s[m.v] / s.total) * 100}%; background: {m.color}"
                      title="{m.label}: {s[m.v]}"
                    />
                  {/if}
                {/each}
              </div>
            </div>
          {:else}
            <p class="text-zinc-600 text-sm py-4 text-center">No courses yet.</p>
          {/each}
        </div>
        {#if !syncInfo?.calendar}
          <p class="mt-3 text-[11px] text-amber-300/80">
            No study calendar selected — mark your FHNW calendar in Settings to import courses automatically.
          </p>
        {/if}
      </div>
    </div>

    <div class="mt-5 space-y-2">
      {#each courses as c (c.id)}
        {@const open = expandedId === c.id}
        <section class="card overflow-hidden">
          <div class="flex items-center gap-3 px-4 py-3">
            <button
              type="button"
              class="flex items-center gap-3 flex-1 min-w-0 cursor-pointer text-left group"
              aria-expanded={open}
              onclick={() => toggleCourse(c)}
            >
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {c.color}"></span>
              <span class="text-sm font-semibold text-zinc-100 truncate group-hover:text-white transition-colors">{c.name}</span>
            </button>
            {#if open}
              <select class="input !py-1 text-xs" value={c.status} onchange={(e) => setCourseStatus(c, e.target.value)} aria-label="Status">
                <option value="planned">planned</option>
                <option value="active">active</option>
                <option value="passed">passed</option>
                <option value="failed">failed</option>
              </select>
              <button class="btn btn-danger px-1.5 -my-1" aria-label="Delete course" onclick={() => removeCourse(c)}>
                <Icon name="trash" cls="w-3.5 h-3.5" />
              </button>
            {/if}
            <Icon
              name="chevronRight"
              cls="w-4 h-4 text-zinc-600 shrink-0 transition-transform {open && 'rotate-90'}"
            />
          </div>

          {#if open}
            <div class="border-t border-zinc-800/60">
              {#if c.code || c.semester}
                <p class="px-4 pt-2.5 text-xs text-zinc-500">
                  {c.code}{c.code && c.semester ? ' · ' : ''}{c.semester}
                </p>
              {/if}
              <div class="divide-y divide-zinc-800/50">
                {#each itemsFor(c.id) as i (i.id)}
                  <div class="flex items-center gap-3 px-4 py-2">
                    <button
                      type="button"
                      class="w-[18px] h-[18px] shrink-0 rounded-full ring-1 cursor-pointer transition-colors grid place-items-center {i.done
                        ? 'bg-emerald-500/20 ring-emerald-500/60 text-emerald-400'
                        : 'ring-zinc-700 hover:ring-indigo-400 text-transparent'}"
                      aria-label="Toggle done"
                      onclick={() => toggleItem(i)}
                    >
                      <Icon name="check" cls="w-3 h-3" />
                    </button>
                    <span class="flex-1 min-w-0 text-sm {i.done ? 'text-zinc-600 line-through' : 'text-zinc-200'} truncate">{i.title}</span>
                    <span class="chip {kind(i.kind).cls}">{kind(i.kind).label}</span>
                    {#if i.due}
                      <span class="chip {i.due < today && !i.done ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">
                        {relDay(i.due)}
                      </span>
                    {/if}
                    <button class="btn btn-danger px-1.5 -my-1" aria-label="Delete item" onclick={() => removeItem(i)}>
                      <Icon name="trash" cls="w-3.5 h-3.5" />
                    </button>
                  </div>
                {:else}
                  <p class="px-4 py-3 text-sm text-zinc-600">No tasks, deadlines or exams yet.</p>
                {/each}

                <div class="flex flex-col sm:flex-row gap-2 px-4 py-2.5 bg-zinc-950/30">
                  <input
                    class="input flex-1 !py-1.5 text-xs"
                    placeholder="Add deadline, exam or task…"
                    value={newItems[c.id]?.title ?? ''}
                    oninput={(e) => (newItems[c.id] = { kind: 'task', due: '', ...(newItems[c.id] || {}), title: e.target.value })}
                    onkeydown={(e) => e.key === 'Enter' && addItem(c.id)}
                  />
                  <select class="input !py-1.5 text-xs sm:w-28" value={newItems[c.id]?.kind ?? 'task'} onchange={(e) => (newItems[c.id] = { title: '', ...(newItems[c.id] || {}), kind: e.target.value })}>
                    {#each KINDS as k}
                      <option value={k.v}>{k.label}</option>
                    {/each}
                  </select>
                  <input type="date" class="input !py-1.5 text-xs sm:w-36" value={newItems[c.id]?.due ?? ''} oninput={(e) => (newItems[c.id] = { kind: 'task', title: '', ...(newItems[c.id] || {}), due: e.target.value })} />
                  <button class="btn btn-ghost !py-1.5 text-xs" onclick={() => addItem(c.id)}><Icon name="plus" cls="w-3.5 h-3.5" /></button>
                </div>
              </div>
            </div>
          {/if}
        </section>
      {/each}
      {#if courses.length === 0}
        <div class="card p-8 text-center">
          <p class="text-zinc-500 text-sm">No courses yet.</p>
          <p class="text-zinc-600 text-xs mt-1">
            {#if syncInfo?.calendar}
              The “{syncInfo.calendar}” calendar has no course events right now.
            {:else}
              Mark your FHNW calendar as study calendar in Settings — courses are imported automatically.
            {/if}
          </p>
        </div>
      {/if}
    </div>
  {/if}
</div>
