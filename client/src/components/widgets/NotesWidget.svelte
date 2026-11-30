<script>
  import Icon from '../../components/Icon.svelte';
  import { fmtDate } from '../../lib/util.js';

  let { notes } = $props();

  // The first line of a note is its title: the snippet starts after it.
  const snippet = (body) =>
    String(body || '')
      .replace(/^\s*#[^\n]*\n?/, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\\([\\`*_{}\[\]()#+\-.!|<>~])/g, '$1')
      .replace(/[#*`>|\-\[\]()]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
</script>

<div class="space-y-1">
  {#if notes.length === 0}
    <p class="py-4 text-center text-sm text-zinc-400">
      No notes yet. <a href="#/notes" class="tap text-indigo-300 hover:text-indigo-200">Write one →</a>
    </p>
  {/if}
  {#each notes as n (n.id)}
    <a href="#/notes?id={n.id}" class="-mx-2 block rounded-lg px-2 py-1.5 hover:bg-zinc-800/40">
      <div class="flex items-start gap-1.5">
        {#if n.pinned}
          <span class="mt-0.5 shrink-0 text-amber-400"><Icon name="pin" cls="w-3 h-3" /></span>
        {/if}
        <span class="line-clamp-2 min-w-0 flex-1 text-sm leading-snug text-zinc-100" title={n.title}>{n.title}</span>
        <span class="shrink-0 text-[10px] tabular-nums text-zinc-400">{fmtDate(n.updated_at || n.created_at)}</span>
      </div>
      {#if snippet(n.body)}
        <p class="mt-0.5 line-clamp-1 text-[11px] text-zinc-400" title={snippet(n.body)}>{snippet(n.body)}</p>
      {/if}
    </a>
  {/each}
</div>
