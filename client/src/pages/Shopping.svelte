<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';

  let items = $state([]);
  let loading = $state(true);
  let title = $state('');
  let note = $state('');

  const open = $derived(items.filter((i) => !i.done));
  const done = $derived(items.filter((i) => i.done));

  async function load() {
    loading = true;
    try {
      items = await api.get('/api/shopping');
    } finally {
      loading = false;
    }
  }
  load();

  async function add(e) {
    e.preventDefault();
    if (!title.trim()) return;
    await api.post('/api/shopping', { title: title.trim(), note: note.trim() });
    title = '';
    note = '';
    load();
  }

  async function toggle(i) {
    i.done = i.done ? 0 : 1;
    try {
      await api.patch(`/api/shopping/${i.id}`, { done: !!i.done });
    } catch {
      i.done = i.done ? 0 : 1;
    }
  }

  async function remove(i) {
    await api.del(`/api/shopping/${i.id}`);
    load();
  }

  async function clearDone() {
    await api.post('/api/shopping/clear-done');
    load();
  }
</script>

<div class="max-w-2xl">
  <header class="mb-6">
    <h1 class="text-xl font-semibold text-zinc-100">Shopping</h1>
    <p class="mt-1 text-sm text-zinc-500">{open.length} open{done.length ? ` · ${done.length} bought` : ''}</p>
  </header>

  <form class="card p-3 flex flex-col sm:flex-row gap-2" onsubmit={add}>
    <input class="input flex-1" placeholder="Add an item…" bind:value={title} />
    <input class="input sm:w-44" placeholder="Note (size, brand…)" bind:value={note} />
    <button class="btn btn-primary" type="submit">Add</button>
  </form>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
    <div class="mt-4 card divide-y divide-zinc-800/60">
      {#if open.length === 0}
        <p class="text-zinc-600 text-sm py-8 text-center">List is empty.</p>
      {/if}
      {#each open as i (i.id)}
        <div class="flex items-center gap-3 px-4 py-2.5">
          <button
            type="button"
            class="w-[18px] h-[18px] shrink-0 rounded-full ring-1 ring-zinc-700 hover:ring-emerald-400 cursor-pointer"
            aria-label="Mark bought"
            onclick={() => toggle(i)}
          ></button>
          <span class="flex-1 min-w-0">
            <span class="text-sm text-zinc-200 inline-flex items-center gap-1.5">
              {i.title}
              {#if i.source === 'cookbook'}
                <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/10 text-emerald-400" title="Added from cookbook">
                  <Icon name="book" cls="w-3 h-3" />
                  recipe
                </span>
              {/if}
            </span>
            {#if i.note}
              <span class="block text-xs text-zinc-500 truncate">{i.note}</span>
            {/if}
          </span>
          <button class="btn btn-danger px-1.5 -my-1" aria-label="Remove" onclick={() => remove(i)}>
            <Icon name="trash" cls="w-3.5 h-3.5" />
          </button>
        </div>
      {/each}
    </div>

    {#if done.length}
      <div class="mt-4 card overflow-hidden">
        <div class="flex items-center justify-between px-4 py-2 bg-zinc-950/40">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Bought</span>
          <button class="btn btn-danger text-xs" onclick={clearDone}>Clear ({done.length})</button>
        </div>
        <div class="divide-y divide-zinc-800/60">
          {#each done as i (i.id)}
            <div class="flex items-center gap-3 px-4 py-2">
              <button type="button" class="w-[18px] h-[18px] shrink-0 rounded-full bg-emerald-500/20 ring-1 ring-emerald-500/60 text-emerald-400 grid place-items-center cursor-pointer" aria-label="Reopen" onclick={() => toggle(i)}>
                <Icon name="check" cls="w-3 h-3" />
              </button>
              <span class="flex-1 text-sm text-zinc-500 line-through truncate">{i.title}</span>
              <button class="btn btn-danger px-1.5 -my-1" aria-label="Remove" onclick={() => remove(i)}>
                <Icon name="trash" cls="w-3.5 h-3.5" />
              </button>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  {/if}
</div>
