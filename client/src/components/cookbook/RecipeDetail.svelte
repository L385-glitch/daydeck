<script>
  import Icon from '../Icon.svelte';

  let { recipe, servings = $bindable(), onCook, onLike, onShop, onEdit, onDelete, onClose } = $props();

  const cap = (s) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const factor = $derived(servings / recipe.servings);

  function fmtQty(qty, unit) {
    const q = qty * factor;
    const n = Math.round(q * 2) / 2;
    if (unit === 'pcs') return `${n}`;
    return `${n} ${unit}`;
  }
</script>

<div class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm overflow-y-auto" onclick={onClose}>
  <div
    class="card w-full max-w-2xl mx-auto my-8 p-5 sm:p-6"
    role="dialog"
    aria-label={recipe.name}
    onclick={(e) => e.stopPropagation()}
  >
    <div class="flex items-start gap-3">
      <span class="text-4xl leading-none">{recipe.emoji}</span>
      <div class="min-w-0 flex-1">
        <h2 class="text-lg font-semibold text-zinc-100 leading-snug">{recipe.name}</h2>
        <p class="mt-0.5 text-xs text-zinc-500">
          {cap(recipe.category)} · {recipe.time} min · {recipe.kcal ? `${recipe.kcal} kcal` : '—'}
          {#if recipe.protein} · {recipe.protein} g protein{/if}
          {#if recipe.last_cooked} · last cooked {recipe.last_cooked}{/if}
        </p>
      </div>
      <button class="btn px-2 -my-1" aria-label="Close" onclick={onClose}>
        <Icon name="x" cls="w-4 h-4" />
      </button>
    </div>

    {#if recipe.description}
      <p class="mt-3 text-sm text-zinc-400">{recipe.description}</p>
    {/if}

    {#if recipe.diet?.length || recipe.tags?.length}
      <div class="mt-3 flex flex-wrap gap-1">
        {#each recipe.diet as d (d)}
          <span class="px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wide bg-zinc-800 text-zinc-400">{cap(d)}</span>
        {/each}
        {#each recipe.tags as t (t)}
          <span class="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/10 text-emerald-400">#{cap(t)}</span>
        {/each}
      </div>
    {/if}

    <div class="mt-5 grid sm:grid-cols-2 gap-6">
      <div>
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Ingredients</h3>
          <div class="flex items-center gap-2 text-xs text-zinc-400">
            <span>serves</span>
            <button type="button" class="btn px-1.5 -my-1" aria-label="Fewer servings" onclick={() => (servings = Math.max(1, servings - 1))}>−</button>
            <span class="w-5 text-center text-sm text-zinc-200">{servings}</span>
            <button type="button" class="btn px-1.5 -my-1" aria-label="More servings" onclick={() => (servings = Math.min(12, servings + 1))}>+</button>
          </div>
        </div>
        <ul class="space-y-1.5">
          {#each recipe.ingredients as ing (ing.name + ing.qty)}
            <li class="flex items-baseline gap-2 text-sm">
              <span class="w-16 shrink-0 text-right text-zinc-400 tabular-nums">{fmtQty(ing.qty, ing.unit)}</span>
              <span class="text-zinc-200 {ing.optional ? 'text-zinc-500 italic' : ''}">
                {ing.name}{ing.optional ? ' (optional)' : ''}
              </span>
            </li>
          {/each}
        </ul>
      </div>

      <div>
        <h3 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">Steps</h3>
        <ol class="space-y-2">
          {#each recipe.steps as s, i (i)}
            <li class="flex gap-2.5 text-sm text-zinc-300">
              <span class="shrink-0 w-5 h-5 rounded-full bg-zinc-800 text-zinc-400 text-[11px] grid place-items-center">{i + 1}</span>
              <span>{s}</span>
            </li>
          {/each}
        </ol>
      </div>
    </div>

    <div class="mt-6 flex flex-wrap items-center gap-2 border-t border-zinc-800/60 pt-4">
      <button
        type="button"
        class="btn btn-primary"
        onclick={() => onCook(recipe)}
      >
        Cook this
      </button>
      <button type="button" class="btn" onclick={() => onShop(recipe, servings)}>
        + Shopping list ({servings})
      </button>
      <button
        type="button"
        class="btn"
        aria-label={recipe.liked ? 'Unlike' : 'Like'}
        onclick={() => onLike(recipe)}
      >
        <Icon name="heart" cls="w-4 h-4 {recipe.liked ? 'text-rose-400 fill-rose-400' : ''}" />
        {recipe.liked ? 'Liked' : 'Like'}
      </button>
      {#if recipe.source === 'user'}
        <div class="flex-1"></div>
        <button type="button" class="btn" onclick={() => onEdit(recipe)}>Edit</button>
        <button type="button" class="btn btn-danger" onclick={() => onDelete(recipe)}>Delete</button>
      {/if}
    </div>
  </div>
</div>
