<script>
  import Icon from '../../components/Icon.svelte';
  import { fmtDate } from '../../lib/util.js';

  let { notes } = $props();

  const snippet = (body) => String(body || '').replace(/[#*`>\-\[\]()]/g, '').trim().slice(0, 80);
</script>

<div class="space-y-1">
  {#if notes.length === 0}
    <p class="text-sm text-zinc-600 py-4 text-center">No notes yet.</p>
  {/if}
  {#each notes as n (n.id)}
    <a href="#/notes" class="block rounded-lg px-2 py-1.5 hover:bg-zinc-800/40 -mx-2">
      <div class="flex items-center gap-1.5">
        {#if n.pinned}
          <span class="text-amber-400 shrink-0"><Icon name="pin" cls="w-3 h-3" /></span>
        {/if}
        <span class="text-sm text-zinc-200 truncate flex-1">{n.title}</span>
        <span class="text-[10px] text-zinc-600 shrink-0">{fmtDate(n.updated_at || n.created_at)}</span>
      </div>
      {#if snippet(n.body)}
        <p class="text-xs text-zinc-500 truncate mt-0.5">{snippet(n.body)}</p>
      {/if}
    </a>
  {/each}
</div>
