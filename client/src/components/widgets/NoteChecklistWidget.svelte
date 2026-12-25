<script>
  import { tr } from '../../i18n/index.js';
  import Icon from '../../components/Icon.svelte';
  import { mdInline } from '../../lib/md.js';

  // One dashboard tile for ALL notes flagged as widget notes: a horizontally
  // scrollable tab row switches between them; the body is an interactive
  // checklist synced into the note body ('- [ ] item' markdown lines).
  let { notes, onToggle, onAdd, onOpen } = $props();

  let selId = $state(null);
  let newItem = $state('');
  let tabsEl = $state(null);

  const current = $derived(notes.find((n) => n.id === selId) || notes[0] || null);

  const CB = /^[ \t]*[-*] \[([ xX])\] (.*)$/;
  const itemsOf = (n) => {
    const out = [];
    for (const line of String(n?.body || '').split('\n')) {
      const m = line.match(CB);
      if (m) out.push({ index: out.length, done: m[1] !== ' ', text: m[2].replace(/\\([\\`*_{}\[\]()#+\-.!|<>~])/g, '$1') });
    }
    return out;
  };
  const items = $derived(itemsOf(current));
  const doneCount = $derived(items.filter((i) => i.done).length);

  function select(id) {
    selId = id;
    newItem = '';
  }

  function submitAdd(e) {
    e.preventDefault();
    const text = newItem.trim();
    if (!text || !current) return;
    onAdd({ noteId: current.id, text });
    newItem = '';
  }
</script>

<div class="flex h-full min-h-0 flex-col">
  {#if notes.length === 0}
    <p class="py-4 text-center text-sm text-zinc-400">{tr('No note widgets yet — use the “Widget” button on a note.')}</p>
  {:else}
    {#if notes.length > 1}
      <div class="dd-note-tabs -mx-1 mb-2 flex shrink-0 gap-1.5 overflow-x-auto pb-1">
        {#each notes as n (n.id)}
          <button
            type="button"
            class="tap shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs ring-1 transition-colors {current && current.id === n.id
              ? 'bg-indigo-500/15 text-indigo-200 ring-indigo-500/50'
              : 'text-zinc-400 ring-zinc-800 hover:text-zinc-200 hover:ring-zinc-700'}"
            onclick={() => select(n.id)}
          >
            {n.title}
          </button>
        {/each}
      </div>
    {/if}

    {#if current}
      <div class="mb-1.5 flex shrink-0 items-center gap-2 text-[11px] text-zinc-500">
        <button type="button" class="tap cursor-pointer text-zinc-400 hover:text-indigo-300" title={tr('Open note')} onclick={() => onOpen(current?.id)}>
          {current.title} →
        </button>
        {#if items.length}
          <span class="ml-auto tabular-nums">{doneCount}/{items.length}</span>
        {/if}
      </div>

      <div class="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {#each items as it (it.index)}
          <div class="-mx-2 flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-zinc-800/40">
            <button
              type="button"
              class="tap mt-0.5 flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full ring-1 transition-colors {it.done
                ? 'bg-emerald-500/30 ring-emerald-400 text-emerald-300'
                : 'ring-zinc-700 hover:ring-emerald-400'}"
              aria-label={tr('Toggle')}
              onclick={() => onToggle({ noteId: current.id, index: it.index })}
            >
              {#if it.done}<Icon name="check" cls="w-3 h-3" />{/if}
            </button>
            <span class="min-w-0 flex-1 break-words text-sm leading-snug {it.done ? 'text-zinc-500 line-through' : 'text-zinc-100'}"
              >{@html mdInline(it.text)}</span
            >
          </div>
        {/each}
        {#if items.length === 0}
          <p class="py-2 text-center text-xs text-zinc-500">{tr('No checkboxes yet — add the first item below.')}</p>
        {/if}
      </div>

      <form class="mt-2 shrink-0" onsubmit={submitAdd}>
        <input
          class="input w-full text-sm"
          placeholder={tr('Add item…')}
          bind:value={newItem}
          aria-label={tr('Add checklist item to {title}', { title: current.title })}
        />
      </form>
    {/if}
  {/if}
</div>

<style>
  .dd-note-tabs {
    scrollbar-width: none;
  }
  .dd-note-tabs::-webkit-scrollbar {
    display: none;
  }
</style>
