<script>
  import { onMount, onDestroy } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { md } from '../lib/md.js';
  import { fmtDate } from '../lib/util.js';

  let notes = $state([]);
  let loading = $state(true);
  let selId = $state(null);
  let draftTitle = $state('');
  let draftBody = $state('');
  let dirty = $state(false);
  let saving = $state(false);
  let preview = $state(false);
  let flash = $state('');
  let bodyEl = $state(null);

  const selected = $derived(notes.find((n) => n.id === selId) || null);

  async function load() {
    notes = await api.get('/api/notes');
    if (!selId && notes.length) {
      selId = notes[0].id;
      draftTitle = notes[0].title;
      draftBody = notes[0].body;
      preview = true; // notes open in preview; click text (or Edit) to change
    }
    loading = false;
  }
  onMount(load);

  function select(n) {
    if (dirty && selId !== n.id) {
      if (!confirm('Discard unsaved changes?')) return;
    }
    selId = n.id;
    draftTitle = n.title;
    draftBody = n.body;
    dirty = false;
    preview = true; // notes open in preview; click text (or Edit) to change
  }

  function markDirty() {
    if (!dirty) dirty = true;
  }

  async function save() {
    if (!selId) return;
    const id = selId;
    const title = draftTitle;
    const body = draftBody;
    saving = true;
    try {
      const updated = await api.patch(`/api/notes/${id}`, { title: title.trim() || 'Untitled', body });
      notes = notes.map((n) => (n.id === id ? updated : n));
      // Only clear dirty if nothing was typed while the save was in flight —
      // otherwise the pending auto-save will persist the newer draft.
      if (id === selId && title === draftTitle && body === draftBody) {
        dirty = false;
        flash = 'Saved';
        setTimeout(() => (flash = ''), 1500);
      }
    } finally {
      saving = false;
    }
  }

  // Auto-save: debounce the draft and persist it shortly after typing stops.
  let saveTimer = null;
  $effect(() => {
    const id = selId;
    const title = draftTitle;
    const body = draftBody;
    if (!id || !dirty) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 800);
    return () => clearTimeout(saveTimer);
  });

  // Flush anything still pending when leaving the page.
  onDestroy(() => {
    clearTimeout(saveTimer);
    if (dirty && selId) {
      api.patch(`/api/notes/${selId}`, { title: draftTitle.trim() || 'Untitled', body: draftBody }).catch(() => {});
    }
  });

  async function create() {
    const n = await api.post('/api/notes', { title: 'Untitled', body: '' });
    notes = [n, ...notes];
    selId = n.id;
    draftTitle = n.title;
    draftBody = n.body;
    dirty = false;
    preview = false;
  }

  async function togglePin(n) {
    const updated = await api.patch(`/api/notes/${n.id}`, { pinned: !n.pinned });
    notes = notes.map((x) => (x.id === n.id ? updated : x));
    notes.sort((a, b) => (b.pinned - a.pinned) || String(b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
  }

  async function toggleWidget(n) {
    const updated = await api.patch(`/api/notes/${n.id}`, { widget: !n.widget });
    notes = notes.map((x) => (x.id === n.id ? updated : x));
  }

  // iOS-Notes style: turn every paragraph/line into a checkbox item.
  const CHECK_RE = /^[ \t]*[-*] \[[ xX]\] /;
  const checklistOn = $derived(CHECK_RE.test(draftBody));
  function toChecklist() {
    const paras = draftBody.split(/\n\s*\n/);
    const blocks = [];
    for (const p of paras) {
      const items = [];
      for (const line of p.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        if (/^[-*] \[[ xX]\] /.test(t)) { items.push(t); continue; }
        const m = t.match(/^[-*] (.+)$/);
        items.push(`- [ ] ${m ? m[1] : t}`);
      }
      if (items.length) blocks.push(items.join('\n'));
    }
    if (!blocks.length) return;
    draftBody = blocks.join('\n\n');
  }
  // Checklist button doubles as the toggle: on converts the note, off strips
  // the checkbox markers again (the state itself is derived from the body).
  function toggleChecklist() {
    if (checklistOn) draftBody = draftBody.replace(/^([ \t]*)[-*] \[[ xX]\] /gm, '$1');
    else toChecklist();
    markDirty();
  }

  // While checklist mode is on, Enter continues the list with a fresh checkbox.
  function onBodyKeydown(e) {
    if (e.key !== 'Enter' || e.shiftKey || !checklistOn) return;
    const ta = e.target;
    const pos = ta.selectionStart;
    if (pos !== ta.selectionEnd) return;
    const val = ta.value;
    const lineStart = val.lastIndexOf('\n', pos - 1) + 1;
    const line = val.slice(lineStart, pos);
    if (!CHECK_RE.test(line)) return; // plain line: normal Enter
    e.preventDefault();
    if (/^[ \t]*[-*] \[[ xX]\] \s*$/.test(line)) {
      // Empty checkbox + Enter ends the list (iOS behaviour): drop the marker.
      ta.value = val.slice(0, lineStart) + val.slice(pos);
      draftBody = ta.value;
      ta.setSelectionRange(lineStart, lineStart);
    } else {
      const insert = '\n- [ ] ';
      ta.value = val.slice(0, pos) + insert + val.slice(pos);
      draftBody = ta.value;
      ta.setSelectionRange(pos + insert.length, pos + insert.length);
    }
    markDirty();
  }

  // Bold: wrap the selection (or insert a bold placeholder) with **…**
  function wrapBold() {
    const ta = bodyEl;
    if (!ta) return;
    const s = ta.selectionStart;
    const epos = ta.selectionEnd;
    const val = ta.value;
    const sel = val.slice(s, epos) || 'Fett';
    if (val.slice(Math.max(0, s - 2), s) === '**' && val.slice(epos, epos + 2) === '**') {
      ta.value = val.slice(0, s - 2) + sel + val.slice(epos + 2);
      draftBody = ta.value;
      markDirty();
      ta.focus();
      ta.setSelectionRange(s - 2, s - 2 + sel.length);
      return;
    }
    ta.value = val.slice(0, s) + '**' + sel + '**' + val.slice(epos);
    draftBody = ta.value;
    markDirty();
    ta.focus();
    ta.setSelectionRange(s + 2, s + 2 + sel.length);
  }

  // Preview is read/click mode: checkboxes toggle the draft; clicking plain
  // text switches to the editor. Auto-save persists checkbox changes.
  function onPreviewClick(e) {
    const btn = e.target && e.target.closest ? e.target.closest('[data-cb]') : null;
    if (!btn) {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        preview = false;
        setTimeout(() => bodyEl?.focus(), 0);
      }
      return;
    }
    const idx = Number(btn.getAttribute('data-cb'));
    const lines = draftBody.split('\n');
    let seen = -1;
    for (let i = 0; i < lines.length; i++) {
      if (/^[ \t]*[-*] \[[ xX]\] /.test(lines[i])) {
        seen++;
        if (seen === idx) {
          lines[i] = lines[i].includes('[ ]')
            ? lines[i].replace('[ ]', '[x]')
            : lines[i].replace(/\[[xX]\]/, '[ ]');
          break;
        }
      }
    }
    draftBody = lines.join('\n');
    markDirty();
  }

  async function remove(n) {
    if (!confirm(`Delete note “${n.title}”?`)) return;
    await api.del(`/api/notes/${n.id}`);
    notes = notes.filter((x) => x.id !== n.id);
    if (selId === n.id) {
      if (notes.length) select(notes[0]);
      else { selId = null; draftTitle = ''; draftBody = ''; }
    }
  }
</script>

<div class="flex flex-col h-[calc(100vh-8rem)]">
  <header class="flex items-center justify-between mb-4">
    <h1 class="text-xl font-semibold text-zinc-100">Notes</h1>
    <button class="btn btn-primary" onclick={create}><Icon name="plus" cls="w-4 h-4" />New note</button>
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
  <div class="flex-1 min-h-0 grid lg:grid-cols-[280px_1fr] gap-4">
    <div class="min-h-0 overflow-y-auto space-y-1 pr-1">
      {#each notes as n (n.id)}
        <div
          class="rounded-xl px-3 py-2.5 cursor-pointer ring-1 transition-colors {selId === n.id
            ? 'bg-zinc-800/70 ring-indigo-500/40'
            : 'ring-transparent hover:bg-zinc-900'}"
          onclick={() => select(n)}
        >
          <div class="flex items-center gap-2">
            {#if n.pinned}
              <span class="text-amber-400"><Icon name="pin" cls="w-3 h-3 shrink-0" /></span>
            {/if}
            {#if n.widget}
              <span class="text-indigo-400" title="Shown on the Today page"><Icon name="checklist" cls="w-3 h-3 shrink-0" /></span>
            {/if}
            <span class="text-sm font-medium text-zinc-200 truncate flex-1">{n.title}</span>
            <button
              type="button"
              class="text-zinc-600 hover:text-amber-300 cursor-pointer shrink-0"
              aria-label="Pin"
              onclick={(e) => { e.stopPropagation(); togglePin(n); }}
            >
              <Icon name="pin" cls="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              class="text-zinc-600 hover:text-rose-400 cursor-pointer shrink-0"
              aria-label="Delete"
              onclick={(e) => { e.stopPropagation(); remove(n); }}
            >
              <Icon name="trash" cls="w-3.5 h-3.5" />
            </button>
          </div>
          <p class="mt-0.5 text-xs text-zinc-500 truncate">
            {n.body.replace(/[#*`>\-\[\]()]/g, '').trim().slice(0, 60) || 'Empty'}
          </p>
          <p class="mt-0.5 text-[10px] text-zinc-600">{fmtDate(n.updated_at || n.created_at)}</p>
        </div>
      {/each}
      {#if notes.length === 0}
        <p class="text-zinc-600 text-sm py-8 text-center">No notes yet.</p>
      {/if}
    </div>

    <!-- Editor -->
    {#if selected}
      <div class="card p-4 flex flex-col min-h-0">
        <input class="input text-base font-semibold bg-transparent ring-transparent focus:ring-indigo-500/60" bind:value={draftTitle} oninput={markDirty} aria-label="Title" />
        <div class="mt-1 flex items-center gap-2 text-[11px] text-zinc-600">
          <span>{dirty ? 'Unsaved changes' : flash || `Created ${fmtDate(selected.created_at)}`}</span>
          <span class="ml-auto flex gap-1">
            {#if !preview}
              <button
                type="button"
                class="btn btn-ghost text-xs"
                title="Bold (wraps the selection in **)"
                onclick={wrapBold}
              >
                <span class="font-bold">B</span>
              </button>
            {/if}
            <button
              type="button"
              class="btn text-xs {checklistOn
                ? 'bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/50 hover:bg-indigo-500/25'
                : 'btn-ghost'}"
              title={checklistOn ? 'Turn checkboxes off' : 'Turn every paragraph into a checkbox item'}
              onclick={toggleChecklist}
            >
              <Icon name="checklist" cls="w-3.5 h-3.5" />
              Checklist
            </button>
            <button
              type="button"
              class="btn text-xs {selected.widget
                ? 'bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/50 hover:bg-indigo-500/25'
                : 'btn-ghost'}"
              title="Show this note as an interactive checklist on the Today page"
              onclick={() => toggleWidget(selected)}
            >
              <Icon name="pin" cls="w-3.5 h-3.5" />
              {selected.widget ? 'In widget' : 'Widget'}
            </button>
            <button class="btn btn-ghost text-xs" onclick={() => (preview = !preview)}>{preview ? 'Edit' : 'Preview'}</button>
            <button class="btn btn-primary text-xs" onclick={save} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save'}</button>
          </span>
        </div>
        <div class="mt-2 flex-1 min-h-0">
          {#if preview}
            <div
              class="h-full overflow-y-auto text-sm text-zinc-300 bg-zinc-950/50 rounded-lg p-3 ring-1 ring-zinc-800/60"
              onclick={onPreviewClick}
            >
              {@html md(draftBody)}
            </div>
          {:else}
            <textarea
              bind:this={bodyEl}
              class="w-full h-full min-h-[300px] bg-zinc-950/50 rounded-lg p-3 ring-1 ring-zinc-800/60 text-sm text-zinc-300 placeholder-zinc-600 outline-none focus:ring-indigo-500/60 resize-none"
              placeholder="Write in markdown… **bold**, *italic*, `code`, - lists, # headings, [links](https://…)"
              bind:value={draftBody}
              oninput={markDirty}
              onkeydown={onBodyKeydown}
            ></textarea>
          {/if}
        </div>
      </div>
    {:else}
      <div class="card grid place-items-center text-zinc-600 text-sm">Select a note or create a new one.</div>
    {/if}
  </div>
  {/if}
</div>
