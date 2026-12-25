<script>
  import { loc, tr } from '../i18n/index.js';
  import { onRefresh } from '../lib/refresh.js';
  import { toast, deferred } from '../lib/toast.svelte.js';
  import { registerShortcut } from '../lib/shortcuts.js';
  import { confirmDialog, promptDialog } from '../lib/dialog.svelte.js';
  import Icon from '../components/Icon.svelte';
  import CourseCard from '../components/CourseCard.svelte';
  import StudyPlanner from '../components/StudyPlanner.svelte';
  import { api } from '../lib/api.js';
  import { DEFAULT_SCHEME, termKey, termLabel, passes, inGroup as countsToward, hasGroupTag } from '../lib/terms.js';
  import StudySettings from '../components/StudySettings.svelte';
  import StudySetup from '../components/StudySetup.svelte';
  import StudyTimetable from '../components/StudyTimetable.svelte';
  import EmptyState from '../components/EmptyState.svelte';
  import Modal from '../components/Modal.svelte';
  import StudyBriefing from '../components/StudyBriefing.svelte';
  import { todayIso } from '../lib/util.js';

  const today = todayIso();
  let summary = $state(null);
  let courses = $state([]);
  let items = $state([]);
  let roadmap = $state(null);
  let settingsOpen = $state(false);
  let changingSetup = $state(false);
  // Setup level: 'track' | 'degree' | 'plan', null = not set up yet (chooser).
  const level = $derived(!roadmap || roadmap.level === undefined ? 'plan' : roadmap.level); // undefined = answer cached by an older version
  // How the program counts (terms, grading scale, credit unit, default credits).
  const scheme = $derived(roadmap?.scheme || DEFAULT_SCHEME);
  const unit = $derived(scheme.creditUnit);
  const dc = $derived(scheme.defaultCredits);
  const scale = $derived(scheme.grading);
  const validGrade = (g) => !Number.isNaN(g) && g >= scale.min && g <= scale.max;
  let loading = $state(true);
  let syncing = $state(false);
  let syncInfo = $state(null);

  let newItems = $state({}); // courseId -> { title, kind, due }
  let expandedId = $state(null);
  let editingSemester = $state(null); // semester label whose editor is open
  let addCourseId = $state(''); // catalog course picked to add to the open semester
  let view = $state('overview'); // 'overview' | 'courses' | 'grades' | 'planner'
  let roadmapOpen = $state(false); // "All Courses" section collapsed by default
  let roadmapSort = $state('groups'); // 'groups' | 'semesters'
  let mySort = $state('semesters'); // 'groups' | 'semesters'

  const STATUS_META = [
    { v: 'passed', label: tr('Passed'), color: '#10b981' },
    { v: 'failed', label: tr('Failed'), color: '#ef4444' },
    { v: 'ungraded', label: tr('Grade missing'), color: '#f59e0b' },
    { v: 'active', label: tr('Active'), color: '#6366f1' },
  ];

  // Only the first load shows "Loading…". Reloads after a save keep the page
  // on screen, so it doesn't jump back to the top after every input.
  let loadedOnce = false;
  async function load() {
    if (!loadedOnce) loading = true;
    try {
      try {
        syncInfo = await api.post('/api/study/courses/sync');
        // Courses follow the study calendar: say when some from another calendar went.
        if (syncInfo?.removed) toast(tr('Courses removed because their calendar isn\'t marked for Study any more: {removed}', { removed: syncInfo.removed }));
      } catch {
        syncInfo = null; // offline/course-catalog unreachable — load from cache anyway
      }
      await fetchAll();
    } finally {
      loading = false;
      loadedOnce = true;
    }
  }
  async function fetchAll() {
    [summary, courses, items, roadmap] = await Promise.all([
      api.get('/api/study/summary'),
      api.get('/api/study/courses'),
      api.get('/api/study/items'),
      api.get('/api/study/roadmap'),
    ]);
    items = items.filter((i) => !removedItems.has(i.id));
  }
  load();
  $effect(() => onRefresh(fetchAll));

  // "How Study works": opens by itself the first time Study is opened on this
  // device (after the setup, not on top of it), and from the ? button next to
  // the settings.
  const BRIEFING_KEY = 'daydeck.study.briefingSeen';
  let briefingOpen = $state((() => {
    try {
      return localStorage.getItem(BRIEFING_KEY) !== '1';
    } catch {
      return false;
    }
  })());
  function closeBriefing() {
    briefingOpen = false;
    try {
      localStorage.setItem(BRIEFING_KEY, '1');
    } catch {
      /* ignore */
    }
  }

  // No calendar is marked for Study yet: pick or add the university timetable
  // right here (StudyTimetable — the same "Study" switch as in Calendar
  // accounts). Hidden by "I'll add courses by hand" (per device).
  const NO_IMPORT_KEY = 'daydeck.study.noCalendarImport';
  let pickHidden = $state((() => {
    try {
      return localStorage.getItem(NO_IMPORT_KEY) === '1';
    } catch {
      return false;
    }
  })());
  const needsStudyCalendar = $derived(!loading && !!level && !syncInfo?.calendar && !pickHidden);
  function hidePick() {
    pickHidden = true;
    try {
      localStorage.setItem(NO_IMPORT_KEY, '1');
    } catch {
      /* ignore */
    }
  }

  async function syncCourses() {
    syncing = true;
    try {
      await load();
    } finally {
      syncing = false;
    }
  }

  const myCourses = $derived(courses.filter((c) => c.source !== 'roadmap'));

  // A course of a semester that's over and still "active" was taken, but its
  // grade is missing: entering one settles it as passed or failed.
  const currentKey = $derived(semesterKey(summary?.currentSemester));
  const isPastSemester = (label) => !!label && semesterKey(label) < currentKey;
  const needsGrade = (c) => c.source !== 'roadmap' && c.status === 'active' && isPastSemester(c.semester);

  // ---- add a course by hand (also the empty states' main action) ----------------
  let newCourse = $state(null); // { name, semester } while the form is open
  let addingCourse = $state(false);
  // semester: prefilled (an empty past semester's "Add a course"); else the current one.
  function openAddCourse(semester) {
    view = 'courses';
    newCourse = { name: '', semester: typeof semester === 'string' ? semester : summary?.currentSemester || '' };
    setTimeout(() => document.getElementById('new-course-name')?.focus(), 0);
  }
  async function addOwnCourse() {
    const name = newCourse?.name.trim();
    if (!name) return;
    addingCourse = true;
    try {
      await api.post('/api/study/courses', { name, semester: newCourse.semester.trim() });
      newCourse = null;
      await load();
    } finally {
      addingCourse = false;
    }
  }

  // ---- overview data --------------------------------------------------------------
  const courseById = $derived(new Map(courses.map((c) => [c.id, c])));
  const KIND_LABEL = { task: tr('Task'), deadline: tr('Deadline'), exam: tr('Exam') };
  const KIND_CLS = {
    task: 'text-zinc-400 bg-zinc-800',
    deadline: 'text-rose-300 bg-rose-500/10',
    exam: 'text-amber-300 bg-amber-500/10',
  };
  // Open items with a date: overdue first, then the next ones.
  const comingUp = $derived(
    items
      .filter((i) => !i.done && i.due)
      .sort((a, b) => a.due.localeCompare(b.due))
      .slice(0, 8)
  );
  const undated = $derived(items.filter((i) => !i.done && !i.due).length);
  function dueLabel(due) {
    const day = due.slice(0, 10);
    const diff = Math.round((new Date(`${day}T12:00`) - new Date(`${today}T12:00`)) / 864e5);
    const time = due.length > 10 ? `, ${due.slice(11, 16)}` : '';
    if (diff < 0) return diff === -1 ? tr('1 day overdue') : tr('{n} days overdue', { n: -diff });
    if (diff === 0) return `${tr('Today')}${time}`;
    if (diff === 1) return `${tr('Tomorrow')}${time}`;
    if (diff < 7) return `${new Date(`${day}T12:00`).toLocaleDateString(loc, { weekday: 'long' })}${time}`;
    return `${new Date(`${day}T12:00`).toLocaleDateString(loc, { day: 'numeric', month: 'short' })}${time}`;
  }
  const isOverdue = (due) => due.slice(0, 10) < today;

  // Courses of the current semester (what you're taking now).
  const thisSemester = $derived(
    myCourses.filter((c) => semesterKey(c.semester) === semesterKey(summary?.currentSemester) && c.status === 'active').sort(byName)
  );
  const openCount = (courseId) => items.filter((i) => i.course_id === courseId && !i.done).length;

  function openCourse(c) {
    view = 'courses';
    mySort = 'semesters';
    expandedId = c.id;
    setTimeout(() => document.getElementById(`course-${c.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  }

  const TABS = [
    { id: 'overview', label: tr('Overview') },
    { id: 'courses', label: tr('Courses') },
    { id: 'grades', label: tr('Grades') },
    { id: 'planner', label: tr('Planner') },
  ];
  const roadmapCourses = $derived(courses.filter((c) => c.source === 'roadmap'));
  // Study-plan parts (All Courses, module groups) only show with a plan.
  const showPlan = $derived(level !== 'track' && ((roadmap?.groups || []).length > 0 || roadmapCourses.length > 0));
  const visibleTabs = $derived(TABS.filter((t) => t.id !== 'planner' || level !== 'track'));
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
        // Dual membership via tags: a module tagged like a group (e.g. QSQ
        // Digitalisierung) counts toward it in addition to its primary group.
        const inGroup = (c) => countsToward(c, g);
        const plan = roadmapCourses.filter(inGroup);
        const planPassedList = plan.filter(
          (c) =>
            c.status === 'passed' ||
            (calByPlan.get(c.id) || []).some((lc) => (inGroup(lc) || hasGroupTag(c, g)) && lc.status === 'passed')
        );
        // Calendar courses assigned to this group that are not folded into a linked
        // plan course of the same group (manual assignment or unlinked) count on
        // their own, so they are no longer ignored by the overview.
        const own = myCourses.filter(
          (c) => c.module_group === g.name && (c.roadmap_course_id == null || planById.get(c.roadmap_course_id)?.module_group !== g.name)
        );
        const ownPassedList = own.filter((c) => c.status === 'passed');
        const total = plan.length + own.length;
        // Credits count each module's real ECTS (e.g. 6 for the Projektarbeit);
        // groups measured in modules count modules.
        const credits = (c) => (g.unit === 'modules' ? 1 : (c.ects ?? dc));
        const passedCp = [...planPassedList, ...ownPassedList].reduce((sum, c) => sum + credits(c), 0);
        const req = g.required || [...plan, ...own].reduce((sum, c) => sum + credits(c), 0);
        return { ...g, total, req, passedCp };
      })
      .filter((g) => g.total > 0);
  });
  // Groups that count modules (Assessment, Pflicht, QSQ) get their own bars below the credit groups.
  const requiredModules = $derived(groupProgress.filter((g) => g.unit === 'modules'));

  // Chronological sort key: FS yy (Feb–Jul) comes before HS yy (Aug–Jan), so
  // FS 26 < HS 26 < FS 27 < HS 27 < …
  const semesterKey = termKey;

  const byName = (a, b) => a.name.localeCompare(b.name, 'de');
  const bySemThenName = (a, b) => (a.roadmap_sem ?? 99) - (b.roadmap_sem ?? 99) || byName(a, b);

  // Courses with an entered grade, most recent semester first, then by name.
  const gradedCourses = $derived(
    courses.filter((c) => c.grade != null).sort((a, b) => semesterKey(b.semester) - semesterKey(a.semester) || byName(a, b))
  );

  // Grades tab: your courses (plus any graded study-plan module) grouped by
  // semester, most recent first, with an ECTS-weighted average of the passed ones.
  const gradeRows = $derived(
    courses
      .filter((c) => c.source !== 'roadmap' || c.grade != null)
      .sort((a, b) => semesterKey(b.semester) - semesterKey(a.semester) || byName(a, b))
  );
  const gradesBySemester = $derived.by(() => {
    const map = new Map();
    for (const c of gradeRows) {
      const key = semesterKey(c.semester);
      if (!map.has(key)) map.set(key, { key, label: c.semester || tr('No semester'), list: [] });
      map.get(key).list.push(c);
    }
    return [...map.values()].map((g) => {
      const passed = g.list.filter((c) => c.status === 'passed' && c.grade != null);
      const w = passed.reduce((a, c) => a + (c.ects ?? dc), 0);
      return { ...g, avg: w ? passed.reduce((a, c) => a + Number(c.grade) * (c.ects ?? dc), 0) / w : null };
    });
  });
  // "My Courses": calendar courses grouped by semester, most recent first
  // — plus every semester since the start of studies without courses (the
  // summary lists them), so ones the university calendar no longer has show up.
  const mySemesters = $derived.by(() => {
    const map = new Map();
    for (const c of myCourses) {
      const key = semesterKey(c.semester);
      if (!map.has(key)) map.set(key, { key, label: c.semester || tr('No semester'), list: [] });
      map.get(key).list.push(c);
    }
    for (const s of summary?.bySemester || []) {
      if (s.semester && !map.has(s.key)) map.set(s.key, { key: s.key, label: s.semester, list: [] });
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
        .filter((c) => countsToward(c, g))
        .sort(byName);
      if (list.length) out.push({ name: g.name, color: g.color, list });
    }
    const unlinked = myCourses.filter((c) => !c.module_group).sort(byName);
    if (unlinked.length) out.push({ name: tr('No group'), color: '#71717a', list: unlinked });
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
          .filter((c) => countsToward(c, g))
          .sort(bySemThenName),
      }))
      .filter((g) => g.list.length > 0)
  );

  // "All Courses" by suggested semester
  const roadmapSemesters = $derived.by(() => {
    const out = [];
    for (const [n, label] of Object.entries(roadmap?.semesters || {})) {
      const list = roadmapCourses.filter((c) => c.roadmap_sem === Number(n)).sort(byName);
      out.push({ label: tr('Semester {n} · {label}', { n, label }), list });
    }
    out.push({ label: tr('Other modules'), list: roadmapCourses.filter((c) => !c.roadmap_sem).sort(byName) });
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

  // Deleting waits for the notice to go away, so it can be undone.
  const removedItems = new Set();
  function removeItem(i) {
    removedItems.add(i.id);
    items = items.filter((x) => x.id !== i.id);
    const back = () => (removedItems.delete(i.id), fetchAll().catch(() => {}));
    deferred({
      text: tr('Deleted “{title}”', { title: i.title }),
      commit: () =>
        api.del(`/api/study/items/${i.id}`).catch((e) => {
          back(); // still there
          throw e;
        }),
      undo: back,
    });
  }

  // ---- retries (failing puts one into the following semester, see the server) ----
  const retryOfCourse = (c) => (c.retry_of != null ? courses.find((x) => x.id === c.retry_of) || null : null);
  const hasRetry = (c) => courses.some((x) => x.retry_of === c.id);
  // A failed first attempt without a retry can get one ("Add a retry").
  const canRetry = (c) => c.source !== 'roadmap' && c.status === 'failed' && c.retry_of == null && !hasRetry(c);
  // Where a retry can go: the four semesters after the failed attempt.
  function retrySemesters(c) {
    const from = semesterKey(retryOfCourse(c)?.semester || c.semester);
    if (from >= 99998) return [];
    return [1, 2, 3, 4].map((i) => termLabel(scheme.terms, from + i));
  }
  // The planner's modules: the plan's (without a plan: my courses), plus one
  // entry per retry, so a retried module has a tile in both semesters.
  // retryOf = the module it retries; firstFailed = that attempt was failed.
  const plannerCourses = $derived.by(() => {
    const noPlan = level === 'degree' && !roadmapCourses.length;
    const planById = new Map(roadmapCourses.map((c) => [c.id, c]));
    const myById = new Map(myCourses.map((c) => [c.id, c]));
    const out = noPlan ? [] : [...roadmapCourses];
    for (const c of myCourses) {
      const orig = c.retry_of != null ? myById.get(c.retry_of) : null;
      const firstFailed = orig?.status === 'failed';
      if (noPlan) out.push(orig ? { ...c, retryOf: orig.id, firstFailed } : c);
      else if (orig && c.roadmap_course_id && c.roadmap_course_id === orig.roadmap_course_id && planById.has(c.roadmap_course_id)) {
        out.push({ ...planById.get(c.roadmap_course_id), id: c.id, retryOf: c.roadmap_course_id, firstFailed });
      }
    }
    return out;
  });
  async function addRetry(c) {
    await api.post(`/api/study/courses/${c.id}/retry`, {});
    load();
  }
  async function moveRetry(c, semester) {
    await api.patch(`/api/study/courses/${c.id}`, { semester });
    load();
  }
  /** Deleting a course never deletes its tasks and exams. */
  function itemsStay(c) {
    const n = itemsFor(c.id).length;
    if (!n) return '';
    return n === 1 ? ` ${tr('Its task or exam stays in Tasks, without a course.')}` : ` ${tr('Its {n} tasks and exams stay in Tasks, without a course.', { n })}`;
  }

  async function notRetrying(c) {
    const orig = retryOfCourse(c);
    if (!(await confirmDialog({ title: tr('Not retrying?'), message: `${tr('The retry of “{name}” is removed.', { name: c.name })}${orig ? ` ${tr('The failed {semester} attempt stays.', { semester: orig.semester })}` : ''}${itemsStay(c)}`, confirmLabel: tr('Remove retry'), danger: true }))) return;
    await api.del(`/api/study/courses/${c.id}`);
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

  async function setCourseTags(c, tags) {
    await api.patch(`/api/study/courses/${c.id}`, { tags });
    load();
  }

  async function setCourseGrade(c, input) {
    const raw = input.value.trim().replace(',', '.');
    const grade = raw === '' ? null : Number(raw);
    if (grade !== null && !validGrade(grade)) {
      badGrade(input.value);
      input.value = c.grade ?? ''; // the saved one
      return;
    }
    await api.patch(`/api/study/courses/${c.id}`, gradePatch(grade));
    load();
  }

  // A grade settles the course: passed or failed by the program's grading
  // scale (Swiss scale: 4.0 or better passes). Clearing it keeps the status.
  function gradePatch(grade) {
    const patch = { grade };
    if (grade !== null) patch.status = passes(scale, grade) ? 'passed' : 'failed';
    return patch;
  }

  const badGrade = (raw) => toast({ text: tr('“{raw}” isn’t a grade: they go from {min} to {max}', { raw, min: scale.min, max: scale.max }), error: true });

  // Grades tab: save the grade typed into a row (settles the course, see gradePatch).
  async function gradeFromList(c, input) {
    const raw = input.value.trim().replace(',', '.');
    const grade = raw === '' ? null : Number(raw);
    if (grade !== null && !validGrade(grade)) {
      badGrade(input.value);
      input.value = c.grade ?? '';
      return;
    }
    await api.patch(`/api/study/courses/${c.id}`, gradePatch(grade));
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
    if (!(await confirmDialog({ title: tr('Delete this course?'), message: `${c.grade != null ? tr('“{name}” and its grade are deleted.', { name: c.name }) : tr('“{name}” is deleted.', { name: c.name })}${itemsStay(c)}${c.calendar_id ? ` ${tr('It isn’t imported from your timetable again; Study settings can bring it back.')}` : ''}`, confirmLabel: tr('Delete'), danger: true }))) return;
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
      onTags: (tags) => setCourseTags(c, tags),
      needsGrade: needsGrade(c),
      retryOf: retryOfCourse(c),
      retrySemesters: c.retry_of != null ? retrySemesters(c) : [],
      onRetrySemester: (sem) => moveRetry(c, sem),
      onNoRetry: () => notRetrying(c),
      onAddRetry: canRetry(c) ? () => addRetry(c) : null,
      nextSemester: canRetry(c) ? retrySemesters(c)[0] || '' : '',
      grading: scale,
    };
  }

  // N: add a course
  $effect(() => registerShortcut('new', openAddCourse));
</script>

<div>
  <header class="mb-5 flex flex-wrap items-center gap-3">
    <h1 class="mr-auto text-xl font-semibold text-zinc-100">{tr('Study')}</h1>
    <div class="order-last flex w-full rounded-lg bg-zinc-800/70 p-0.5 sm:order-none sm:w-auto" role="tablist" aria-label={tr('Study view')}>
      {#each visibleTabs as t (t.id)}
        <button
          type="button"
          role="tab"
          aria-selected={view === t.id}
          class="tap flex-1 rounded-md px-3 py-1 text-[13px] font-medium transition-colors sm:flex-none {view === t.id ? 'seg-on' : 'text-zinc-400 hover:text-zinc-200'}"
          onclick={() => (view = t.id)}
        >{t.label}</button>
      {/each}
    </div>
    <button class="btn btn-ghost !p-1.5" onclick={() => (briefingOpen = true)} title={tr('How Study works')} aria-label={tr('How Study works')}>
      <Icon name="help" cls="w-4 h-4" />
    </button>
    <button class="btn btn-ghost !p-1.5" onclick={() => (settingsOpen = true)} title={tr('Study settings')} aria-label={tr('Study settings')}>
      <Icon name="gear" cls="w-4 h-4" />
    </button>
    <button class="btn btn-ghost !py-1.5 text-[13px]" onclick={syncCourses} disabled={syncing} title={tr('Import new courses from your university calendar')} aria-label={tr('Sync courses')}>
      <Icon name="routines" cls="w-4 h-4 {syncing ? 'animate-spin' : ''}" /><span class="hidden sm:inline">{syncing ? tr('Syncing…') : tr('Sync courses')}</span>
    </button>
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">{tr('Loading…')}</p>
  {:else if !level || changingSetup}
    <StudySetup
      current={level}
      onDone={() => {
        changingSetup = false;
        load();
      }}
      onCancel={level ? () => (changingSetup = false) : null}
    />
  {:else}
    {#if needsStudyCalendar}
      <section class="card mb-4 border-l-2 border-indigo-500/70 p-4" aria-label={tr('Import your courses')}>
        <h2 class="flex items-center gap-2 text-sm font-semibold text-zinc-100"><Icon name="book" cls="w-4 h-4 shrink-0 text-indigo-300" /> {tr('Get your courses from your timetable')}</h2>
        <p class="mt-1 text-[13px] text-zinc-400">{tr('Study creates a course for each lecture and keeps them up to date.')}</p>
        <div class="mt-3"><StudyTimetable onChange={load} /></div>
        <button type="button" class="btn btn-ghost mt-2 -ml-2 !px-2 text-[13px] text-zinc-400" onclick={hidePick} title={tr('Don\'t ask again on this device')}>{tr('I’ll add courses by hand instead')}</button>
      </section>
    {/if}
  {/if}
  {#if loading || !level || changingSetup}
    <!-- loading / setup: shown above -->
  {:else if view === 'planner' && level !== 'track'}
    <StudyPlanner
      courses={plannerCourses}
      groups={roadmap?.groups || []}
      semesters={roadmap?.plannerSemesters || {}}
      ectsRequired={roadmap?.ectsRequired ?? 180}
      {scheme}
      onBack={() => (view = 'overview')}
      onSemesters={(labels) => (roadmap = { ...roadmap, plannerSemesters: labels })}
    />
  {:else if view === 'grades'}
    <section class="card p-2">
      {#each gradesBySemester as g (g.key)}
        <div class="flex items-baseline justify-between px-3 pb-1 pt-3">
          <h2 class="text-[13px] font-semibold text-zinc-200">{g.label}</h2>
          {#if g.avg != null}<span class="text-xs tabular-nums text-zinc-500">Ø {g.avg.toFixed(2)}</span>{/if}
        </div>
        {#each g.list as c (c.id)}
          <div class="flex items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-zinc-800/40">
            <button type="button" class="flex min-w-0 flex-1 items-center gap-3 py-0.5 text-left" onclick={() => openCourse(c)} title={tr('Open {name}', { name: c.name })}>
              <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {cardColor(c)}"></span>
              <span class="min-w-0 flex-1">
                <span class="flex items-center gap-1.5 truncate text-[13.5px] text-zinc-200">
                  <span class="truncate">{c.name}</span>
                  {#if c.retry_of != null}<span title={tr('Retry of the {semester} attempt', { semester: retryOfCourse(c)?.semester || tr('failed') })}><Icon name="retry" cls="w-3.5 h-3.5 shrink-0 text-zinc-400" /></span>{/if}
                </span>
                <span class="block text-[11.5px] tabular-nums {c.status === 'failed' ? 'text-rose-300/80' : c.status === 'passed' ? 'text-emerald-300/70' : needsGrade(c) ? 'text-amber-300/80' : 'text-zinc-500'}">
                  {c.status === 'failed' ? tr('Failed') : c.status === 'passed' ? tr('Passed') : needsGrade(c) ? tr('Add your grade') : tr('Active')} · {c.ects ?? dc} {unit}
                </span>
              </span>
            </button>
            <input
              type="text"
              inputmode="decimal"
              enterkeyhint="done"
              autocomplete="off"
              class="input !w-[4.25rem] shrink-0 !px-2 !py-1 text-right text-[14px] font-semibold tabular-nums {c.status === 'failed' ? '!text-rose-300' : ''}"
              value={c.grade ?? ''}
              placeholder="–"
              aria-label={tr('Grade for {name} ({min}–{max})', { name: c.name, min: scale.min, max: scale.max })}
              onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onchange={(e) => gradeFromList(c, e.currentTarget)}
            />
          </div>
        {/each}
      {:else}
        <EmptyState
          compact
          icon="study"
          title={tr('No courses yet')}
          text={tr('Grades are entered per course. Add your courses by hand or import them from your university calendar.')}
          action={{ label: tr('Add a course'), onclick: openAddCourse }}
          secondary={{ label: tr('Import from calendar'), onclick: syncCourses }}
        />
      {/each}
    </section>
    {#if gradeRows.length}
      <p class="mt-3 px-1 text-xs text-zinc-500">{tr('{min}–{max} scale, {part} = best, {pass} to pass. Entering a grade on an active course marks it passed or failed. Failed courses don\'t count toward the average.', { min: scale.min, max: scale.max, part: scale.higherIsBetter ? scale.max : scale.min, pass: scale.pass })}</p>
    {/if}
  {:else if view === 'courses'}
      <section class="card mb-6 p-5">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 class="text-[13px] font-semibold text-zinc-200">{tr('By semester')}</h2>
          <span class="flex gap-3 text-xs text-zinc-500">
            {#each STATUS_META as m (m.v)}
              <span class="flex items-center gap-1.5"><span class="h-2 w-2 rounded-full" style="background: {m.color}"></span>{m.label}</span>
            {/each}
          </span>
        </div>
        <div class="mt-4 space-y-3">
          {#each summary?.bySemester || [] as s (s.key)}
            <div>
              <div class="mb-1 flex items-baseline justify-between text-xs">
                <span class="font-medium text-zinc-300">{s.semester || tr('No semester')}</span>
                <span class="tabular-nums text-zinc-500">{s.total === 1 ? tr('1 course') : tr('{total} courses', { total: s.total })} · <span class="text-sky-300">{s.ects ?? 0} {unit}</span></span>
              </div>
              <div class="flex h-2 overflow-hidden rounded-full bg-zinc-800">
                {#each STATUS_META as m (m.v)}
                  {#if s[m.v]}
                    <div class="h-full" style="width: {(s[m.v] / s.total) * 100}%; background: {m.color}" title="{m.label}: {s[m.v]}"></div>
                  {/if}
                {/each}
              </div>
            </div>
          {:else}
            <p class="py-2 text-sm text-zinc-500">{tr('No courses yet.')}</p>
          {/each}
        </div>
      </section>

    <!-- My Courses -->
    <section class="mb-8">
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <h3 class="text-[13px] font-semibold text-zinc-300">
          {tr('My Courses')} <span class="text-zinc-600 normal-case">({myCourses.length})</span>
        </h3>
        <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs ring-1 ring-zinc-800" onclick={openAddCourse}>
          <Icon name="plus" cls="w-3.5 h-3.5" /> {tr('Add course')}
        </button>
        <div class="ml-auto flex rounded-lg overflow-hidden ring-1 ring-zinc-800">
          <button
            type="button"
            class="tap px-3 py-1 text-xs cursor-pointer transition-colors {mySort === 'groups'
              ? 'seg-on'
              : 'text-zinc-500 hover:text-zinc-300'}"
            onclick={() => (mySort = 'groups')}
          >
            {tr('Module groups')}
          </button>
          <button
            type="button"
            class="tap px-3 py-1 text-xs cursor-pointer transition-colors {mySort === 'semesters'
              ? 'seg-on'
              : 'text-zinc-500 hover:text-zinc-300'}"
            onclick={() => (mySort = 'semesters')}
          >
            {tr('Semester')}
          </button>
        </div>
      </div>
      {#if newCourse}
        <form class="card mb-3 flex flex-wrap items-center gap-2 p-3" onsubmit={(e) => { e.preventDefault(); addOwnCourse(); }}>
          <input id="new-course-name" class="input min-w-48 flex-1" placeholder={tr('Course name')} bind:value={newCourse.name} maxlength="120" />
          <input class="input w-32" placeholder={tr('Semester')} bind:value={newCourse.semester} aria-label={tr('Semester (e.g. {currentSemester})', { currentSemester: summary?.currentSemester || 'HS 26' })} maxlength="20" />
          <button class="btn btn-primary text-xs" disabled={addingCourse || !newCourse.name.trim()}>{addingCourse ? tr('Adding…') : tr('Add')}</button>
          <button type="button" class="btn btn-ghost text-xs" onclick={() => (newCourse = null)}>{tr('Cancel')}</button>
        </form>
      {/if}
      {#if myCourses.length === 0}
        <div class="card">
          <EmptyState
            icon="study"
            title={tr('No courses yet')}
            text={syncInfo?.calendar
              ? tr('The “{calendar}” calendar has no course events right now. Add courses by hand, or import them once the semester\'s events are in.', { calendar: syncInfo.calendar })
              : tr('Your courses with their tasks, exams and grades. Add them by hand, or mark your university timetable with “Study” (Calendar → Calendar accounts) and Study picks them up.')}
            action={newCourse ? null : { label: tr('Add a course'), onclick: openAddCourse }}
            secondary={{ label: syncInfo?.calendar ? tr('Import again') : tr('Set up course import'), ...(syncInfo?.calendar ? { onclick: syncCourses } : { href: '#/calendar?accounts=1' }) }}
          />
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
                <p class="text-[11px] text-zinc-500 flex-1">
                  {s.label} · {s.list.length}
                  {#if s.list.some(needsGrade)}<span class="text-amber-300/80"> {tr('· {n} without a grade', { n: s.list.filter(needsGrade).length })}</span>{/if}
                </p>
                <button
                  type="button"
                  class="btn btn-ghost px-1.5 -my-1"
                  aria-label={tr('Edit {label}', { label: s.label })}
                  aria-expanded={editingSemester === s.label}
                  onclick={() => toggleSemesterEdit(s.label)}
                >
                  <Icon name="edit" cls="w-3.5 h-3.5" />
                </button>
              </div>
              {#if editingSemester === s.label}
                <div class="card p-3 mb-2">
                  <div class="flex flex-col sm:flex-row gap-2">
                    <select class="input flex-1 !py-1.5 text-xs" bind:value={addCourseId} aria-label={tr('Course to add')}>
                      <option value="">{tr('Add a course…')}</option>
                      {#each addOptions as c (c.id)}
                        <option value={c.id}>{c.name}</option>
                      {/each}
                    </select>
                    <button
                      class="btn btn-ghost !py-1.5 text-xs shrink-0"
                      onclick={() => addToSemester(s.label)}
                      disabled={!addCourseId}
                    >
                      <Icon name="plus" cls="w-3.5 h-3.5" /> {tr('Add')}
                    </button>
                  </div>
                  <p class="mt-2 text-[11px] text-zinc-600">{tr('Use the × on a course below to remove it from {label}.', { label: s.label })}</p>
                </div>
              {/if}
              <div class="space-y-2">
                {#each s.list as c (c.id)}
                  <CourseCard
                    {...cardProps(c)}
                    onUnassignSemester={editingSemester === s.label ? () => removeFromSemester(c) : null}
                  />
                {:else}
                  <div class="rounded-lg border border-dashed border-zinc-800 px-4 py-3">
                    <p class="text-[13px] text-zinc-400">
                      {#if isPastSemester(s.label)}
                        {tr('No courses in {label}. University calendars often keep only the latest semesters, so add the courses you took then.', { label: s.label })}
                      {:else}
                        {tr('No courses in {label} yet.', { label: s.label })}
                      {/if}
                    </p>
                    <div class="mt-2 flex flex-wrap gap-2">
                      <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs ring-zinc-700!" onclick={() => openAddCourse(s.label)}>
                        <Icon name="plus" cls="w-3.5 h-3.5" /> {tr('Add a course')}
                      </button>
                      {#if showPlan && editingSemester !== s.label}
                        <button type="button" class="btn btn-ghost !px-2 !py-1 text-xs" onclick={() => toggleSemesterEdit(s.label)}>
                          {tr('Pick from your study plan')}
                        </button>
                      {/if}
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    {#if showPlan}
    <!-- All Courses (study plan) — collapsed by default, click the header to expand -->
    <section>
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <button
          type="button"
          class="flex items-center gap-2 cursor-pointer group"
          aria-expanded={roadmapOpen}
          onclick={() => (roadmapOpen = !roadmapOpen)}
        >
          <span class="text-[13px] font-semibold text-zinc-300 group-hover:text-zinc-100 transition-colors">
            {tr('All Courses')} <span class="text-zinc-600 normal-case">({roadmapCourses.length})</span>
          </span>
          <span class="text-[11px] text-zinc-600">{roadmap?.program || ''}</span>
          <Icon name="chevronRight" cls="w-3.5 h-3.5 text-zinc-600 shrink-0 transition-transform {roadmapOpen && 'rotate-90'}" />
        </button>
        {#if roadmapOpen}
          <div class="ml-auto flex rounded-lg overflow-hidden ring-1 ring-zinc-800">
            <button
              type="button"
              class="tap px-3 py-1 text-xs cursor-pointer transition-colors {roadmapSort === 'groups'
                ? 'seg-on'
                : 'text-zinc-500 hover:text-zinc-300'}"
              onclick={() => (roadmapSort = 'groups')}
            >
              {tr('Module groups')}
            </button>
            <button
              type="button"
              class="tap px-3 py-1 text-xs cursor-pointer transition-colors {roadmapSort === 'semesters'
                ? 'seg-on'
                : 'text-zinc-500 hover:text-zinc-300'}"
              onclick={() => (roadmapSort = 'semesters')}
            >
              {tr('Semester')}
            </button>
          </div>
        {/if}
      </div>

      {#if roadmapOpen}
        {#if roadmapSort === 'groups'}
          <div class="space-y-5">
            {#each roadmapGroups as g (g.name)}
              <div>
                <!-- the rule in full (it wraps): it can say which groups the missing credits must come from -->
                <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mb-2">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {g.color}"></span>
                  <span class="text-xs font-semibold text-zinc-300">{g.name}</span>
                  <span class="text-[11px] text-zinc-500 min-w-0">{g.requirement}</span>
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
    {/if}
  {:else}
    <!-- Overview -->
    {@const ectsReq = roadmap?.ectsRequired || null}
    {@const ects = summary?.ects ?? 0}
    <div class="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <div class="card min-w-0 p-4 sm:p-5">
        <p class="truncate text-[13px] text-zinc-400">{tr('Credits')}</p>
        {#if ectsReq}
        <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight sm:text-4xl text-zinc-50">{ects}<span class="text-sm font-normal text-zinc-500 sm:text-lg"> / {ectsReq}<span class="hidden sm:inline">{' '}{unit}</span></span></p>
        <div class="mt-3 h-2 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuenow={ects} aria-valuemin="0" aria-valuemax={ectsReq} aria-label={tr('Credits toward the degree')}>
          <div class="h-full rounded-full bg-sky-400" style="width: {Math.min(100, (ects / ectsReq) * 100)}%"></div>
        </div>
        <p class="mt-2 text-xs text-zinc-500">{tr('{max} {unit} to go', { max: Math.max(0, ectsReq - ects), unit })}</p>
        {:else}
        <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight sm:text-4xl text-zinc-50">{ects}<span class="text-sm font-normal text-zinc-500 sm:text-lg">{' '}{unit}</span></p>
        <p class="mt-3 text-xs text-zinc-500">{tr('from passed courses')}</p>
        {/if}
      </div>
      <div class="card min-w-0 p-4 sm:p-5">
        <p class="truncate text-[13px] text-zinc-400">{tr('Grade average')}</p>
        <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight sm:text-4xl text-zinc-50">{summary?.gradeAvg != null ? summary.gradeAvg.toFixed(2) : '–'}</p>
        <p class="mt-3 text-xs text-zinc-500">
          {summary?.gradedCount ? (summary.gradedCount === 1 ? tr('1 passed course, weighted by {unit}', { unit }) : tr('{gradedCount} passed courses, weighted by {unit}', { gradedCount: summary.gradedCount, unit })) : tr('Enter grades on your passed courses')}
        </p>
      </div>
      <div class="card min-w-0 p-4 sm:p-5">
        <p class="truncate text-[13px] text-zinc-400">{tr('This semester')} <span class="text-zinc-500">· {summary?.currentSemester}</span></p>
        <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight sm:text-4xl text-zinc-50">{thisSemester.length}</p>
        <p class="mt-3 text-xs text-zinc-500">{thisSemester.length === 1 ? tr('active course') : tr('active courses')} · {tr('{passed} passed, {failed} failed in total', { passed: summary?.passed ?? 0, failed: summary?.failed ?? 0 })}</p>
      </div>
      <div class="card min-w-0 p-4 sm:p-5">
        <p class="truncate text-[13px] text-zinc-400">{tr('Due this week')}</p>
        <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight sm:text-4xl {summary?.dueThisWeek ? 'text-amber-300' : 'text-zinc-50'}">{summary?.dueThisWeek ?? 0}</p>
        <p class="mt-3 text-xs text-zinc-500">{summary?.open === 1 ? tr('1 open item in total') : tr('{open} open items in total', { open: summary?.open ?? 0 })}</p>
      </div>
    </div>

    <div class="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section class="card p-2">
        <h2 class="px-3 pb-1 pt-2 text-[13px] font-semibold text-zinc-200">{tr('Coming up')}</h2>
        {#each comingUp as it (it.id)}
          {@const c = courseById.get(it.course_id)}
          <div class="flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-zinc-800/40">
            <button
              type="button"
              class="tap grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full ring-[1.5px] ring-zinc-500 hover:ring-emerald-400"
              aria-label={tr('Mark “{title}” done', { title: it.title })}
              onclick={async () => {
                await api.patch(`/api/study/items/${it.id}`, { done: true });
                load();
              }}
            ></button>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-2">
                <span class="truncate text-[13.5px] text-zinc-100">{it.title}</span>
                <span class="shrink-0 rounded px-1.5 py-px text-[10.5px] font-medium {KIND_CLS[it.kind] || KIND_CLS.task}">{KIND_LABEL[it.kind] || tr('Task')}</span>
              </span>
              {#if c}
                <span class="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
                  <span class="h-2 w-2 shrink-0 rounded-full" style="background: {cardColor(c)}"></span>
                  <span class="truncate">{c.name}</span>
                </span>
              {/if}
            </span>
            <span class="shrink-0 text-right text-xs tabular-nums {isOverdue(it.due) ? 'font-medium text-rose-300' : 'text-zinc-400'}">{dueLabel(it.due)}</span>
          </div>
        {:else}
          <p class="px-3 py-4 text-sm text-zinc-500">{tr('Nothing coming up. Add exams and deadlines on a course or with “Add to Study” on Today.')}</p>
        {/each}
        {#if undated}
          <p class="px-3 pb-2 pt-1 text-xs text-zinc-500">{undated === 1 ? tr('+ 1 open item without a date') : tr('+ {undated} open items without a date', { undated })}</p>
        {/if}
      </section>

      <section class="card p-2">
        <h2 class="px-3 pb-1 pt-2 text-[13px] font-semibold text-zinc-200">{tr('My courses this semester')}</h2>
        {#each thisSemester as c (c.id)}
          {@const n = openCount(c.id)}
          <button type="button" class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-zinc-800/40" onclick={() => openCourse(c)}>
            <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {cardColor(c)}"></span>
            <span class="min-w-0 flex-1 truncate text-[13.5px] text-zinc-200">{c.name}</span>
            {#if n}<span class="shrink-0 text-xs tabular-nums text-zinc-500">{tr('{n} open', { n })}</span>{/if}
            <Icon name="chevronRight" cls="w-4 h-4 shrink-0 text-zinc-600" />
          </button>
        {:else}
          <p class="px-3 py-4 text-sm text-zinc-500">
            {#if syncInfo?.calendar}{tr('No active courses this semester yet.')}{:else}{tr('No calendar is marked for course import yet — pick your university timetable in the box above, or in Calendar → Calendar accounts → “Study”.')}{/if}
          </p>
        {/each}
      </section>
    </div>

    {#if showPlan}
    <section class="card mt-4 p-5">
      <div class="flex items-baseline gap-2">
        <h2 class="text-[13px] font-semibold text-zinc-200">{tr('Module groups')}</h2>
        <span class="text-xs text-zinc-500">{tr('credits passed of required')}</span>
      </div>
      <div class="mt-4 grid grid-cols-1 gap-x-10 gap-y-3 md:grid-cols-2">
        {#each groupProgress.filter((g) => g.unit !== 'modules') as g (g.name)}
          {@render groupBar(g)}
        {:else}
          <p class="text-sm text-zinc-500">{tr('No module groups yet.')}</p>
        {/each}
      </div>
      {#if requiredModules.length}
        <!-- Assessment, Pflicht, QSQ …: lists of modules on top of the credit groups -->
        <div class="mt-5 flex items-baseline gap-2 border-t border-zinc-800 pt-4">
          <h3 class="text-[13px] font-semibold text-zinc-200">{tr('Module requirements')}</h3>
          <span class="text-xs text-zinc-500">{tr('modules passed of required')}</span>
        </div>
        <div class="mt-4 grid grid-cols-1 gap-x-10 gap-y-3 md:grid-cols-2">
          {#each requiredModules as g (g.name)}{@render groupBar(g)}{/each}
        </div>
      {/if}
    </section>
    {/if}

  {/if}
</div>

<Modal open={briefingOpen && !loading && !!level} onclose={closeBriefing} title={tr('How Study works')} size="lg">
  <StudyBriefing onDone={closeBriefing} />
</Modal>

<StudySettings
  bind:open={settingsOpen}
  onsaved={load}
  {level}
  onChangeSetup={() => {
    settingsOpen = false;
    changingSetup = true;
  }}
/>

{#snippet groupBar(g)}
  {@const done = g.passedCp >= g.req}
  <div class="flex items-center gap-3">
    <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {g.color}"></span>
    <span class="min-w-0 flex-1 text-[13px] text-zinc-300 {g.unit === 'modules' ? 'break-words' : 'truncate'}" title={g.requirement ? `${g.name}: ${g.requirement}` : g.name}>{g.name}</span>
    <div class="h-1.5 w-20 sm:w-28 shrink-0 overflow-hidden rounded-full bg-zinc-800" title={tr('{passedCp} of {req} {part}', { passedCp: g.passedCp, req: g.req, part: g.unit === 'modules' ? tr('modules') : unit })}>
      <div class="h-full rounded-full" style="width: {Math.min(1, g.passedCp / g.req) * 100}%; background: {g.color}"></div>
    </div>
    <span class="w-10 sm:w-14 shrink-0 text-right text-xs tabular-nums {done ? 'text-emerald-300' : 'text-zinc-400'}">{g.passedCp}/{g.req}</span>
  </div>
{/snippet}
