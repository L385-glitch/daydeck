<script>
  import Icon from '../Icon.svelte';

  let { recipe, onDetail, onCook, onLike, onShop } = $props();

  const cap = (s) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
</script>

<div
  class="card p-4 flex flex-col gap-2 cursor-pointer transition-all hover:!ring-zinc-600"
  onclick={onDetail}
  role="button"
  tabindex="0"
  onkeydown={(e) => e.key === 'Enter' && onDetail()}
>
  <div class="flex items-start gap-3">
    <span class="text-3xl leading-none">{recipe.emoji}</span>
    <div class="min-w-0 flex-1">
      <h3 class="text-sm font-semibold text-zinc-100 leading-snug">{recipe.name}</h3>
      <p class="mt-0.5 text-xs text-zinc-500">
        {recipe.time} min · {recipe.kcal ? `${recipe.kcal} kcal` : '—'} · serves {recipe.servings}
      </p>
    </div>
    <button
      type="button"
      class="shrink-0 -mt-1 -mr-1 p-1 cursor-pointer"
      aria-label={recipe.liked ? 'Unlike' : 'Like'}
      onclick={(e) => {
        e.stopPropagation();
        onLike(recipe);
      }}
    >
      <Icon
        name="heart"
        cls="w-4.5 h-4.5 {recipe.liked ? 'text-rose-400 fill-rose-400' : 'text-zinc-600 hover:text-zinc-400'}"
      />
    </button>
  </div>

  {#if recipe.diet?.length}
    <div class="flex flex-wrap gap-1">
      {#each recipe.diet.slice(0, 3) as d (d)}
        <span class="px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wide bg-zinc-800 text-zinc-400">{cap(d)}</span>
      {/each}
    </div>
  {/if}

  <div class="mt-auto flex items-center gap-2 pt-1">
    <button
      type="button"
      class="btn btn-primary text-xs flex-1"
      onclick={(e) => {
        e.stopPropagation();
        onCook(recipe);
      }}
    >
      Cook
    </button>
    <button
      type="button"
      class="btn text-xs"
      title="Add ingredients to shopping list"
      onclick={(e) => {
        e.stopPropagation();
        onShop(recipe);
      }}
    >
      + List
    </button>
  </div>
</div>
