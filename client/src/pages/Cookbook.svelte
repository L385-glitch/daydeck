<script>
  import Icon from '../components/Icon.svelte';
  import Onboarding from '../components/cookbook/Onboarding.svelte';
  import Preferences from '../components/cookbook/Preferences.svelte';
  import RecipeCard from '../components/cookbook/RecipeCard.svelte';
  import RecipeDetail from '../components/cookbook/RecipeDetail.svelte';
  import RecipeForm from '../components/cookbook/RecipeForm.svelte';
  import CookMode from '../components/cookbook/CookMode.svelte';
  import { api } from '../lib/api.js';

  let prefs = $state(null);
  let targets = $state(null);
  let meta = $state(null);
  let loading = $state(true);
  let loadError = $state('');

  let suggestions = $state([]);
  let recipes = $state([]);

  let search = $state('');
  let category = $state('');
  let diet = $state('');
  let likedOnly = $state(false);

  let selected = $state(null); // recipe shown in detail modal
  let detailServings = $state(2);
  let editing = $state(null); // null | 'new' | recipe
  let cooking = $state(null); // { recipe, servings }
  let showPrefs = $state(false);
  let toast = $state('');
  let toastTimer = $state(null);

  const cap = (s) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const SLOT_ORDER = ['breakfast', 'lunch', 'dinner', 'snack'];

  const DIET_CHAIN = ['vegan', 'vegetarian', 'pescatarian'];
  function dietMatches(r, d) {
    if (d === 'keto') return r.diet.includes('keto');
    if (d === 'omnivore' || d === 'flexitarian') return true;
    const idx = DIET_CHAIN.indexOf(d);
    return r.diet.some((x) => DIET_CHAIN.indexOf(x) <= idx);
  }

  const filtered = $derived(
    recipes.filter((r) => {
      if (category && r.category !== category) return false;
      if (diet && !dietMatches(r, diet)) return false;
      if (likedOnly && !r.liked) return false;
      if (search) {
        const q = search.toLowerCase();
        if (!r.name.toLowerCase().includes(q) && !(r.description || '').toLowerCase().includes(q)) return false;
      }
      return true;
    })
  );

  const bySlot = $derived(
    SLOT_ORDER.map((slot) => ({ slot, items: suggestions.filter((s) => s.slot === slot) })).filter(
      (g) => g.items.length
    )
  );

  function showToast(msg) {
    toast = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = ''), 2500);
  }

  async function loadAll() {
    const [p, recs, sug] = await Promise.all([
      api.get('/api/cookbook/prefs'),
      api.get('/api/cookbook/recipes'),
      api.get('/api/cookbook/suggestions'),
    ]);
    prefs = p.prefs;
    targets = p.targets;
    meta = p.meta;
    recipes = recs;
    suggestions = sug.items;
  }

  // Never let the page hang on "Loading…" forever: if the data doesn't arrive
  // within this window, surface an error with a retry instead.
  const LOAD_TIMEOUT_MS = 10000;
  function withTimeout(promise, ms, message) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(message)), ms);
      promise.then(
        (v) => {
          clearTimeout(t);
          resolve(v);
        },
        (e) => {
          clearTimeout(t);
          reject(e);
        },
      );
    });
  }

  async function init() {
    loading = true;
    loadError = '';
    try {
      await withTimeout(loadAll(), LOAD_TIMEOUT_MS, 'The cookbook took too long to load');
    } catch (e) {
      loadError = e.message || 'Could not load the cookbook';
    } finally {
      loading = false;
    }
  }
  init();

  async function resetOnboarding() {
    try {
      await api.del('/api/cookbook/prefs');
      showPrefs = false;
      await init();
    } catch (e) {
      showToast(e.message);
    }
  }

  async function likeToggle(recipe) {
    const nowLiked = !recipe.liked;
    recipe.liked = nowLiked;
    const inSug = suggestions.find((s) => s.recipe.id === recipe.id);
    if (inSug) inSug.liked = nowLiked;
    try {
      if (nowLiked) await api.post(`/api/cookbook/recipes/${recipe.id}/like`);
      else await api.del(`/api/cookbook/recipes/${recipe.id}/like`);
    } catch (e) {
      recipe.liked = !nowLiked;
      if (inSug) inSug.liked = !nowLiked;
    }
  }

  async function addToShopping(recipe, servings) {
    try {
      const res = await api.post('/api/cookbook/shopping', {
        items: [{ recipe_id: recipe.id, servings: servings || recipe.servings }],
      });
      showToast(res.added ? `Added ${res.added} items to shopping list` : 'All ingredients already on the list');
    } catch (e) {
      showToast(e.message);
    }
  }

  function openDetail(recipe) {
    selected = recipe;
    detailServings = recipe.servings;
  }

  async function shuffle() {
    const sug = await api.get('/api/cookbook/suggestions?shuffle=1');
    suggestions = sug.items;
  }

  function startCook(recipe, servings) {
    cooking = { recipe, servings: servings || recipe.servings };
  }

  function cookDone(logIt) {
    cooking = null;
    if (logIt) {
      selected = null;
      loadAll();
      showToast('Nice cooking! Logged to your cookbook.');
    }
  }

  function saveRecipe(saved) {
    editing = null;
    if (selected && saved.id === selected.id) selected = saved;
    api.get('/api/cookbook/recipes').then((r) => (recipes = r));
  }

  async function deleteRecipe(recipe) {
    if (!confirm(`Delete "${recipe.name}"?`)) return;
    await api.del(`/api/cookbook/recipes/${recipe.id}`);
    selected = null;
    api.get('/api/cookbook/recipes').then((r) => (recipes = r));
  }
</script>

{#if loading}
  <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
{:else if loadError}
  <div class="py-10 text-center">
    <p class="text-sm text-red-600 mb-4">{loadError}</p>
    <button class="btn btn-primary" onclick={init}>Try again</button>
  </div>
{:else if !prefs}
  <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
{:else if !prefs.onboarded}
  <Onboarding {prefs} {meta} onDone={init} />
{:else}
  <div class="max-w-4xl">
    <header class="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold text-zinc-100">Cookbook</h1>
        <p class="mt-1 text-sm text-zinc-500">
          {#if targets?.kcal}
            Targets: <span class="text-zinc-300">{targets.kcal} kcal</span> ·
            <span class="text-zinc-300">{targets.protein} g protein</span>
          {:else}
            Personal suggestions, your way.
          {/if}
        </p>
      </div>
      <div class="flex gap-2">
        <button class="btn" onclick={() => (showPrefs = true)}>
          <Icon name="gear" cls="w-4 h-4" />
          Preferences
        </button>
        <button class="btn btn-primary" onclick={() => (editing = 'new')}>
          <Icon name="plus" cls="w-4 h-4" />
          New recipe
        </button>
      </div>
    </header>

    <section class="mb-8">
      <div class="flex items-center justify-between mb-3">
        <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Today's suggestions</h2>
        <button class="btn text-xs" onclick={shuffle}>↻ Shuffle</button>
      </div>
      <div class="space-y-4">
        {#each bySlot as g (g.slot)}
          <div>
            <h3 class="text-xs text-zinc-400 mb-2">{cap(g.slot)}</h3>
            <div class="grid sm:grid-cols-2 gap-3">
              {#each g.items as s (s.recipe.id)}
                <RecipeCard
                  recipe={s.recipe}
                  onDetail={() => openDetail(s.recipe)}
                  onCook={(r) => startCook(r)}
                  onLike={likeToggle}
                  onShop={(r) => addToShopping(r)}
                />
              {/each}
            </div>
          </div>
        {/each}
      </div>
    </section>

    <section>
      <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-3">All recipes ({filtered.length})</h2>
      <div class="card p-3 flex flex-wrap gap-2 mb-4">
        <input class="input flex-1 min-w-40" placeholder="Search recipes…" bind:value={search} />
        <select class="input w-36" bind:value={category}>
          <option value="">All categories</option>
          {#each meta.categories as c (c)}
            <option value={c}>{cap(c)}</option>
          {/each}
        </select>
        <select class="input w-36" bind:value={diet}>
          <option value="">All diets</option>
          {#each meta.diets as d (d)}
            <option value={d}>{cap(d)}</option>
          {/each}
        </select>
        <button
          type="button"
          class="btn {likedOnly ? '!border-rose-500/60 text-rose-300' : ''}"
          aria-pressed={likedOnly}
          onclick={() => (likedOnly = !likedOnly)}
        >
          <Icon name="heart" cls="w-3.5 h-3.5 {likedOnly ? 'fill-rose-400' : ''}" />
          Liked
        </button>
      </div>

      {#if filtered.length}
        <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {#each filtered as r (r.id)}
            <RecipeCard
              recipe={r}
              onDetail={() => openDetail(r)}
              onCook={(rec) => startCook(rec)}
              onLike={likeToggle}
              onShop={(rec) => addToShopping(rec)}
            />
          {/each}
        </div>
      {:else}
        <p class="text-zinc-600 text-sm py-8 text-center">No recipes match these filters.</p>
      {/if}
    </section>
  </div>

  {#if selected}
    <RecipeDetail
      recipe={selected}
      bind:servings={detailServings}
      onCook={(r) => startCook(r, detailServings)}
      onLike={likeToggle}
      onShop={(r, s) => addToShopping(r, s)}
      onEdit={(r) => (editing = r)}
      onDelete={deleteRecipe}
      onClose={() => (selected = null)}
    />
  {/if}

  {#if editing}
    <RecipeForm
      initial={editing === 'new' ? null : editing}
      {meta}
      onSaved={saveRecipe}
      onClose={() => (editing = null)}
    />
  {/if}

  {#if cooking}
    <CookMode recipe={cooking.recipe} servings={cooking.servings} onDone={cookDone} />
  {/if}

  {#if showPrefs}
    <Preferences
      {prefs}
      {meta}
      {targets}
      onClose={() => (showPrefs = false)}
      onReset={resetOnboarding}
      onSaved={(p, t) => {
        prefs = p;
        targets = t;
        showPrefs = false;
        loadAll();
      }}
    />
  {/if}

  {#if toast}
    <div class="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] card px-4 py-2 text-sm text-zinc-200">
      {toast}
    </div>
  {/if}
{/if}
