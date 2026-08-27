<script>
  let { prefs, meta, section = 'all' } = $props();

  const show = (s) => section === 'all' || section === s;
  const cap = (s) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  function toggle(arr, v) {
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1);
    else arr.push(v);
  }

  let newNever = $state('');
  let newPantry = $state('');
  function addTag(list, value) {
    const t = value.trim().toLowerCase();
    if (t && !list.includes(t)) list.push(t);
  }

  const GOAL_LABELS = { lose: 'Lose weight', maintain: 'Maintain', gain: 'Gain muscle', general: 'Just eating well' };
</script>

<div class="space-y-6">
  {#if show('body')}
    <div>
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Health goal</h3>
      <div class="grid grid-cols-2 gap-2">
        {#each meta.health_goals as g (g)}
          <button
            type="button"
            class="card px-3 py-2.5 text-sm cursor-pointer transition-all text-left
              {prefs.health_goal === g ? '!ring-emerald-500/60 !bg-emerald-500/10 text-emerald-300' : 'text-zinc-300 hover:!ring-zinc-600'}"
            onclick={() => (prefs.health_goal = g)}
          >
            {GOAL_LABELS[g] || g}
          </button>
        {/each}
      </div>
    </div>
    <div>
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">About you</h3>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <label class="text-xs text-zinc-400">
          Sex
          <select class="input mt-1" bind:value={prefs.sex}>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </label>
        <label class="text-xs text-zinc-400">
          Age
          <input type="number" min="10" max="100" class="input mt-1" bind:value={prefs.age} />
        </label>
        <label class="text-xs text-zinc-400">
          Weight (kg)
          <input type="number" min="30" max="300" class="input mt-1" bind:value={prefs.weight} />
        </label>
        <label class="text-xs text-zinc-400">
          Height (cm)
          <input type="number" min="120" max="230" class="input mt-1" bind:value={prefs.height} />
        </label>
        <label class="text-xs text-zinc-400 col-span-2 sm:col-span-1">
          Activity
          <select class="input mt-1" bind:value={prefs.activity}>
            {#each meta.activity_levels as a (a)}
              <option value={a}>{cap(a)}</option>
            {/each}
          </select>
        </label>
      </div>
    </div>
  {/if}

  {#if show('meals')}
    <div>
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Meals you eat</h3>
      <div class="flex flex-wrap gap-2">
        {#each ['breakfast', 'lunch', 'dinner'] as m (m)}
          <button
            type="button"
            class="px-3 py-1.5 rounded-full text-sm ring-1 cursor-pointer transition-colors
              {prefs.meal_types.includes(m) ? 'bg-emerald-500/15 ring-emerald-500/60 text-emerald-300' : 'ring-zinc-700 text-zinc-400 hover:ring-zinc-500'}"
            onclick={() => toggle(prefs.meal_types, m)}
          >
            {cap(m)}
          </button>
        {/each}
        <button
          type="button"
          class="px-3 py-1.5 rounded-full text-sm ring-1 cursor-pointer transition-colors
            {prefs.snacks ? 'bg-emerald-500/15 ring-emerald-500/60 text-emerald-300' : 'ring-zinc-700 text-zinc-400 hover:ring-zinc-500'}"
          onclick={() => (prefs.snacks = !prefs.snacks)}
        >
          Snacks
        </button>
      </div>
    </div>
    <div class="grid grid-cols-2 gap-2">
      <label class="text-xs text-zinc-400">
        Diet
        <select class="input mt-1" bind:value={prefs.diet}>
          {#each meta.diets as d (d)}
            <option value={d}>{cap(d)}</option>
          {/each}
        </select>
      </label>
      <label class="text-xs text-zinc-400">
        Max cook time
        <select class="input mt-1" bind:value={prefs.max_minutes}>
          <option value={20}>≤ 20 min</option>
          <option value={45}>≤ 45 min</option>
          <option value={0}>No limit</option>
        </select>
      </label>
    </div>
  {/if}

  {#if show('restrictions')}
    <div>
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Allergies</h3>
      <div class="flex flex-wrap gap-2">
        {#each meta.allergens as a (a)}
          <button
            type="button"
            class="px-3 py-1.5 rounded-full text-sm ring-1 cursor-pointer transition-colors
              {prefs.allergies.includes(a) ? 'bg-rose-500/15 ring-rose-500/60 text-rose-300' : 'ring-zinc-700 text-zinc-400 hover:ring-zinc-500'}"
            onclick={() => toggle(prefs.allergies, a)}
          >
            {cap(a)}
          </button>
        {/each}
      </div>
    </div>
    <div>
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Never cook these</h3>
      <div class="flex flex-wrap gap-2 mb-2">
        {#each prefs.never as t (t)}
          <span class="px-2.5 py-1 rounded-full text-xs bg-zinc-800 text-zinc-300 ring-1 ring-zinc-700">
            {t}
            <button type="button" class="ml-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer" onclick={() => toggle(prefs.never, t)}>×</button>
          </span>
        {:else}
          <p class="text-xs text-zinc-600">Nothing yet — e.g. mushrooms, cilantro…</p>
        {/each}
      </div>
      <div class="flex gap-2">
        <input
          class="input flex-1"
          placeholder="Add and press Enter"
          bind:value={newNever}
          onkeydown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addTag(prefs.never, newNever);
              newNever = '';
            }
          }}
        />
        <button
          type="button"
          class="btn"
          onclick={() => {
            addTag(prefs.never, newNever);
            newNever = '';
          }}
        >
          Add
        </button>
      </div>
    </div>
  {/if}

  {#if show('tastes')}
    <div>
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Favorite cuisines</h3>
      <div class="flex flex-wrap gap-2">
        {#each meta.cuisines as c (c.id)}
          <button
            type="button"
            class="px-3 py-1.5 rounded-full text-sm ring-1 cursor-pointer transition-colors
              {prefs.favorite_cuisines.includes(c.id) ? 'bg-emerald-500/15 ring-emerald-500/60 text-emerald-300' : 'ring-zinc-700 text-zinc-400 hover:ring-zinc-500'}"
            onclick={() => toggle(prefs.favorite_cuisines, c.id)}
          >
            {c.label}
          </button>
        {/each}
      </div>
    </div>
    <label class="flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
      <input type="checkbox" class="accent-emerald-500" bind:checked={prefs.seasonal} />
      Prefer seasonal dishes
    </label>
    <div>
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Pantry staples (skipped in shopping lists)</h3>
      <div class="flex flex-wrap gap-2 mb-2">
        {#each meta.pantry_suggestions as s (s)}
          <button
            type="button"
            class="px-2.5 py-1 rounded-full text-xs ring-1 cursor-pointer transition-colors
              {prefs.pantry.includes(s) ? 'bg-emerald-500/15 ring-emerald-500/60 text-emerald-300' : 'ring-zinc-700 text-zinc-400 hover:ring-zinc-500'}"
            onclick={() => toggle(prefs.pantry, s)}
          >
            {s}
          </button>
        {/each}
        {#each prefs.pantry.filter((p) => !meta.pantry_suggestions.includes(p)) as p (p)}
          <span class="px-2.5 py-1 rounded-full text-xs bg-zinc-800 text-zinc-300 ring-1 ring-zinc-700">
            {p}
            <button type="button" class="ml-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer" onclick={() => toggle(prefs.pantry, p)}>×</button>
          </span>
        {/each}
      </div>
      <div class="flex gap-2">
        <input
          class="input flex-1"
          placeholder="Custom staple (e.g. rice) — press Enter"
          bind:value={newPantry}
          onkeydown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addTag(prefs.pantry, newPantry);
              newPantry = '';
            }
          }}
        />
        <button
          type="button"
          class="btn"
          onclick={() => {
            addTag(prefs.pantry, newPantry);
            newPantry = '';
          }}
        >
          Add
        </button>
      </div>
    </div>
    <div class="flex items-center gap-3">
      <label class="flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
        <input type="checkbox" class="accent-emerald-500" bind:checked={prefs.mealprep} />
        I meal-prep
      </label>
      {#if prefs.mealprep}
        <label class="text-xs text-zinc-400 flex items-center gap-2">
          for
          <select class="input w-14" bind:value={prefs.mealprep_days}>
            {#each [1, 2, 3, 4, 5, 6, 7] as d (d)}
              <option value={d}>{d}</option>
            {/each}
          </select>
          days
        </label>
      {/if}
    </div>
  {/if}
</div>
