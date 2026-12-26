<script>
  import { loc, tr } from '../i18n/index.js';
  import { phoneQuery } from '../lib/util.js';
  import { registerShortcut } from '../lib/shortcuts.js';
  import { confirmDialog, promptDialog } from '../lib/dialog.svelte.js';
  import EmptyState from '../components/EmptyState.svelte';
  // Notes, modelled on Apple Notes: a list grouped by date (pinned first) with
  // search, and an editor where the first line is the title. Everything saves
  // automatically. Deleted notes stay in Recently Deleted for 30 days.
  import { onMount, onDestroy, tick } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { CLIENT_HEADER } from '../lib/client.js';
  import { PHONE, send } from '../lib/net.js';
  import { onRefresh } from '../lib/refresh.js';
  import { toast } from '../lib/toast.svelte.js';
  import { queueMutation, queueSize, resolveId, resolvePath } from '../lib/offline.js';
  import { createNoteEditor, getMarkdown, getTitle, isEmptyNote, noteMarkdown, snippetOf } from '../lib/noteEditor.js';

  const SAVE_DELAY = 600;
  const RETRY_DELAY = 10_000; // after a failed save
  const KEEPALIVE_MAX = 60_000; // browsers refuse larger requests while a page closes

  let notes = $state([]);
  let deleted = $state([]);
  let loading = $state(true);
  let unreachable = $state(false); // offline, and the list was never loaded on this device
  let showDeleted = $state(false);
  let query = $state('');
  let selId = $state(null);
  let status = $state(''); // '', 'saving', 'error'

  const mobileQuery = phoneQuery();
  let isMobile = $state(mobileQuery.matches);
  mobileQuery.addEventListener('change', (e) => (isMobile = e.matches));
  let mobileEditing = $state(false);

  const list = $derived(showDeleted ? deleted : notes);
  const selected = $derived(list.find((n) => n.id === selId) || null);
  const inTrash = $derived(!!selected?.deleted_at);

  // ---- list ------------------------------------------------------------------------
  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((n) => `${n.title}\n${n.body}`.toLowerCase().includes(q));
  });

  const byDate = (a, b) => b.pinned - a.pinned || String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at));
  const stamp = (n) => n.deleted_at || n.updated_at || n.created_at;
  function groupLabel(iso) {
    const d = new Date(iso);
    const now = new Date();
    const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((startOf(now) - startOf(d)) / 864e5);
    if (days <= 0) return tr('Today');
    if (days === 1) return tr('Yesterday');
    if (days < 7) return tr('Previous 7 Days');
    if (days < 30) return tr('Previous 30 Days');
    return d.toLocaleDateString(loc, d.getFullYear() === now.getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' });
  }
  const groups = $derived.by(() => {
    const out = [];
    const add = (label, n) => {
      let g = out.find((x) => x.label === label);
      if (!g) out.push((g = { label, notes: [] }));
      g.notes.push(n);
    };
    for (const n of filtered) add(!showDeleted && n.pinned ? tr('Pinned') : groupLabel(stamp(n)), n);
    return out;
  });

  function shortDate(iso) {
    const d = new Date(iso);
    const today = new Date().toDateString() === d.toDateString();
    if (today) return d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    const days = (Date.now() - d.getTime()) / 864e5;
    if (days < 7) return d.toLocaleDateString(loc, { weekday: 'long' });
    return d.toLocaleDateString(loc, { day: 'numeric', month: 'numeric', year: '2-digit' });
  }
  const longDate = (iso) =>
    tr('{date} at {date2}', { date: new Date(iso).toLocaleDateString(loc, { day: 'numeric', month: 'long', year: 'numeric' }), date2: new Date(iso).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }) });

  // ---- loading ------------------------------------------------------------------------
  async function load() {
    try {
      notes = await api.get('/api/notes');
      unreachable = false;
    } catch {
      unreachable = true;
    }
    loading = false;
  }
  async function loadDeleted() {
    deleted = await api.get('/api/notes?deleted=1');
  }

  // ---- editor ------------------------------------------------------------------------
  let editorEl = $state(null);
  let editor = $state.raw(null);
  let loadedId = null;
  // The version of the open note this device started from (its updated_at on the
  // server). Sent along with a save: when the note was changed on another device
  // in the meantime, the server keeps that text as a note of its own.
  let base = null;
  let gone = false; // the page was left
  let dirty = false;
  let saveTimer = null;
  let ui = $state(0); // bumped on editor transactions, for toolbar states

  function destroyEditor() {
    editor?.destroy();
    editor = null;
    loadedId = null;
  }

  async function mountEditor(note) {
    destroyEditor();
    await tick();
    if (!editorEl || !note) return;
    editor = createNoteEditor(editorEl, {
      markdown: noteMarkdown(note),
      editable: !note.deleted_at,
      onUpdate: () => {
        dirty = true;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(save, SAVE_DELAY);
        ui++;
      },
      // Later: leaving the page blurs the editor while Svelte takes it down.
      onSelection: () => queueMicrotask(() => ui++),
    });
    loadedId = note.id;
    base = note.updated_at ?? null;
    ui++;
  }

  async function save() {
    clearTimeout(saveTimer);
    if (!editor || !dirty || loadedId == null) return;
    const id = loadedId;
    const title = getTitle(editor) || tr('New Note');
    const body = getMarkdown(editor);
    dirty = false;
    status = 'saving';
    // Update the list right away (title, preview, order).
    const now = new Date().toISOString();
    notes = notes
      .map((n) => (n.id === id ? { ...n, title, body, updated_at: now } : n))
      .sort(byDate);
    try {
      const r = await api.patch(`/api/notes/${id}`, { title, body, base });
      if (r?.updated_at) {
        if (loadedId === id) base = r.updated_at;
        notes = notes.map((n) => (n.id === id ? { ...n, updated_at: r.updated_at } : n));
      }
      keptOther(r);
      if (!dirty) status = '';
    } catch {
      status = 'error';
      dirty = true; // try again soon, on the next change or when leaving the note
      clearTimeout(saveTimer);
      if (editor) saveTimer = setTimeout(save, RETRY_DELAY);
    }
  }

  // Drops an empty note, unless another device has written in it since.
  const emptyUrl = (id) => `/api/notes/${id}?permanent=1&base=${encodeURIComponent(base ?? '')}`;

  /** The note was edited on another device too: that text is a note of its own now. */
  function keptOther(r) {
    const other = r?.other_version;
    if (!other) return;
    if (!notes.some((n) => n.id === other.id)) notes = [...notes, other].sort(byDate);
    toast({
      text: tr('This note was also changed on another device. That text is kept as “{title}”.', { title: other.title }),
      action: { label: tr('Open'), run: () => (gone ? (window.location.hash = `#/notes?id=${other.id}`) : open(other)) },
      timeout: 15_000,
    });
  }

  /** Save now, and drop the note if it was left empty (as Apple Notes does). */
  async function leaveNote() {
    if (!editor || loadedId == null) return;
    const id = loadedId;
    if (isEmptyNote(editor) && !selectedIsDeleted(id)) {
      clearTimeout(saveTimer);
      dirty = false;
      notes = notes.filter((n) => n.id !== id);
      await api.del(emptyUrl(id)).catch(() => {});
      return;
    }
    await save();
  }
  const selectedIsDeleted = (id) => deleted.some((n) => n.id === id);

  async function open(n) {
    if (n.id === loadedId) {
      if (isMobile) mobileEditing = true;
      return;
    }
    await leaveNote();
    selId = n.id;
    if (isMobile) mobileEditing = true;
    history.replaceState(null, '', `#/notes?id=${n.id}`);
    await mountEditor(n);
    if (!n.deleted_at && !isMobile) focusEnd();
  }

  function focusEnd() {
    editor?.commands.focus('end');
  }

  async function newNote() {
    await leaveNote();
    showDeleted = false;
    query = '';
    let n = await api.post('/api/notes', { title: tr('New Note'), body: '# ' });
    if (n.queued) {
      // Offline: goes by its stand-in id until it is sent (onSynced).
      const now = new Date().toISOString();
      n = { id: n.queued_id, title: tr('New Note'), body: '# ', pinned: 0, widget: 0, created_at: now, updated_at: now, deleted_at: null };
    }
    notes = [n, ...notes].sort((a, b) => b.pinned - a.pinned);
    selId = n.id;
    if (isMobile) mobileEditing = true;
    history.replaceState(null, '', `#/notes?id=${n.id}`);
    await mountEditor({ ...n, body: '# ' });
    editor?.commands.focus('start');
  }

  // ---- note actions --------------------------------------------------------------------
  async function togglePin(n) {
    const pinned = n.pinned ? 0 : 1;
    await api.patch(`/api/notes/${n.id}`, { pinned: !!pinned });
    notes = notes
      .map((x) => (x.id === n.id ? { ...x, pinned } : x))
      .sort(byDate);
  }
  async function toggleWidget(n) {
    const widget = n.widget ? 0 : 1;
    await api.patch(`/api/notes/${n.id}`, { widget: !!widget });
    notes = notes.map((x) => (x.id === n.id ? { ...x, widget } : x));
  }
  async function trash(n) {
    clearTimeout(saveTimer);
    if (n.id === loadedId && dirty) await save();
    await api.del(`/api/notes/${n.id}`);
    const idx = notes.findIndex((x) => x.id === n.id);
    notes = notes.filter((x) => x.id !== n.id);
    destroyEditor();
    const next = notes[Math.min(idx, notes.length - 1)];
    selId = null;
    mobileEditing = false;
    if (next && !isMobile) open(next);
    loadDeleted().catch(() => {}); // offline
  }
  async function restore(n) {
    await api.post(`/api/notes/${n.id}/restore`);
    await Promise.all([load(), loadDeleted()]);
    showDeleted = false;
    const back = notes.find((x) => x.id === n.id);
    if (back) {
      destroyEditor();
      selId = null;
      open(back);
    }
  }
  async function purge(n) {
    if (!(await confirmDialog({ title: tr('Delete permanently?'), message: tr('"{title}" is deleted for good. This cannot be undone.', { title: n.title }), confirmLabel: tr('Delete'), danger: true }))) return;
    await api.del(`/api/notes/${n.id}?permanent=1`);
    destroyEditor();
    selId = null;
    mobileEditing = false;
    await loadDeleted();
  }
  async function toggleTrashView() {
    await leaveNote();
    destroyEditor();
    selId = null;
    showDeleted = !showDeleted;
    if (showDeleted) await loadDeleted();
  }

  // ---- toolbar ------------------------------------------------------------------------
  const chain = () => editor.chain().focus();
  const STYLES = [
    { id: 'title', label: tr('Title'), cls: 'text-lg font-bold', run: () => chain().setHeading({ level: 1 }).run(), active: () => editor.isActive('heading', { level: 1 }) },
    { id: 'heading', label: tr('Heading'), cls: 'text-base font-bold', run: () => chain().setHeading({ level: 2 }).run(), active: () => editor.isActive('heading', { level: 2 }) },
    { id: 'subheading', label: tr('Subheading'), cls: 'text-[15px] font-semibold', run: () => chain().setHeading({ level: 3 }).run(), active: () => editor.isActive('heading', { level: 3 }) },
    { id: 'body', label: tr('Body'), cls: 'text-sm', run: () => chain().setParagraph().run(), active: () => editor.isActive('paragraph') && !editor.isActive('bulletList') && !editor.isActive('orderedList') && !editor.isActive('taskList') },
    { id: 'mono', label: tr('Monostyled'), cls: 'font-mono text-[13px]', run: () => chain().toggleCodeBlock().run(), active: () => editor.isActive('codeBlock') },
    { id: 'bullet', label: tr('• Bulleted List'), cls: 'text-sm', run: () => chain().toggleBulletList().run(), active: () => editor.isActive('bulletList') },
    { id: 'number', label: tr('1. Numbered List'), cls: 'text-sm', run: () => chain().toggleOrderedList().run(), active: () => editor.isActive('orderedList') },
    { id: 'quote', label: tr('| Block Quote'), cls: 'text-sm', run: () => chain().toggleBlockquote().run(), active: () => editor.isActive('blockquote') },
  ];
  let styleMenu = $state(false);
  const is = (name, attrs) => (ui, editor ? editor.isActive(name, attrs) : false);
  const inTable = $derived((ui, !!editor && editor.isActive('table')));

  async function setLink() {
    const prev = editor.getAttributes('link').href || '';
    const url = await promptDialog({ title: prev ? tr('Edit link') : tr('Add link'), value: prev || 'https://', placeholder: 'https://…', confirmLabel: tr('Save'), message: prev ? tr('Leave empty to remove the link.') : '' });
    if (url === null) return;
    if (!url.trim() || url.trim() === 'https://') chain().extendMarkRange('link').unsetLink().run();
    else chain().extendMarkRange('link').setLink({ href: url.trim() }).run();
  }

  // ---- lifecycle ------------------------------------------------------------------------
  function flushOnHide() {
    if (document.visibilityState === 'hidden') save();
  }
  /** The unsaved text of the open note, once. */
  function takeUnsaved() {
    if (!editor || !dirty || loadedId == null) return null;
    dirty = false;
    return { url: `/api/notes/${loadedId}`, body: { title: getTitle(editor) || tr('New Note'), body: getMarkdown(editor), base } };
  }
  function flushOnUnload() {
    const u = takeUnsaved();
    if (!u) return;
    const later = () => queueMutation('PATCH', u.url, u.body); // sent the next time Daydeck is open
    const body = JSON.stringify(u.body);
    if (PHONE || !navigator.onLine || queueSize() || new Blob([body]).size > KEEPALIVE_MAX) return later();
    // keepalive lets the request finish while the page closes
    send(resolvePath(u.url), { method: 'PATCH', headers: { ...CLIENT_HEADER, 'Content-Type': 'application/json' }, body, keepalive: true }).catch(later);
  }
  // Coming back to the tab: pick up edits made on another device.
  async function refreshOnFocus() {
    if (document.visibilityState !== 'visible' || showDeleted) return;
    const fresh = await api.get('/api/notes').catch(() => null);
    if (!fresh || showDeleted || dirty || status === 'saving') return; // typing: the list follows with the save
    const cur = fresh.find((n) => n.id === loadedId);
    const old = notes.find((n) => n.id === loadedId);
    notes = fresh;
    if (!cur || !old || cur.updated_at === base || cur.body === old.body || !editor) return;
    // Changed elsewhere while it's open here without unsaved text: show that,
    // with the cursor where it was.
    const at = editor.isFocused ? editor.state.selection.anchor : null;
    await mountEditor(cur);
    if (at != null) editor?.commands.focus(Math.min(at, editor.state.doc.content.size));
  }

  // Offline changes were sent: notes created offline have their real id now.
  function onSynced(e) {
    const real = (id) => e.detail.ids[id] ?? id;
    notes = notes.map((n) => ({ ...n, id: real(n.id) }));
    if (selId !== real(selId)) {
      selId = real(selId);
      history.replaceState(null, '', `#/notes?id=${selId}`);
    }
    loadedId = real(loadedId);
    refreshOnFocus();
  }

  onMount(async () => {
    window.addEventListener('daydeck:synced', onSynced);
    document.addEventListener('visibilitychange', flushOnHide);
    document.addEventListener('visibilitychange', refreshOnFocus);
    window.addEventListener('pagehide', flushOnUnload);
    await load();
    const wanted = resolveId(new URLSearchParams(window.location.hash.split('?')[1] || '').get('id'));
    const first = notes.find((n) => String(n.id) === String(wanted)) || (!isMobile ? notes[0] : null);
    if (first) {
      selId = first.id;
      if (wanted && isMobile) mobileEditing = true;
      await mountEditor(first);
    }
  });
  onDestroy(() => {
    gone = true;
    document.removeEventListener('visibilitychange', flushOnHide);
    document.removeEventListener('visibilitychange', refreshOnFocus);
    window.removeEventListener('pagehide', flushOnUnload);
    window.removeEventListener('daydeck:synced', onSynced);
    // Another page of Daydeck. A note left empty goes, as when picking another one.
    if (editor && loadedId != null && isEmptyNote(editor) && !selectedIsDeleted(loadedId)) {
      dirty = false;
      api.del(emptyUrl(loadedId)).catch(() => {});
    }
    // A normal save, which is queued when offline.
    const u = takeUnsaved();
    if (u) api.patch(u.url, u.body).then(keptOther);
    clearTimeout(saveTimer);
    editor?.destroy();
  });

  function onKey(e) {
    // ⌘N / Ctrl+Alt+N: new note (⌘N alone opens a browser window, so both)
    if ((e.metaKey || e.ctrlKey) && e.altKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      newNote();
    }
  }

  // N: new note · /: search
  $effect(() => onRefresh(refreshOnFocus));
  $effect(() => registerShortcut('new', newNote));
  $effect(() => registerShortcut('search', () => document.getElementById('notes-search')?.focus()));
</script>

<svelte:window onkeydown={onKey} />

<div class="card flex overflow-hidden md:h-[calc(100dvh-2.5rem)] {isMobile ? 'min-h-[calc(100dvh-9rem)]' : ''}">
  <!-- Note list -->
  <aside class="flex w-full shrink-0 flex-col border-zinc-800 md:w-80 md:border-r {isMobile && mobileEditing ? 'hidden' : ''}">
    <div class="flex items-center gap-2 px-4 pb-2 pt-4">
      <h1 class="flex-1 text-xl font-bold text-zinc-100">{showDeleted ? tr('Recently Deleted') : tr('Notes')}</h1>
      {#if !showDeleted}
        <button class="btn btn-ghost !p-2 !text-amber-300 hover:!text-amber-200" onclick={newNote} title={tr('New note (⌘⌥N)')} aria-label={tr('New note')}>
          <Icon name="compose" cls="w-5 h-5" />
        </button>
      {/if}
    </div>
    <div class="px-3 pb-2">
      <label class="flex items-center gap-2 rounded-lg bg-zinc-800/70 px-2.5 py-1.5 text-zinc-500 focus-within:ring-1 focus-within:ring-zinc-600">
        <Icon name="search" cls="w-4 h-4 shrink-0" />
        <input id="notes-search" class="min-w-0 flex-1 bg-transparent text-sm text-zinc-200 placeholder-zinc-500 outline-none" placeholder={tr('Search')} bind:value={query} aria-label={tr('Search notes')} />
        {#if query}<button class="text-zinc-500 hover:text-zinc-300" aria-label={tr('Clear search')} onclick={() => (query = '')}><Icon name="x" cls="w-3.5 h-3.5" /></button>{/if}
      </label>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
      {#if loading}
        <p class="py-8 text-center text-sm text-zinc-600">{tr('Loading…')}</p>
      {:else if !filtered.length && !query && !showDeleted}
        <EmptyState
          compact
          icon="notes"
          title={unreachable ? tr('Your notes can’t be loaded right now') : tr('No notes yet')}
          text={unreachable
            ? tr('Daydeck can’t be reached. You can still write a new note: it is kept on this device and saved when the connection is back.')
            : tr('Notes with checklists, tables and links. Flag one as a widget to tick its checklist right on Today.')}
          action={{ label: tr('New note'), onclick: newNote }}
        />
      {:else if !filtered.length}
        <p class="px-3 py-8 text-center text-sm text-zinc-500">
          {query ? tr('No matching notes.') : tr('Nothing here. Deleted notes stay for 30 days.')}
        </p>
      {/if}
      {#each groups as g (g.label)}
        <p class="px-3 pb-1 pt-3 text-xs font-semibold text-zinc-400">{g.label}</p>
        {#each g.notes as n (n.id)}
          {@const active = n.id === selId}
          <button
            type="button"
            class="group block w-full rounded-lg px-3 py-2 text-left {active ? 'bg-amber-400/15' : 'hover:bg-zinc-800/50'}"
            onclick={() => open(n)}
            aria-current={active ? 'true' : undefined}
          >
            <span class="flex items-center gap-1.5">
              {#if n.widget && !showDeleted}<Icon name="checklist" cls="w-3 h-3 shrink-0 text-indigo-300" />{/if}
              <span class="truncate text-sm font-semibold {active ? 'text-zinc-50' : 'text-zinc-100'}">{n.title || tr('New Note')}</span>
            </span>
            <span class="mt-0.5 flex gap-2 text-xs">
              <span class="shrink-0 tabular-nums text-zinc-400">{shortDate(stamp(n))}</span>
              <span class="truncate text-zinc-500">{snippetOf(n) || tr('No additional text')}</span>
            </span>
          </button>
        {/each}
      {/each}
    </div>

    <button
      type="button"
      class="flex items-center gap-2 border-t border-zinc-800 px-4 py-2.5 text-left text-[13px] text-zinc-400 hover:text-zinc-200"
      onclick={toggleTrashView}
    >
      {#if showDeleted}
        <Icon name="chevronLeft" cls="w-4 h-4" /> {tr('All notes')}
      {:else}
        <Icon name="trash" cls="w-4 h-4" /> {tr('Recently Deleted')}
      {/if}
    </button>
  </aside>

  <!-- Editor -->
  <section class="relative flex min-w-0 flex-1 flex-col {isMobile && !mobileEditing ? 'hidden' : ''}">
    {#if selected}
      <div class="flex items-center gap-1 overflow-x-auto border-b border-zinc-800 px-2 py-1.5 [scrollbar-width:none]">
        {#if isMobile}
          <button class="btn btn-ghost !px-1.5 !text-amber-300" onclick={async () => { await leaveNote(); mobileEditing = false; destroyEditor(); selId = null; }} aria-label={tr('Back to notes')}>
            <Icon name="chevronLeft" cls="w-5 h-5" /> {tr('Notes')}
          </button>
        {/if}
        {#if inTrash}
          <span class="px-2 text-[13px] text-zinc-500">{tr('Deleted notes can\'t be edited.')}</span>
          <span class="flex-1"></span>
          <button class="btn btn-ghost text-[13px] !text-amber-300" onclick={() => restore(selected)}><Icon name="restore" cls="w-4 h-4" /> {tr('Recover')}</button>
          <button class="btn btn-ghost text-[13px] !text-rose-400" onclick={() => purge(selected)}>{tr('Delete permanently')}</button>
        {:else}
          <div class="relative">
            <button class="tool" title={tr('Text style')} aria-label={tr('Text style')} aria-expanded={styleMenu} onclick={() => (styleMenu = !styleMenu)}>
              <Icon name="textFormat" cls="w-[18px] h-[18px]" />
            </button>
          </div>
          <button class="tool" class:on={is('taskList')} title={tr('Checklist (⇧⌘L)')} aria-label={tr('Checklist')} onclick={() => chain().toggleTaskList().run()}><Icon name="checklist" cls="w-[18px] h-[18px]" /></button>
          <button class="tool" class:on={inTable} title={tr('Table (⌥⌘T)')} aria-label={tr('Table')} onclick={() => (inTable ? null : chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}><Icon name="table" cls="w-[18px] h-[18px]" /></button>
          <span class="mx-1 h-5 w-px shrink-0 bg-zinc-800"></span>
          <button class="tool" class:on={is('bold')} title={tr('Bold (⌘B)')} aria-label={tr('Bold')} onclick={() => chain().toggleBold().run()}><Icon name="bold" cls="w-4 h-4" /></button>
          <button class="tool" class:on={is('italic')} title={tr('Italic (⌘I)')} aria-label={tr('Italic')} onclick={() => chain().toggleItalic().run()}><Icon name="italic" cls="w-4 h-4" /></button>
          <button class="tool" class:on={is('underline')} title={tr('Underline (⌘U)')} aria-label={tr('Underline')} onclick={() => chain().toggleUnderline().run()}><Icon name="underline" cls="w-4 h-4" /></button>
          <button class="tool" class:on={is('strike')} title={tr('Strikethrough (⇧⌘X)')} aria-label={tr('Strikethrough')} onclick={() => chain().toggleStrike().run()}><Icon name="strike" cls="w-4 h-4" /></button>
          <button class="tool" class:on={is('link')} title={tr('Link (⌘-click opens it)')} aria-label={tr('Link')} onclick={setLink}><Icon name="link" cls="w-4 h-4" /></button>
          <span class="flex-1"></span>
          <span class="hidden shrink-0 px-2 text-xs sm:inline {status === 'error' ? 'text-amber-300' : 'text-zinc-500'}" role="status">
            {status === 'error' ? tr('Not saved yet — retrying') : status === 'saving' ? tr('Saving…') : ''}
          </span>
          <button class="tool" class:on={!!selected.widget} title={selected.widget ? tr('Shown in the Note checklist widget') : tr('Show in the Note checklist widget')} aria-label={tr('Show in Today widget')} aria-pressed={!!selected.widget} onclick={() => toggleWidget(selected)}><Icon name="today" cls="w-4 h-4" /></button>
          <button class="tool" class:on={!!selected.pinned} title={selected.pinned ? tr('Unpin') : tr('Pin')} aria-label={selected.pinned ? tr('Unpin note') : tr('Pin note')} aria-pressed={!!selected.pinned} onclick={() => togglePin(selected)}><Icon name="pin" cls="w-4 h-4" /></button>
          <button class="tool hover:!text-rose-400" title={tr('Delete')} aria-label={tr('Delete note')} onclick={() => trash(selected)}><Icon name="trash" cls="w-4 h-4" /></button>
        {/if}
      </div>

      {#if styleMenu && !inTrash}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div class="fixed inset-0 z-30" role="presentation" onclick={() => (styleMenu = false)}></div>
        <div class="absolute z-40 ml-2 mt-11 w-56 rounded-xl bg-zinc-800 p-1.5 shadow-2xl ring-1 ring-zinc-700" role="menu">
          {#each STYLES as s (s.id)}
            {@const on = (ui, editor && s.active())}
            <button
              type="button"
              role="menuitemradio"
              aria-checked={on}
              class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-zinc-100 hover:bg-zinc-700/70 {s.cls}"
              onclick={() => {
                s.run();
                styleMenu = false;
              }}
            >
              <span class="w-4 shrink-0 text-amber-300">{on ? '✓' : ''}</span>{s.label}
            </button>
          {/each}
        </div>
      {/if}

      {#if inTable && !inTrash}
        <div class="flex flex-wrap items-center gap-1 border-b border-zinc-800 bg-zinc-900/60 px-3 py-1 text-xs">
          <span class="mr-1 text-zinc-500">{tr('Table')}</span>
          <button class="tbl" onclick={() => chain().addRowAfter().run()}>{tr('+ Row')}</button>
          <button class="tbl" onclick={() => chain().addColumnAfter().run()}>{tr('+ Column')}</button>
          <button class="tbl" onclick={() => chain().deleteRow().run()}>{tr('− Row')}</button>
          <button class="tbl" onclick={() => chain().deleteColumn().run()}>{tr('− Column')}</button>
          <button class="tbl" onclick={() => chain().toggleHeaderRow().run()}>{tr('Header row')}</button>
          <button class="tbl !text-rose-400" onclick={() => chain().deleteTable().run()}>{tr('Delete table')}</button>
        </div>
      {/if}

      <div class="min-h-0 flex-1 overflow-y-auto">
        <p class="pt-4 text-center text-xs text-zinc-500">
          {inTrash ? tr('Deleted {longDate}', { longDate: longDate(selected.deleted_at) }) : longDate(selected.updated_at || selected.created_at)}
        </p>
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div class="mx-auto max-w-3xl px-5 pb-24 pt-3 sm:px-8" role="presentation" onclick={(e) => e.target === e.currentTarget && !inTrash && focusEnd()}>
          <div bind:this={editorEl}></div>
        </div>
      </div>
    {:else if !loading}
      <div class="grid flex-1 place-items-center p-8 text-center">
        <div>
          <p class="text-sm text-zinc-500">{showDeleted ? tr('Select a note to recover or delete it.') : notes.length ? tr('Select a note') : tr('No notes yet')}</p>
          {#if !showDeleted}
            <button class="btn btn-ghost mt-2 text-sm !text-amber-300" onclick={newNote}><Icon name="compose" cls="w-4 h-4" /> {tr('New note')}</button>
          {/if}
        </div>
      </div>
    {/if}
  </section>
</div>

<style>
  .tool {
    display: inline-grid;
    place-items: center;
    flex: none;
    height: 2rem;
    min-width: 2rem;
    padding: 0 0.35rem;
    border-radius: 0.5rem;
    color: var(--dd-zinc-400);
  }
  .tool:hover {
    color: var(--dd-zinc-100);
    background: color-mix(in srgb, var(--dd-zinc-800) 70%, transparent);
  }
  .tool.on {
    color: #f5c518;
    background: rgb(245 197 24 / 0.12);
  }
  .tbl {
    border-radius: 0.375rem;
    padding: 0.2rem 0.5rem;
    color: var(--dd-zinc-300);
  }
  .tbl:hover {
    background: var(--dd-zinc-800);
    color: var(--dd-zinc-100);
  }
</style>
