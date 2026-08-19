<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { todayIso, relDay } from '../lib/util.js';

  const today = todayIso();
  let summary = $state(null);
  let courses = $state([]);
  let items = $state([]);
  let loading = $state(true);

  let courseForm = $state({ name: '', code: '', semester: '', color: '#6366f1' });
  let newItems = $state({}); // courseId -> { title, kind, due }

  const KINDS = [
    { v: 'task', label: 'Task', cls: 'ring-zinc-700 text-zinc-400 bg-zinc-800/50' },
    { v: 'deadline', label: 'Deadline', cls: 'ring-rose-500/30 text-rose-300 bg-rose-500/10' },
    { v: 'exam', label: 'Exam', cls: 'ring-amber-500/30 text-amber-300 bg-amber-500/10' },
  ];
  const kind = (v) => KINDS.find((k) => k.v === v) || KINDS[0];

  const COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#ec4899'];

  async function load() {
    loading = true;
    try {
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

  const itemsFor = (courseId) =>
    items.filter((i) => i.course_id === courseId).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.done - b.done));

  async function addCourse(e) {
    e.preventDefault();
    if (!courseForm.name.trim()) return;
    const c = await api.post('/api/study/courses', courseForm);
    courses = [...courses, c];
    courseForm = { ...courseForm, name: '' };
    await load();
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
          {summary.courses} active courses · {summary.open} open items · <span class="text-amber-300">{summary.dueThisWeek} due this week</span>
        </p>
      {/if}
    </div>
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
    <!-- Add course -->
    <form class="card p-4 flex flex-col gap-2" onsubmit={addCourse}>
      <div class="flex flex-col sm:flex-row gap-2">
        <input class="input flex-1" placeholder="New course (e.g. Machine Learning)" bind:value={courseForm.name} />
        <input class="input sm:w-32" placeholder="Code" bind:value={courseForm.code} />
        <input class="input sm:w-36" placeholder="Semester (SoSe 26)" bind:value={courseForm.semester} />
        <input type="color" class="w-10 h-10 rounded-lg bg-zinc-900 ring-1 ring-zinc-800 cursor-pointer" bind:value={courseForm.color} aria-label="Color" />
        <button class="btn btn-primary" type="submit">Add course</button>
      </div>
    </form>

    <div class="mt-5 space-y-5">
      {#each courses as c (c.id)}
        <section class="card overflow-hidden">
          <div class="flex items-center gap-3 px-4 py-3 border-b border-zinc-800/60 bg-zinc-950/40">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {c.color}"></span>
            <div class="min-w-0 flex-1">
              <span class="text-sm font-semibold text-zinc-100">{c.name}</span>
              {#if c.code || c.semester}
                <span class="text-xs text-zinc-500 ml-2">{c.code}{c.code && c.semester ? ' · ' : ''}{c.semester}</span>
              {/if}
            </div>
            <select class="input !py-1 text-xs" value={c.status} onchange={(e) => setCourseStatus(c, e.target.value)} aria-label="Status">
              <option value="planned">planned</option>
              <option value="active">active</option>
              <option value="finished">finished</option>
            </select>
            <button class="btn btn-danger px-1.5 -my-1" aria-label="Delete course" onclick={() => removeCourse(c)}>
              <Icon name="trash" cls="w-3.5 h-3.5" />
            </button>
          </div>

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
        </section>
      {/each}
      {#if courses.length === 0}
        <p class="text-zinc-600 text-sm py-8 text-center">No courses yet — add your first course above.</p>
      {/if}
    </div>
  {/if}
</div>
