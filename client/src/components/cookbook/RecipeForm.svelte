<script>
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';

  let { initial, meta, onSaved, onClose } = $props();

  const DIET_OPTIONS = meta.diets.filter((d) => d !== 'omnivore' && d !== 'flexitarian');
  const cap = (s) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const blankIng = () => ({ qty: 1, unit: 'pcs', name: '', optional: false });

  let form = $state(
    initial
      ? {
          name: initial.name,
          emoji: initial.emoji,
          category: initial.category,
          description: initial.description,
          time: initial.time,
          servings: initial.servings,
          diet: [...initial.diet],
          tags: (initial.tags || []).join(', '),
          season: initial.season,
          kcal: initial.kcal ?? '',
          protein: initial.protein ?? '',
          carbs: initial.carbs ?? '',
          fat: initial.fat ?? '',
          ingredients: initial.ingredients.map((i) => ({ ...i })),
          steps: initial.steps.join('\n'),
        }
      : {
          name: '',
          emoji: '🍽️',
          category: 'dinner',
          description: '',
          time: 30,
          servings: 2,
          diet: [],
          tags: '',
          season: 'all',
          kcal: '',
          protein: '',
          carbs: '',
          fat: '',
          ingredients: [blankIng()],
          steps: '',
        }
  );

  let saving = $state(false);
  let error = $state('');

  function toggleDiet(d) {
    const i = form.diet.indexOf(d);
    if (i >= 0) form.diet.splice(i, 1);
    else form.diet.push(d);
  }

  async function save(e) {
    e.preventDefault();
    saving = true;
    error = '';
    const payload = {
      ...form,
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      ingredients: form.ingredients.filter((i) => i.name.trim() && Number(i.qty) > 0),
      steps: form.steps.split('\n'),
      kcal: form.kcal === '' ? null : Number(form.kcal),
      protein: form.protein === '' ? null : Number(form.protein),
      carbs: form.carbs === '' ? null : Number(form.carbs),
      fat: form.fat === '' ? null : Number(form.fat),
    };
    try {
      const saved = initial
        ? await api.patch(`/api/cookbook/recipes/${initial.id}`, payload)
        : await api.post('/api/cookbook/recipes', payload);
      onSaved(saved);
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }
</script>

<div class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm overflow-y-auto" onclick={onClose}>
  <form
    class="card w-full max-w-2xl mx-auto my-8 p-5 sm:p-6"
    role="dialog"
    aria-label={initial ? 'Edit recipe' : 'New recipe'}
    onclick={(e) => e.stopPropagation()}
    onsubmit={save}
  >
    <div class="flex items-center justify-between mb-4">
      <h2 class="text-base font-semibold text-zinc-100">{initial ? 'Edit recipe' : 'New recipe'}</h2>
      <button type="button" class="btn px-2 -my-1" aria-label="Close" onclick={onClose}>
        <Icon name="x" cls="w-4 h-4" />
      </button>
    </div>

    <div class="grid grid-cols-3 gap-2">
      <label class="col-span-2 text-xs text-zinc-400">
        Name
        <input class="input mt-1" bind:value={form.name} required />
      </label>
      <label class="text-xs text-zinc-400">
        Emoji
        <input class="input mt-1" bind:value={form.emoji} maxlength={4} />
      </label>
      <label class="text-xs text-zinc-400">
        Category
        <select class="input mt-1" bind:value={form.category}>
          {#each meta.categories as c (c)}
            <option value={c}>{cap(c)}</option>
          {/each}
        </select>
      </label>
      <label class="text-xs text-zinc-400">
        Time (min)
        <input type="number" min="1" max="600" class="input mt-1" bind:value={form.time} />
      </label>
      <label class="text-xs text-zinc-400">
        Servings
        <input type="number" min="1" max="12" class="input mt-1" bind:value={form.servings} />
      </label>
    </div>

    <label class="block text-xs text-zinc-400 mt-2">
      Description
      <input class="input mt-1" bind:value={form.description} />
    </label>

    <div class="mt-3">
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Diet tags</h3>
      <div class="flex flex-wrap gap-2">
        {#each DIET_OPTIONS as d (d)}
          <button
            type="button"
            class="px-3 py-1.5 rounded-full text-sm ring-1 cursor-pointer transition-colors
              {form.diet.includes(d) ? 'bg-emerald-500/15 ring-emerald-500/60 text-emerald-300' : 'ring-zinc-700 text-zinc-400 hover:ring-zinc-500'}"
            onclick={() => toggleDiet(d)}
          >
            {cap(d)}
          </button>
        {/each}
      </div>
    </div>

    <div class="grid grid-cols-2 gap-2 mt-3">
      <label class="text-xs text-zinc-400">
        Tags (comma separated, e.g. italian, quick)
        <input class="input mt-1" bind:value={form.tags} />
      </label>
      <label class="text-xs text-zinc-400">
        Season
        <select class="input mt-1" bind:value={form.season}>
          <option value="all">All year</option>
          <option value="spring">Spring</option>
          <option value="summer">Summer</option>
          <option value="autumn">Autumn</option>
          <option value="winter">Winter</option>
        </select>
      </label>
    </div>

    <div class="grid grid-cols-4 gap-2 mt-3">
      <label class="text-xs text-zinc-400">
        kcal
        <input type="number" min="0" class="input mt-1" bind:value={form.kcal} />
      </label>
      <label class="text-xs text-zinc-400">
        Protein (g)
        <input type="number" min="0" class="input mt-1" bind:value={form.protein} />
      </label>
      <label class="text-xs text-zinc-400">
        Carbs (g)
        <input type="number" min="0" class="input mt-1" bind:value={form.carbs} />
      </label>
      <label class="text-xs text-zinc-400">
        Fat (g)
        <input type="number" min="0" class="input mt-1" bind:value={form.fat} />
      </label>
    </div>

    <div class="mt-4">
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Ingredients</h3>
      <div class="space-y-2">
        {#each form.ingredients as ing, idx (idx)}
          <div class="flex gap-2 items-center">
            <input type="number" min="0" step="0.5" class="input w-20" bind:value={ing.qty} aria-label="Quantity" />
            <input class="input w-24" bind:value={ing.unit} placeholder="unit" aria-label="Unit" />
            <input class="input flex-1" bind:value={ing.name} placeholder="Ingredient" aria-label="Ingredient name" />
            <label class="text-[11px] text-zinc-500 flex items-center gap-1 shrink-0 cursor-pointer">
              <input type="checkbox" class="accent-emerald-500" bind:checked={ing.optional} />
              opt.
            </label>
            <button
              type="button"
              class="btn btn-danger px-1.5 -my-1 shrink-0"
              aria-label="Remove ingredient"
              disabled={form.ingredients.length === 1}
              class:invisible={form.ingredients.length === 1}
              onclick={() => form.ingredients.splice(idx, 1)}
            >
              <Icon name="trash" cls="w-3.5 h-3.5" />
            </button>
          </div>
        {/each}
      </div>
      <button type="button" class="btn text-xs mt-2" onclick={() => form.ingredients.push(blankIng())}>+ Add ingredient</button>
    </div>

    <label class="block text-xs text-zinc-400 mt-4">
      Steps (one per line)
      <textarea class="input mt-1 min-h-32" bind:value={form.steps} required></textarea>
    </label>

    {#if error}
      <p class="mt-3 text-sm text-rose-400">{error}</p>
    {/if}

    <div class="mt-6 flex justify-end gap-2">
      <button type="button" class="btn" onclick={onClose}>Cancel</button>
      <button type="submit" class="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : initial ? 'Save changes' : 'Add recipe'}</button>
    </div>
  </form>
</div>
