<script>
  import Icon from '../components/Icon.svelte';
  import CourseCard from '../components/CourseCard.svelte';
  import StudyPlanner from '../components/StudyPlanner.svelte';
  import { api } from '../lib/api.js';
  import { todayIso } from '../lib/util.js';

  const today = todayIso();
  let summary = $state(null);
  let courses = $state([]);
  let items = $state([]);
  let roadmap = $state(null);
  let loading = $state(true);
  let syncing = $state(false);
  let syncInfo = $state(null);

  let newItems = $state({}); // courseId -> { title, kind, due }
  let expandedId = $state(null);
  let editingSemester = $state(null); // semester label whose editor is open
  let addCourseId = $state(''); // catalog course picked to add to the open semester
  let view = $state('overview'); // 'overview' | 'courses'
  let roadmapOpen = $state(false); // "All Courses" section collapsed by default
  let roadmapSort = $state('groups'); // 'groups' | 'semesters'
  let mySort = $state('semesters'); // 'groups' | 'semesters'

  const STATUS_META = [
    { v: 'passed', label: 'Passed', color: '#10b981' },
    { v: 'failed', label: 'Failed', color: '#ef4444' },
    { v: 'active', label: 'Active', color: '#6366f1' },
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
      try {
        syncInfo = await api.post('/api/study/courses/sync');
      } catch {
        syncInfo = null; // offline/course-catalog unreachable — load from cache anyway
      }
      [summary, courses, items, roadmap] = await Promise.all([
        api.get('/api/study/summary'),
        api.get('/api/study/courses'),
        api.get('/api/study/items'),
        api.get('/api/study/roadmap'),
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

  const myCourses = $derived(courses.filter((c) => c.source !== 'roadmap'));
  const roadmapCourses = $derived(courses.filter((c) => c.source === 'roadmap'));
  const groupColors = $derived(Object.fromEntries((roadmap?.groups || []).map((g) => [g.name, g.color])));
  const cardColor = (c) => (c.module_group && groupColors[c.module_group] ? groupColors[c.module_group] : c.color);

  // Overview: per module group, count the modules in it. A study-plan course is a
  // module; a calendar course counts as its own module when it is assigned to the
  // group manually (or unlinked) and not already represented by a linked plan
  // course in the same group. A module is passed when it — or a same-group
  // calendar course linked to it — is marked passed. The denominator is the
  // group's required CP (3 ECTS per module, same rule as the ECTS card), so the
  // bar shows progress towards the plan; `unit: 'modules'` groups count modules.
  const groupProgress = $derived.by(() => {
    const planById = new Map(roadmapCourses.map((c) => [c.id, c]));
    const calByPlan = new Map();
    for (const c of courses) {
      if (c.source !== 'roadmap' && c.roadmap_course_id != null) {
        const arr = calByPlan.get(c.roadmap_course_id) || [];
        arr.push(c);
        calByPlan.set(c.roadmap_course_id, arr);
      }
    }
    return (roadmap?.groups || [])
      .map((g) => {
        // QSQ Digitalisierung has dual membership: qsq-flagged modules count toward
        // it in addition to their primary group.
        const inGroup = (c) => c.module_group === g.name || (!!c.qsq && g.name === 'QSQ Digitalisierung');
        const plan = roadmapCourses.filter(inGroup);
        const planPassed = plan.filter(
          (c) =>
            c.status === 'passed' ||
            (calByPlan.get(c.id) || []).some((lc) => (inGroup(lc) || (!!c.qsq && g.name === 'QSQ Digitalisierung')) && lc.status === 'passed')
        ).length;
        // Calendar courses assigned to this group that are not folded into a linked
        // plan course of the same group (manual assignment or unlinked) count on
        // their own, so they are no longer ignored by the overview.
        const own = myCourses.filter(
          (c) => c.module_group === g.name && (c.roadmap_course_id == null || planById.get(c.roadmap_course_id)?.module_group !== g.name)
        );
        const ownPassed = own.filter((c) => c.status === 'passed').length;
        const total = plan.length + own.length;
        const per = g.unit === 'modules' ? 1 : 3;
        // g.required is already in the group's unit (CP or modules); only the
        // total-modules fallback needs converting.
        const req = g.required || total * per;
        return { ...g, total, req, passedCp: (planPassed + ownPassed) * per };
      })
      .filter((g) => g.total > 0);
  });

  // Chronological sort key: FS yy (Feb–Jul) comes before HS yy (Aug–Jan), so
  // FS 26 < HS 26 < FS 27 < HS 27 < …
  function semesterKey(semester) {
    const s = String(semester || '').trim();
    const m = s.match(/^(HS|SoSe|FS|SS)\s*(\d{2,4})$/i);
    if (!m) return s ? 99998 : 99999;
    const year = +m[2] < 100 ? 2000 + Number(m[2]) : Number(m[2]);
    return m[1].toUpperCase() === 'HS' ? year * 2 + 1 : year * 2;
  }

  const byName = (a, b) => a.name.localeCompare(b.name, 'de');
  const bySemThenName = (a, b) => (a.roadmap_sem ?? 99) - (b.roadmap_sem ?? 99) || byName(a, b);

  // Courses with an entered grade, most recent semester first, then by name.
  const gradedCourses = $derived(
    courses.filter((c) => c.grade != null).sort((a, b) => semesterKey(b.semester) - semesterKey(a.semester) || byName(a, b))
  );

  // "My Courses": calendar courses grouped by semester, most recent first
  const mySemesters = $derived.by(() => {
    const map = new Map();
    for (const c of myCourses) {
      const key = semesterKey(c.semester);
      if (!map.has(key)) map.set(key, { key, label: c.semester || 'No semester', list: [] });
      map.get(key).list.push(c);
    }
    return [...map.values()]
      .sort((a, b) => b.key - a.key)
      .map((s) => {
        s.list.sort(byName);
        return s;
      });
  });

  // "My Courses" by module group (inherited from the linked study-plan course),
  // in curriculum order; unlinked courses go last.
  const myGroups = $derived.by(() => {
    const out = [];
    for (const g of roadmap?.groups || []) {
      const list = myCourses
        .filter((c) => c.module_group === g.name || (!!c.qsq && g.name === 'QSQ Digitalisierung'))
        .sort(byName);
      if (list.length) out.push({ name: g.name, color: g.color, list });
    }
    const unlinked = myCourses.filter((c) => !c.module_group).sort(byName);
    if (unlinked.length) out.push({ name: 'No group', color: '#71717a', list: unlinked });
    return out;
  });

  // Catalog ("All Courses") courses that are not already in the given semester,
  // so the semester editor can offer them for adding.
  function catalogToAdd(semester) {
    const inSem = myCourses.filter((c) => (c.semester || '') === semester);
    const linked = new Set(inSem.map((c) => c.roadmap_course_id).filter((v) => v != null));
    const names = new Set(inSem.map((c) => c.name.toLowerCase()));
    return roadmapCourses.filter((c) => !linked.has(c.id) && !names.has(c.name.toLowerCase())).sort(byName);
  }
  const addOptions = $derived(editingSemester ? catalogToAdd(editingSemester) : []);

  // "All Courses" by module group (document order)
  const roadmapGroups = $derived.by(() =>
    (roadmap?.groups || [])
      .map((g) => ({
        ...g,
        list: roadmapCourses
          .filter((c) => c.module_group === g.name || (!!c.qsq && g.name === 'QSQ Digitalisierung'))
          .sort(bySemThenName),
      }))
      .filter((g) => g.list.length > 0)
  );

  // "All Courses" by suggested semester
  const roadmapSemesters = $derived.by(() => {
    const out = [];
    for (const [n, label] of Object.entries(roadmap?.semesters || {})) {
      const list = roadmapCourses.filter((c) => c.roadmap_sem === Number(n)).sort(byName);
      out.push({ label: `${n}. Sem · ${label}`, list });
    }
    out.push({ label: 'Weitere Module', list: roadmapCourses.filter((c) => !c.roadmap_sem).sort(byName) });
    return out.filter((s) => s.list.length > 0);
  });

  const itemsFor = (courseId) =>
    items.filter((i) => i.course_id === courseId).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.done - b.done));

  function toggleCourse(c) {
    expandedId = expandedId === c.id ? null : c.id;
  }

  function setForm(courseId, patch) {
    newItems[courseId] = { kind: 'task', due: '', title: '', ...(newItems[courseId] || {}), ...patch };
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

  async function setCourseGroup(c, group) {
    // Setting a group directly overrides any inherited one; the server unlinks
    // the course when the group is cleared so it stops inheriting one.
    await api.patch(`/api/study/courses/${c.id}`, { module_group: group });
    load();
  }

  async function setCourseGrade(c, value) {
    const grade = value === '' ? null : Number(value);
    if (grade !== null && (Number.isNaN(grade) || grade < 1 || grade > 6)) return;
    await api.patch(`/api/study/courses/${c.id}`, { grade });
    load();
  }

  // Toggle the per-semester editor in "My Courses".
  function toggleSemesterEdit(label) {
    editingSemester = editingSemester === label ? null : label;
    addCourseId = '';
  }

  // Add the picked catalog course to the open semester (creates a schedule entry).
  async function addToSemester(semester) {
    if (!addCourseId) return;
    await api.post('/api/study/schedule', { course_id: Number(addCourseId), semester });
    addCourseId = '';
    load();
  }

  // Remove a course from a semester: unassign the semester, the course stays.
  async function removeFromSemester(c) {
    await api.patch(`/api/study/courses/${c.id}`, { semester: '' });
    load();
  }

  async function removeCourse(c) {
    if (!confirm(`Delete course “${c.name}” and its items?`)) return;
    await api.del(`/api/study/courses/${c.id}`);
    load();
  }

  function cardProps(c) {
    return {
      course: c,
      color: cardColor(c),
      open: expandedId === c.id,
      items: itemsFor(c.id),
      form: newItems[c.id] ?? null,
      groups: roadmap?.groups ?? null,
      today,
      onToggle: () => toggleCourse(c),
      onForm: (patch) => setForm(c.id, patch),
      onAddItem: () => addItem(c.id),
      onToggleItem: toggleItem,
      onRemoveItem: removeItem,
      onStatus: (v) => setCourseStatus(c, v),
      onRemove: () => removeCourse(c),
      onGroup: (g) => setCourseGroup(c, g),
      onGrade: (v) => setCourseGrade(c, v),
    };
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
    <button class="btn btn-ghost text-xs shrink-0" onclick={() => (view = 'planner')}>
      <Icon name="grid" cls="w-3.5 h-3.5" /> Study-Planer
    </button>
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else if view === 'planner'}
    <StudyPlanner
      courses={roadmapCourses}
      groups={roadmap?.groups || []}
      semesters={roadmap?.plannerSemesters || {}}
      ectsRequired={roadmap?.ectsRequired ?? 180}
      onBack={() => (view = 'overview')}
    />
  {:else if view === 'courses'}
    <!-- Courses -->
    <div class="flex items-center gap-2 mb-4">
      <button class="btn btn-ghost px-2" aria-label="Back to overview" onclick={() => (view = 'overview')}>
        <Icon name="chevronLeft" cls="w-4 h-4" />
      </button>
      <h2 class="text-sm font-semibold text-zinc-200">Courses</h2>
      <span class="text-[11px] text-zinc-500">{courses.length}</span>
    </div>

    <!-- My Courses -->
    <section class="mb-8">
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <h3 class="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          My Courses <span class="text-zinc-600 normal-case">({myCourses.length})</span>
        </h3>
        <div class="ml-auto flex rounded-lg overflow-hidden ring-1 ring-zinc-800">
          <button
            type="button"
            class="px-3 py-1 text-xs cursor-pointer transition-colors {mySort === 'groups'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-500 hover:text-zinc-300'}"
            onclick={() => (mySort = 'groups')}
          >
            Module groups
          </button>
          <button
            type="button"
            class="px-3 py-1 text-xs cursor-pointer transition-colors {mySort === 'semesters'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-500 hover:text-zinc-300'}"
            onclick={() => (mySort = 'semesters')}
          >
            Semester
          </button>
        </div>
      </div>
      {#if myCourses.length === 0}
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
      {:else if mySort === 'groups'}
        <div class="space-y-5">
          {#each myGroups as g (g.name)}
            <div>
              <div class="flex items-center gap-2 mb-2">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {g.color}"></span>
                <span class="text-xs font-semibold text-zinc-300">{g.name}</span>
                <span class="text-[11px] text-zinc-600">{g.list.length}</span>
              </div>
              <div class="space-y-2">
                {#each g.list as c (c.id)}
                  <CourseCard {...cardProps(c)} />
                {/each}
              </div>
            </div>
          {/each}
        </div>
      {:else}
        <div class="space-y-4">
          {#each mySemesters as s (s.key)}
            <div>
              <div class="flex items-center gap-2 mb-2">
                <p class="text-[11px] text-zinc-500 flex-1">{s.label} · {s.list.length}</p>
                <button
                  type="button"
                  class="btn btn-ghost px-1.5 -my-1"
                  aria-label="Edit {s.label}"
                  aria-expanded={editingSemester === s.label}
                  onclick={() => toggleSemesterEdit(s.label)}
                >
                  <Icon name="edit" cls="w-3.5 h-3.5" />
                </button>
              </div>
              {#if editingSemester === s.label}
                <div class="card p-3 mb-2">
                  <div class="flex flex-col sm:flex-row gap-2">
                    <select class="input flex-1 !py-1.5 text-xs" bind:value={addCourseId} aria-label="Course to add">
                      <option value="">Add a course…</option>
                      {#each addOptions as c (c.id)}
                        <option value={c.id}>{c.name}</option>
                      {/each}
                    </select>
                    <button
                      class="btn btn-ghost !py-1.5 text-xs shrink-0"
                      onclick={() => addToSemester(s.label)}
                      disabled={!addCourseId}
                    >
                      <Icon name="plus" cls="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                  <p class="mt-2 text-[11px] text-zinc-600">Use the × on a course below to remove it from {s.label}.</p>
                </div>
              {/if}
              <div class="space-y-2">
                {#each s.list as c (c.id)}
                  <CourseCard
                    {...cardProps(c)}
                    onUnassignSemester={editingSemester === s.label ? () => removeFromSemester(c) : null}
                  />
                {/each}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <!-- All Courses (study plan) — collapsed by default, click the header to expand -->
    <section>
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <button
          type="button"
          class="flex items-center gap-2 cursor-pointer group"
          aria-expanded={roadmapOpen}
          onclick={() => (roadmapOpen = !roadmapOpen)}
        >
          <span class="text-xs font-semibold uppercase tracking-wide text-zinc-500 group-hover:text-zinc-300 transition-colors">
            All Courses <span class="text-zinc-600 normal-case">({roadmapCourses.length})</span>
          </span>
          <span class="text-[11px] text-zinc-600">{roadmap?.program || ''}</span>
          <Icon name="chevronRight" cls="w-3.5 h-3.5 text-zinc-600 shrink-0 transition-transform {roadmapOpen && 'rotate-90'}" />
        </button>
        {#if roadmapOpen}
          <div class="ml-auto flex rounded-lg overflow-hidden ring-1 ring-zinc-800">
            <button
              type="button"
              class="px-3 py-1 text-xs cursor-pointer transition-colors {roadmapSort === 'groups'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-300'}"
              onclick={() => (roadmapSort = 'groups')}
            >
              Module groups
            </button>
            <button
              type="button"
              class="px-3 py-1 text-xs cursor-pointer transition-colors {roadmapSort === 'semesters'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-300'}"
              onclick={() => (roadmapSort = 'semesters')}
            >
              Semester
            </button>
          </div>
        {/if}
      </div>

      {#if roadmapOpen}
        {#if roadmapSort === 'groups'}
          <div class="space-y-5">
            {#each roadmapGroups as g (g.name)}
              <div>
                <div class="flex items-center gap-2 mb-2">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {g.color}"></span>
                  <span class="text-xs font-semibold text-zinc-300">{g.name}</span>
                  <span class="text-[11px] text-zinc-600 truncate">{g.requirement}</span>
                </div>
                <div class="space-y-2">
                  {#each g.list as c (c.id)}
                    <CourseCard {...cardProps(c)} />
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        {:else}
          <div class="space-y-5">
            {#each roadmapSemesters as s (s.label)}
              <div>
                <p class="text-[11px] text-zinc-500 mb-2">{s.label} · {s.list.length}</p>
                <div class="space-y-2">
                  {#each s.list as c (c.id)}
                    <CourseCard {...cardProps(c)} />
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        {/if}
      {/if}
    </section>
  {:else}
    <!-- Overview -->
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div class="card p-5">
        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            class="flex items-center gap-1 text-sm font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer"
            aria-label="Open course list"
            onclick={() => (view = 'courses')}
          >
            Courses
            <Icon name="chevronRight" cls="w-3.5 h-3.5 text-zinc-600" />
          </button>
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
        <h2 class="text-sm font-semibold text-zinc-200">ECTS</h2>
        <div class="mt-4">
          <div class="text-5xl font-semibold text-zinc-100 leading-none tabular-nums">{summary?.ects ?? 0}</div>
          <p class="mt-3 text-sm text-zinc-400 tabular-nums">
            {summary?.ects ?? 0} <span class="text-zinc-600">/</span> {roadmap?.ectsRequired ?? 180} ECTS
          </p>
          <p class="text-[11px] text-zinc-600">minimum required for the degree</p>
          <div class="mt-3 h-2 rounded-full overflow-hidden bg-zinc-800/60">
            <div
              class="h-full rounded-full bg-sky-400"
              style="width: {Math.min(1, (summary?.ects ?? 0) / (roadmap?.ectsRequired ?? 180)) * 100}%"
            />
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
                <span class="text-zinc-500">{s.total} courses · <span class="text-sky-300">{s.ects ?? 0} ECTS</span></span>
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

      <div class="card p-5 lg:col-span-3">
        <div class="flex flex-col md:flex-row gap-6">
          <div class="md:w-52 shrink-0">
            <h2 class="text-sm font-semibold text-zinc-200">Grades</h2>
            <div class="mt-3">
              <div class="text-5xl font-semibold text-zinc-100 leading-none tabular-nums">
                {summary?.gradeAvg != null ? summary.gradeAvg.toFixed(2) : '–'}
              </div>
              <p class="mt-3 text-sm text-zinc-400 tabular-nums">
                {#if summary?.gradedCount}
                  average of {summary.gradedCount} graded course{summary.gradedCount === 1 ? '' : 's'}
                {:else}
                  no grades yet
                {/if}
              </p>
              <p class="text-[11px] text-zinc-600">FHNW scale · 6 = best</p>
            </div>
          </div>
          <div class="flex-1 min-w-0">
            {#if gradedCourses.length}
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-1.5">
                {#each gradedCourses as c (c.id)}
                  <div class="flex items-baseline justify-between gap-2 text-sm">
                    <span class="text-zinc-300 truncate" title={c.name}>{c.name}</span>
                    <span class="font-medium text-zinc-100 tabular-nums shrink-0">{c.grade}</span>
                  </div>
                {/each}
              </div>
            {:else}
              <p class="text-zinc-600 text-sm py-2">No grades yet — open a course and enter its grade.</p>
            {/if}
          </div>
        </div>
      </div>

      <div class="card p-5 lg:col-span-3">
        <div class="flex items-baseline gap-2">
          <h2 class="text-sm font-semibold text-zinc-200">Module groups</h2>
          <span class="text-[11px] text-zinc-500">passed CP per group</span>
        </div>
        <div class="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5">
          {#each groupProgress as g (g.name)}
            <div class="flex items-center gap-2.5">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {g.color}"></span>
              <span class="text-xs text-zinc-300 flex-1 min-w-0 truncate" title={g.name}>{g.name}</span>
              <div class="w-24 h-1.5 rounded-full overflow-hidden bg-zinc-800/60 shrink-0">
                <div
                  class="h-full rounded-full"
                  style="width: {Math.min(1, g.passedCp / g.req) * 100}%; background: {g.color}"
                  title="{g.passedCp} of {g.req} {g.unit === 'modules' ? 'modules' : 'CP'} required"
                />
              </div>
              <span class="text-[11px] text-zinc-400 tabular-nums shrink-0 w-9 text-right">{g.passedCp}/{g.req}</span>
            </div>
          {:else}
            <p class="text-zinc-600 text-sm py-2">No module groups yet.</p>
          {/each}
        </div>
      </div>
    </div>
  {/if}
</div>
