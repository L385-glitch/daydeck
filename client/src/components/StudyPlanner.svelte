<script>
  import { tr } from '../i18n/index.js';
  import { onRefresh } from '../lib/refresh.js';
  import Icon from './Icon.svelte';
  import { api } from '../lib/api.js';
  import { DEFAULT_SCHEME, termType, offerLabel as offerName, inGroup as countsToward } from '../lib/terms.js';

  // Study planner: N semesters x M slots (6 x 10 by default, both changed with the
  // arrows in the header), Musterstudienplan style. Modules come
  // from the study-plan catalog (roadmap courses); the grid is stored server-side
  // in study_plan_slots and is independent of the "My Courses" schedule.
  let {
    courses = [],
    groups = [],
    semesters = {},
    ectsRequired = 180,
    scheme = DEFAULT_SCHEME,
    onBack,
    onSemesters = () => {}, // (plannerSemesters) after the semester count changed
  } = $props();

  // One row per planner semester of the program; the arrows add or remove the last one.
  const SEMS = $derived(Object.keys(semesters).length || 6);
  const MAX_SEMS = 20;
  let semBusy = $state(false);
  async function setSemCount(n) {
    if (n < 1 || n > MAX_SEMS || n === SEMS || semBusy) return;
    if (n < SEMS && semCount(SEMS) > 0) {
      showHint(tr('{SEMS}. Sem still has modules. Move them out first.', { SEMS }));
      return;
    }
    semBusy = true;
    try {
      const r = await api.put('/api/study/plan/semesters', { count: n });
      onSemesters(r.plannerSemesters);
    } catch (e) {
      showHint(e.message || tr('Couldn\'t change the number of semesters.'));
    } finally {
      semBusy = false;
    }
  }
  // Slots (courses) per semester; some official plans have a semester with 11.
  const MAX_SLOTS = 12;
  let SLOTS = $state(10);
  // Rightmost used slot in any semester: fewer slots than that isn't possible.
  const usedSlots = $derived(Math.max(0, ...Object.keys(placed).filter((k) => placed[k] != null).map((k) => Number(k.split(':')[1]))));
  async function setSlotCount(n) {
    if (n < 1 || n > MAX_SLOTS || n === SLOTS || n < usedSlots || semBusy) return;
    semBusy = true;
    try {
      SLOTS = (await api.put('/api/study/plan/slots', { count: n })).slotsPerSemester;
    } catch (e) {
      showHint(e.message || tr('Couldn\'t change the courses per semester.'));
    } finally {
      semBusy = false;
    }
  }

  let placed = $state({}); // "sem:slot" -> course id
  let selected = $state(null); // tap-to-place: pool course picked by tap
  let filter = $state('');
  let dragOverKey = $state(null);

  // Touch drag (iOS Safari has no HTML5 drag & drop): Pointer Events + a ghost
  // tile. Mouse keeps native DnD; taps (below 10px movement) keep the tap flow.
  let touchDrag = $state(null); // { payload, x, y, label, color }
  let suppressClick = false;
  let dragCourseId = $state(null); // course being dragged (mouse or touch) -> dims incompatible rows
  function startTouchDrag(e, payload, label, color) {
    if (e.pointerType === 'mouse') return;
    dragCourseId = payload.course ?? placed[payload.from] ?? null;
    const startX = e.clientX;
    const startY = e.clientY;
    const cellUnder = (ev) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-slot-key]') ?? null;
    const move = (ev) => {
      if (!touchDrag) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 10) return;
        touchDrag = { payload, x: ev.clientX, y: ev.clientY, label, color };
      }
      touchDrag.x = ev.clientX;
      touchDrag.y = ev.clientY;
      const cell = cellUnder(ev);
      dragOverKey = cell ? cell.dataset.slotKey : null;
    };
    const finish = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', cancel);
      dragCourseId = null;
      if (!touchDrag) return;
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 350);
      if (ev.type !== 'pointercancel') {
        const cell = cellUnder(ev);
        if (cell) {
          const [sem, slot] = cell.dataset.slotKey.split(':').map(Number);
          dropOnSlot(sem, slot, payload);
        } else if (payload.from != null && document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-pool]')) {
          dropOnPool(payload); // dragged back to the pool
        }
      }
      touchDrag = null;
      dragOverKey = null;
      dragCourseId = null;
    };
    const cancel = () => finish({ type: 'pointercancel', clientX: 0, clientY: 0 });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancel);
  }
  let saving = $state(false);
  let saveError = $state(false);

  const key = (sem, slot) => `${sem}:${slot}`;
  const courseById = $derived(new Map(courses.map((c) => [c.id, c])));
  const unit = $derived(scheme.creditUnit);
  // Modules worth twice the default credits (6 ECTS with 3-credit modules)
  // occupy two adjacent planner slots (one wide tile).
  const spanOf = (c) => (c && c.ects === 2 * scheme.defaultCredits ? 2 : 1);
  const ectsOf = (c) => c?.ects || scheme.defaultCredits;
  const groupColor = $derived(Object.fromEntries(groups.map((g) => [g.name, g.color])));
  const colorOf = (c) => groupColor[c.module_group] || c.color || '#6366f1';

  // Semester type of a planner row (HS 25 / WS 25/26 / Fall 25 -> 'HS', FS 26 / SS 26 / Spring 26 -> 'FS').
  const semType = (sem) => termType(semesters[sem]) || 'FS';
  // A module may only be planned in a semester type it is actually offered in
  // (offer: 'HS' | 'FS' | 'BEIDE'; '' = unknown, e.g. calendar courses). A retry
  // fits anywhere: the exam can be retaken in the semester after.
  const offerOk = (c, sem) => c.retryOf != null || !c.offer || c.offer === 'BEIDE' || c.offer === semType(sem);
  const offerLabel = (c) => offerName(scheme.terms, c.offer);

  let hint = $state('');
  let hintTimer = null;
  function showHint(msg) {
    hint = msg;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => (hint = ''), 4000);
  }
  function rejectOffer(cid, sem) {
    const c = courseById.get(cid);
    if (c && !offerOk(c, sem)) {
      showHint(tr('"{name}" is offered in {offerLabel} — doesn\'t fit {sem}. Sem ({semesters}).', { name: c.name, offerLabel: offerLabel(c), sem, semesters: semesters[sem] || '' }));
      return true;
    }
    return false;
  }

  const placedIds = $derived(new Set(Object.values(placed)));
  // A retried module has a tile per attempt, but its credits count once: in the
  // semester of the retry. module id -> its retry, if that is in the grid.
  const placedRetry = $derived(
    new Map(courses.filter((c) => c.retryOf != null && placedIds.has(c.id)).map((c) => [c.retryOf, c]))
  );
  const countedCourses = $derived(
    [...placedIds].filter((id) => !placedRetry.has(id)).map((id) => courseById.get(id)).filter(Boolean)
  );
  // Pool ordering: by module group (plan order, default) or by the semester
  // the module sits in within the Musterstudienplan (unplaced extras last).
  // The pool renders as labelled sections per group/semester.
  let poolSort = $state('group'); // 'group' | 'plan'
  const groupOrder = $derived(Object.fromEntries(groups.map((g, i) => [g.name, i])));
  const groupColorByName = $derived(Object.fromEntries(groups.map((g) => [g.name, g.color])));
  const pool = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    const byName = (a, b) => a.name.localeCompare(b.name, 'de');
    const cmp =
      poolSort === 'group'
        ? (a, b) => (groupOrder[a.module_group] ?? 99) - (groupOrder[b.module_group] ?? 99) || byName(a, b)
        : (a, b) => (a.roadmap_sem ?? 99) - (b.roadmap_sem ?? 99) || byName(a, b);
    return courses
      .filter((c) => !placedIds.has(c.id) && (!q || c.name.toLowerCase().includes(q)))
      .sort(cmp);
  });
  // Consecutive runs of the same group/semester -> labelled sections.
  const poolSections = $derived.by(() => {
    const sections = [];
    for (const c of pool) {
      const secKey = poolSort === 'group' ? c.module_group || tr('No group') : String(c.roadmap_sem ?? 'x');
      const last = sections[sections.length - 1];
      if (last && last.key === secKey) {
        last.items.push(c);
        continue;
      }
      const label =
        poolSort === 'group'
          ? secKey
          : secKey === 'x'
            ? tr('No recommended semester')
            : tr('Semester {secKey} · {semesters}', { secKey, semesters: semesters[Number(secKey)] || '' });
      sections.push({
        key: secKey,
        label,
        color: poolSort === 'group' ? groupColorByName[c.module_group] || '#71717a' : null,
        items: [c],
      });
    }
    return sections;
  });

  const selectedCourse = $derived(selected != null ? courseById.get(selected) : null);
  // Course that drives the "dim incompatible semester rows" affordance.
  const activeCourse = $derived(dragCourseId != null ? (courseById.get(dragCourseId) ?? null) : selectedCourse);

  async function loadPlan() {
    const r = await api.get('/api/study/plan');
    SLOTS = r.slotsPerSemester || 10;
    const next = {};
    for (const s of r.slots) {
      next[key(s.semester, s.slot)] = s.course_id;
      for (let i = 1; i < (s.span || 1); i++) next[key(s.semester, s.slot + i)] = s.course_id;
    }
    placed = next;
  }
  loadPlan();
  $effect(() => onRefresh(() => !saving && !touchDrag && dragCourseId == null && loadPlan()));

  // Persist the whole grid after every change (a few dozen slots — cheap and race-free).
  async function save() {
    saving = true;
    saveError = false;
    try {
      const slots = [];
      for (let sem = 1; sem <= SEMS; sem++) {
        for (let slot = 1; slot <= SLOTS; slot++) {
          const cid = placed[key(sem, slot)];
          if (cid == null) continue;
          if (placed[key(sem, slot - 1)] === cid) continue; // continuation of a wide tile
          slots.push({ semester: sem, slot, course_id: cid });
        }
      }
      await api.put('/api/study/plan', { slots });
    } catch {
      saveError = true;
    } finally {
      saving = false;
    }
  }

  function readPayload(e) {
    try {
      return JSON.parse(e.dataTransfer.getData('text/plain'));
    } catch {
      return null;
    }
  }

  // Drop onto a slot: place a pool course, or move/swap a placed one. 6-ECTS
  // modules need two adjacent free slots; displaced occupants go back to the
  // pool (a wide tile only swaps with a normal one when the source is normal).
  function dropOnSlot(sem, slot, payload) {
    if (!payload) return;
    const cid = payload.course != null ? payload.course : placed[payload.from];
    if (cid == null) return;
    const c = courseById.get(cid);
    const span = spanOf(c);
    const fromKeys =
      payload.from != null
        ? Array.from({ length: spanOf(c) }, (_, i) => {
            const [fsem, fslot] = payload.from.split(':').map(Number);
            return key(fsem, fslot + i);
          })
        : [];
    if (payload.from != null && fromKeys[0] === key(sem, slot)) return; // dropped back in place
    if (rejectOffer(cid, sem)) return;
    if (slot + span - 1 > SLOTS) {
      showHint(tr('"{name}" is {ects} {unit} and needs 2 slots — doesn\'t fit starting at slot {slot}.', { name: c.name, ects: c.ects, unit, slot }));
      return;
    }
    const targetKeys = Array.from({ length: span }, (_, i) => key(sem, slot + i));
    const occupants = [...new Set(targetKeys.map((k) => placed[k]).filter((x) => x != null && x !== cid))];
    const swap =
      payload.from != null && occupants.length === 1 && span === 1 && fromKeys.length === 1 &&
      !rejectOffer(occupants[0], Number(payload.from.split(':')[0]));
    for (const k of targetKeys) delete placed[k];
    for (const k of fromKeys) delete placed[k];
    if (swap) placed[fromKeys[0]] = occupants[0];
    for (const k of targetKeys) placed[k] = cid;
    selected = null;
    save();
  }

  // Remove a course from the grid (anchor + continuations).
  function unplaceKey(k) {
    const cid = placed[k];
    if (cid == null) return;
    const [sem, slot] = k.split(':').map(Number);
    let anchor = slot;
    while (anchor > 1 && placed[key(sem, anchor - 1)] === cid) anchor--;
    const span = spanOf(courseById.get(cid));
    for (let i = 0; i < span; i++) delete placed[key(sem, anchor + i)];
    save();
  }

  // Drop onto the pool area: un-place a dragged slot tile.
  function dropOnPool(payload) {
    if (payload?.from != null && placed[payload.from] != null) unplaceKey(payload.from);
  }

  // Tap fallback (touch): pick a pool module, then tap a slot to place it.
  function tapPool(c) {
    if (suppressClick) return;
    selected = selected === c.id ? null : c.id;
  }

  function tapSlot(sem, slot) {
    if (suppressClick) return;
    if (selected != null) {
      dropOnSlot(sem, slot, { course: selected });
      return;
    }
    if (placed[key(sem, slot)] != null) unplaceKey(key(sem, slot));
  }

  function unplace(k) {
    unplaceKey(k);
  }

  const semCount = (sem) => {
    let n = 0;
    for (let s = 1; s <= SLOTS; s++) if (placed[key(sem, s)] != null) n++;
    return n;
  };
  // ECTS of a semester row: each course counted once (wide tiles = one course),
  // a failed attempt with a retry in the grid not at all.
  const semEcts = (sem) => {
    let sum = 0;
    const seen = new Set();
    for (let s = 1; s <= SLOTS; s++) {
      const cid = placed[key(sem, s)];
      if (cid != null && !seen.has(cid)) {
        seen.add(cid);
        if (!placedRetry.has(cid)) sum += ectsOf(courseById.get(cid));
      }
    }
    return sum;
  };

  // Module-group fulfilment from the planner grid: 3 CP per module (same rule as
  // the rest of the study section); `unit: 'modules'` groups count modules.
  // Dual membership via tags: a module tagged like a group (e.g. QSQ
  // Digitalisierung) counts toward it in addition to its primary module group.
  const groupStats = $derived.by(() => {
    const inGroup = (c, g) => countsToward(c, g);
    return groups.map((g) => {
      const members = countedCourses.filter((c) => inGroup(c, g));
      const n = members.length;
      const cp = g.unit === 'modules' ? n : members.reduce((s, c) => s + ectsOf(c), 0);
      const req = g.required || 1;
      return { ...g, n, cp, req, met: cp >= req };
    });
  });
  const creditStats = $derived(groupStats.filter((g) => g.unit !== 'modules'));
  const moduleStats = $derived(groupStats.filter((g) => g.unit === 'modules'));
  const totalCp = $derived(countedCourses.reduce((s, c) => s + ectsOf(c), 0));
</script>

<div class="flex items-center gap-2 mb-4">
  <button class="btn btn-ghost px-2" aria-label={tr('Back to overview')} onclick={onBack}>
    <Icon name="chevronLeft" cls="w-4 h-4" />
  </button>
  <h2 class="text-sm font-semibold text-zinc-200">{tr('Study planner')}</h2>
  <span class="text-xs text-zinc-400">{countedCourses.length === 1 ? tr('1 module planned') : tr('{n} modules planned', { n: countedCourses.length })}</span>
  {#if saving}
    <span class="text-[11px] text-zinc-600">{tr('Saving…')}</span>
  {:else if saveError}
    <span class="text-[11px] text-rose-400">{tr('Save failed — retry by moving a tile')}</span>
  {/if}
</div>

{#if hint}
  <div class="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">{hint}</div>
{/if}

{#snippet stepper(label, value, o)}
  <div class="flex items-center gap-2">
    <span class="text-[11px] text-zinc-500">{label}</span>
    <div class="flex items-center rounded-md ring-1 ring-zinc-700">
      <button type="button" class="btn btn-ghost !px-1.5 !py-1" aria-label={o.less} title={o.lessTitle} disabled={semBusy || o.noLess} onclick={() => o.set(value - 1)}>
        <Icon name="chevronLeft" cls="w-3.5 h-3.5" />
      </button>
      <span class="w-6 text-center text-xs tabular-nums text-zinc-200" aria-live="polite">{value}</span>
      <button type="button" class="btn btn-ghost !px-1.5 !py-1" aria-label={o.more} title={o.more} disabled={semBusy || o.noMore} onclick={() => o.set(value + 1)}>
        <Icon name="chevronRight" cls="w-3.5 h-3.5" />
      </button>
    </div>
  </div>
{/snippet}

<!-- Module pool: drag a tile into a slot (or tap tile, then tap a slot) -->
<div
  class="card p-3 mb-4"
  data-pool
  ondragover={(e) => e.preventDefault()}
  ondrop={(e) => dropOnPool(readPayload(e))}
>
  <div class="flex flex-wrap items-center gap-2 mb-2">
    <h3 class="text-xs font-semibold uppercase tracking-wide text-zinc-500">
      {tr('Modules')} <span class="text-zinc-600 normal-case">{tr('({n} free)', { n: pool.length })}</span>
    </h3>
    <input
      class="input !py-1.5 text-xs flex-1 min-w-40 max-w-72"
      placeholder={tr('Filter modules…')}
      bind:value={filter}
      aria-label={tr('Filter modules')}
    />
    <select class="input !py-1.5 text-xs" bind:value={poolSort} aria-label={tr('Sort modules')} title={tr('Sort the module list')}>
      <option value="group">{tr('Module group')}</option>
      <option value="plan">{tr('Semester in the plan')}</option>
    </select>
  </div>
  <div class="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto">
    {#each poolSections as sec (sec.key)}
      <div class="w-full flex items-center gap-1.5 mt-2 first:mt-0 pb-0.5 border-b border-zinc-800">
        {#if sec.color}<span class="w-2 h-2 rounded-full shrink-0" style="background: {sec.color}"></span>{/if}
        <span class="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">{sec.label}</span>
        <span class="text-[10px] text-zinc-600">{sec.items.length}</span>
      </div>
      {#each sec.items as c (c.id)}
      <button
        type="button"
        draggable="true"
        class="px-2 py-1 rounded-md text-[10px] leading-tight font-medium text-zinc-900 max-w-40 truncate cursor-grab active:cursor-grabbing transition-shadow touch-none select-none {selected === c.id && 'ring-2 ring-white'}"
        style="background: {colorOf(c)}; -webkit-touch-callout: none"
        title={c.name + (c.offer ? ` (${offerLabel(c)})` : '')}
        aria-pressed={selected === c.id}
        ondragstart={(e) => {
          e.dataTransfer.setData('text/plain', JSON.stringify({ course: c.id }));
          dragCourseId = c.id;
        }}
        ondragend={() => (dragCourseId = null)}
        onpointerdown={(e) => startTouchDrag(e, { course: c.id }, c.name, colorOf(c))}
        onclick={() => tapPool(c)}
      >
        {c.name}
        {#if spanOf(c) === 2}
          <span class="ml-1 text-[9px] font-semibold opacity-60">{tr('{ects} {unit} · 2 Slots', { ects: c.ects, unit })}</span>
        {/if}
        {#if c.offer}
          <span class="ml-1 text-[9px] font-semibold opacity-60">{offerLabel(c)}</span>
        {/if}
        {#if c.retryOf != null}
          <span class="ml-1 text-[9px] font-semibold opacity-60">{tr('Retry')}</span>
        {/if}
      </button>
      {/each}
    {/each}
    {#if !pool.length}
      <p class="text-zinc-600 text-xs py-2">{filter ? tr('All modules placed for this filter.') : tr('All modules placed.')}</p>
    {/if}
  </div>
  <p class="mt-2 text-[11px] text-zinc-600">
    {tr('Drag a module into a slot (works with touch too) — or tap a module, then tap a slot. Tap a placed module to remove it. Modules you\'ve passed and the courses in My Courses are filled in for their semester, so you only plan the semesters ahead.')}
  </p>
</div>

<!-- N semesters x M slots -->
<div class="card p-3 overflow-x-auto">
  <div class="flex flex-wrap items-center gap-x-5 gap-y-2 mb-2">
    {@render stepper(tr('Semesters'), SEMS, {
      less: tr('One semester less'),
      lessTitle: semCount(SEMS) > 0 ? tr('{SEMS}. Sem still has modules', { SEMS }) : tr('One semester less'),
      noLess: SEMS <= 1 || semCount(SEMS) > 0,
      more: tr('One semester more'),
      noMore: SEMS >= MAX_SEMS,
      set: setSemCount,
    })}
    {@render stepper(tr('Max. courses per semester'), SLOTS, {
      less: tr('One course per semester less'),
      lessTitle: usedSlots >= SLOTS ? tr('Slot {SLOTS} still has a module', { SLOTS }) : tr('One course per semester less'),
      noLess: SLOTS <= 1 || usedSlots >= SLOTS,
      more: tr('One course per semester more'),
      noMore: SLOTS >= MAX_SLOTS,
      set: setSlotCount,
    })}
  </div>
  {#each Array(SEMS) as _, si (si)}
    {@const sem = si + 1}
    {@const n = semCount(sem)}
    <!-- whole row dims while dragging/tapping a module that isn't offered in it -->
    <div class="{activeCourse && !offerOk(activeCourse, sem) && 'opacity-40'}">
    <div class="flex items-center gap-2 mt-3 first:mt-0 mb-1.5 min-w-fit">
      <span class="text-xs font-semibold text-zinc-300">{sem}. {tr('Sem')} · {semesters[sem] || ''}</span>
      <span class="text-[11px] text-zinc-600">{n}/{SLOTS} · {semEcts(sem)} {unit}</span>
    </div>
    <div class="grid gap-1.5 mb-1 min-w-fit" style="grid-template-columns: repeat({SLOTS}, minmax(92px, 1fr))">
      {#each Array(SLOTS) as _, sl (sl)}
        {@const slot = sl + 1}
        {@const k = key(sem, slot)}
        {@const cid = placed[k] ?? null}
        {@const c = cid != null ? courseById.get(cid) : null}
        {#if c != null && slot > 1 && placed[key(sem, slot - 1)] === cid}
          <!-- covered by the wide tile to the left -->
        {:else if c}
          <div
            class="relative rounded-md px-1.5 py-1.5 text-[10px] leading-tight font-medium text-zinc-900 min-h-14 cursor-pointer touch-none select-none {dragOverKey === k && 'ring-2 ring-zinc-300'}"
            style="background: {colorOf(c)}; -webkit-touch-callout: none; grid-column: span {spanOf(c)}"
            data-slot-key={k}
            draggable="true"
            title={c.name + (spanOf(c) === 2 ? ` ${tr('({ects} {unit}, 2 slots)', { ects: c.ects, unit })}` : '')}
            ondragstart={(e) => {
              e.dataTransfer.setData('text/plain', JSON.stringify({ from: k }));
              dragCourseId = cid;
            }}
            ondragend={() => (dragCourseId = null)}
            onpointerdown={(e) => startTouchDrag(e, { from: k }, c.name, colorOf(c))}
            ondragover={(e) => {
              e.preventDefault();
              dragOverKey = k;
            }}
            ondragleave={() => (dragOverKey = dragOverKey === k ? null : dragOverKey)}
            ondrop={(e) => {
              e.preventDefault();
              dragOverKey = null;
              dropOnSlot(sem, slot, readPayload(e));
            }}
            onclick={() => tapSlot(sem, slot)}
          >
            <span class="line-clamp-3 pr-3">{c.name}</span>
            {#if c.offer}
              <span class="absolute bottom-0.5 left-1 text-[9px] font-semibold text-zinc-900/50">{offerLabel(c)}</span>
            {/if}
            {#if c.retryOf != null}
              <span class="absolute bottom-0.5 right-1 text-[9px] font-semibold text-zinc-900/50">{tr('Retry')}</span>
            {:else if placedRetry.get(cid)?.firstFailed}
              <span class="absolute bottom-0.5 right-1 text-[9px] font-semibold text-zinc-900/50" title={tr('The {unit} count in the semester of the retry', { unit })}>{tr('Failed')}</span>
            {/if}
            <button
              type="button"
              class="absolute top-0.5 right-0.5 w-4 h-4 grid place-items-center rounded text-zinc-900/60 hover:text-zinc-900 hover:bg-black/10 cursor-pointer"
              aria-label={tr('Remove {name} from {sem}. semester', { name: c.name, sem })}
              onclick={(e) => {
                e.stopPropagation();
                unplace(k);
              }}
            >
              <Icon name="x" cls="w-3 h-3" />
            </button>
          </div>
        {:else}
          <div
            class="rounded-md border border-dashed border-zinc-700/70 min-h-14 cursor-pointer transition-colors {dragOverKey === k && 'border-zinc-400 bg-zinc-800/40'}"
            data-slot-key={k}
            aria-label={tr('Empty slot, {sem}. semester', { sem })}
            ondragover={(e) => {
              e.preventDefault();
              dragOverKey = k;
            }}
            ondragleave={() => (dragOverKey = dragOverKey === k ? null : dragOverKey)}
            ondrop={(e) => {
              e.preventDefault();
              dragOverKey = null;
              dropOnSlot(sem, slot, readPayload(e));
            }}
            onclick={() => tapSlot(sem, slot)}
          ></div>
        {/if}
      {/each}
    </div>
    </div>
  {/each}
</div>

<!-- Module-group fulfilment: does the planned grid cover every group's minimum? -->
<div class="card p-5 mt-5">
  <!-- The planner's main figure: is the whole degree planned? -->
  <p class="flex items-center gap-2 text-sm text-zinc-400">
    <span><span class="text-3xl font-semibold tabular-nums tracking-tight sm:text-4xl {totalCp >= ectsRequired ? 'text-emerald-300' : 'text-zinc-50'}">{totalCp}</span><span class="text-xl tabular-nums text-zinc-400 sm:text-2xl">{` / ${ectsRequired}`}</span>{` ${tr('planned {unit}', { unit })}`}</span>
    {#if totalCp >= ectsRequired}<Icon name="check" cls="w-5 h-5 text-emerald-400" />{/if}
  </p>
  <div class="mb-6 mt-3 h-2 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true">
    <div class="h-full rounded-full {totalCp >= ectsRequired ? 'bg-emerald-400' : 'bg-indigo-400'}" style="width: {Math.min(1, totalCp / (ectsRequired || 1)) * 100}%"></div>
  </div>
  <div class="flex items-baseline gap-2">
    <h2 class="text-sm font-semibold text-zinc-200">{tr('Module groups')}</h2>
    <span class="text-[11px] text-zinc-500">{tr('planned {unit} per group · {n}/{n2} fulfilled', { unit, n: creditStats.filter((g) => g.met).length, n2: creditStats.length })}</span>
  </div>
  <div class="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5">
    {#each creditStats as g (g.name)}{@render bar(g)}{/each}
  </div>
  {#if moduleStats.length}
    <!-- Assessment, Pflicht, QSQ …: lists of modules on top of the credit groups -->
    <div class="mt-5 border-t border-zinc-800 pt-4 flex items-baseline gap-2">
      <h3 class="text-sm font-semibold text-zinc-200">{tr('Module requirements')}</h3>
      <span class="text-[11px] text-zinc-500">{tr('planned modules · {n}/{n2} fulfilled', { n: moduleStats.filter((g) => g.met).length, n2: moduleStats.length })}</span>
    </div>
    <div class="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5">
      {#each moduleStats as g (g.name)}{@render bar(g)}{/each}
    </div>
  {/if}
</div>

{#snippet bar(g)}
  <div class="flex items-center gap-2.5">
    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: {g.color}"></span>
    <span class="text-xs text-zinc-300 flex-1 min-w-0 {g.unit === 'modules' ? 'break-words' : 'truncate'}" title={g.requirement ? `${g.name}: ${g.requirement}` : g.name}>{g.name}</span>
    <div class="w-20 sm:w-24 h-1.5 rounded-full overflow-hidden bg-zinc-800/60 shrink-0">
      <div
        class="h-full rounded-full"
        style="width: {Math.min(1, g.cp / g.req) * 100}%; background: {g.color}"
        title={tr('{cp} of {req} {part} required', { cp: g.cp, req: g.req, part: g.unit === 'modules' ? tr('modules') : unit })}
      ></div>
    </div>
    <span class="text-[11px] tabular-nums shrink-0 w-10 text-right {g.met ? 'text-emerald-300' : 'text-zinc-400'}">
      {g.cp}/{g.req}
    </span>
    {#if g.met}
      <Icon name="check" cls="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    {/if}
  </div>
{/snippet}

<!-- Floating ghost tile that follows the finger during touch drag -->
{#if touchDrag}
  <div
    class="fixed z-50 pointer-events-none rounded-md px-2 py-1.5 text-[10px] leading-tight font-medium text-zinc-900 shadow-2xl max-w-44 truncate"
    style="left: {touchDrag.x}px; top: {touchDrag.y}px; transform: translate(-50%, -130%); background: {touchDrag.color}"
  >
    {touchDrag.label}
  </div>
{/if}
