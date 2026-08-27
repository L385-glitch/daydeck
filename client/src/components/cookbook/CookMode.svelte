<script>
  import Icon from '../Icon.svelte';
  import { api } from '../../lib/api.js';

  let { recipe, servings, onDone } = $props();

  let step = $state(0);
  let checked = $state(new Set());
  let finishing = $state(false);
  let error = $state('');

  const total = $derived(recipe.steps.length);
  const doneCount = $derived(checked.size);

  function toggleIng(name) {
    const next = new Set(checked);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    checked = next;
  }

  async function finish() {
    finishing = true;
    error = '';
    try {
      await api.post(`/api/cookbook/recipes/${recipe.id}/cooked`, { servings });
      onDone();
    } catch (e) {
      error = e.message;
      finishing = false;
    }
  }
</script>

<div class="fixed inset-0 z-50 bg-zinc-950 overflow-y-auto">
  <header class="sticky top-0 z-10 flex items-center gap-3 border-b border-zinc-800/60 bg-zinc-950/90 backdrop-blur px-4 py-3">
    <button class="btn px-2 -my-1" aria-label="Exit cooking" onclick={() => onDone(false)}>
      <Icon name="x" cls="w-4 h-4" />
    </button>
    <span class="text-2xl">{recipe.emoji}</span>
    <div class="min-w-0 flex-1">
      <h1 class="text-sm font-semibold text-zinc-100 truncate">{recipe.name}</h1>
      <p class="text-xs text-zinc-500">{recipe.time} min · serves {servings}</p>
    </div>
    <button class="btn btn-primary text-xs" disabled={finishing} onclick={finish}>
      {finishing ? 'Saving…' : '✓ Done'}
    </button>
  </header>

  {#if error}
    <p class="px-4 py-2 text-sm text-rose-400">{error}</p>
  {/if}

  <div class="max-w-4xl mx-auto grid md:grid-cols-[280px_1fr] gap-6 p-4 sm:p-6">
    <aside class="md:order-2 order-1">
      <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
        Ingredients · {doneCount}/{recipe.ingredients.length}
      </h2>
      <ul class="space-y-1.5">
        {#each recipe.ingredients as ing (ing.name)}
          <li>
            <button
              type="button"
              class="w-full flex items-baseline gap-2 text-left text-sm px-2 py-1.5 rounded-lg cursor-pointer transition-colors
                {checked.has(ing.name) ? 'bg-emerald-500/10 text-zinc-500' : 'text-zinc-300 hover:bg-zinc-900'}"
              onclick={() => toggleIng(ing.name)}
            >
              <span
                class="shrink-0 w-4 h-4 rounded-full ring-1 grid place-items-center self-center
                  {checked.has(ing.name) ? 'bg-emerald-500/30 ring-emerald-500/60 text-emerald-400' : 'ring-zinc-700'}"
              >
                {#if checked.has(ing.name)}
                  <Icon name="check" cls="w-2.5 h-2.5" />
                {/if}
              </span>
              <span class="w-16 shrink-0 text-right text-zinc-500 tabular-nums">
                {ing.qty}{ing.unit !== 'pcs' ? ` ${ing.unit}` : ''}
              </span>
              <span class={checked.has(ing.name) ? 'line-through' : ''}>
                {ing.name}{ing.optional ? ' (opt.)' : ''}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    </aside>

    <main class="order-2 md:order-1">
      <div class="flex items-center justify-between mb-3">
        <h2 class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Step {step + 1} of {total}
        </h2>
        <div class="flex gap-2">
          <button class="btn text-xs" disabled={step === 0} onclick={() => (step -= 1)}>← Prev</button>
          <button
            class="btn text-xs"
            disabled={step >= total - 1}
            onclick={() => (step += 1)}
          >
            Next →
          </button>
        </div>
      </div>

      <div class="h-1.5 rounded-full bg-zinc-800 mb-5">
        <div
          class="h-1.5 rounded-full bg-emerald-500 transition-all"
          style="width: {((step + 1) / total) * 100}%"
        ></div>
      </div>

      <div class="space-y-3">
        {#each recipe.steps as s, i (i)}
          <div
            class="rounded-xl p-4 transition-all {i === step ? 'bg-zinc-900 ring-1 ring-emerald-500/50' : 'opacity-40'}"
          >
            <div class="flex gap-3">
              <span
                class="shrink-0 w-7 h-7 rounded-full grid place-items-center text-sm font-semibold
                  {i === step ? 'bg-emerald-500/20 text-emerald-400' : i < step ? 'bg-emerald-500/10 text-emerald-500/60' : 'bg-zinc-800 text-zinc-500'}"
              >
                {#if i < step}
                  <Icon name="check" cls="w-3.5 h-3.5" />
                {:else}
                  {i + 1}
                {/if}
              </span>
              <p class="text-base leading-relaxed text-zinc-200 pt-1">{s}</p>
            </div>
          </div>
        {/each}
      </div>

      <div class="mt-6 flex justify-end">
        <button class="btn btn-primary" disabled={finishing} onclick={finish}>
          {finishing ? 'Saving…' : '✓ I cooked it'}
        </button>
      </div>
    </main>
  </div>
</div>
