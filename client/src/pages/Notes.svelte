<script>
  import { onMount, onDestroy, tick } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { mdInline } from '../lib/md.js';
  import { fmtDate } from '../lib/util.js';

  let notes = $state([]);
  let loading = $state(true);
  let selId = $state(null);
  let draftTitle = $state('');
  let draftBody = $state('');
  let dirty = $state(false);
  let saving = $state(false);
  let flash = $state('');
  let rootEl = $state(null);

  const selected = $derived(notes.find((n) => n.id === selId) || null);

  /* ---------- WYSIWYG editor ----------
   * The editor is one contenteditable block per line; markdown syntax is
   * rendered on load and never shown. On every input the DOM is serialized
   * back into markdown, so the saved body stays plain markdown (widgets,
   * snippets and the API keep working unchanged). Storage mapping:
   * bold -> **text**, underline -> ++text++, checkbox -> "- [ ] text".
   */

  const KINDS = ['h1', 'h2', 'h3', 'li', 'cb'];

  // Last selection that was inside the editor. Toolbar taps (especially on
  // touch devices) can blur the editor and drop the selection; we restore
  // from this so Bold/Underline/Checkbox always act on the line the user
  // was just working on.
  let savedRange = null;
  // Mirror of the caret context for toolbar active states.
  let caretKind = $state('');
  let caretBold = $state(false);
  let caretUnderline = $state(false);
  function refreshCaretKind() {
    const s = window.getSelection();
    const inRoot = s && s.rangeCount && rootEl && rootEl.contains(s.anchorNode);
    const div = inRoot ? caretWz() : null;
    caretKind = div && rootEl.contains(div) ? lineKind(div) : '';
    try {
      caretBold = !!(inRoot && document.queryCommandState('bold'));
      caretUnderline = !!(inRoot && document.queryCommandState('underline'));
    } catch {
      caretBold = caretUnderline = false;
    }
  }
  function onSelChange() {
    const s = window.getSelection();
    if (!s || !s.rangeCount || !rootEl) return;
    const r = s.getRangeAt(0);
    if (rootEl.contains(r.startContainer) && rootEl.contains(r.endContainer)) {
      savedRange = r.cloneRange();
      refreshCaretKind();
    }
  }
  function restoreSel() {
    const s = window.getSelection();
    if (s && s.rangeCount && rootEl && rootEl.contains(s.anchorNode)) return true;
    if (!savedRange || !rootEl || !rootEl.contains(savedRange.startContainer)) return false;
    rootEl.focus();
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
    return true;
  }

  async function load() {
    notes = await api.get('/api/notes');
    if (!selId && notes.length) {
      selId = notes[0].id;
      draftTitle = notes[0].title;
      draftBody = notes[0].body;
    }
    loading = false;
    await tick();
    renderAll();
  }
  onMount(() => {
    load();
    document.addEventListener('selectionchange', onSelChange);
  });

  async function select(n) {
    if (dirty && selId !== n.id) {
      if (!confirm('Discard unsaved changes?')) return;
    }
    selId = n.id;
    draftTitle = n.title;
    draftBody = n.body;
    dirty = false;
    await tick();
    renderAll();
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
      if (updated && !updated.queued) notes = notes.map((n) => (n.id === id ? updated : n));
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
    document.removeEventListener('selectionchange', onSelChange);
    clearTimeout(saveTimer);
    if (dirty && selId) {
      api.patch(`/api/notes/${selId}`, { title: draftTitle.trim() || 'Untitled', body: draftBody }).catch(() => {});
    }
  });

  async function create() {
    const n = await api.post('/api/notes', { title: 'Untitled', body: '' });
    if (n.queued) {
      flash = 'Offline — creating notes needs the server';
      setTimeout(() => (flash = ''), 2500);
      return;
    }
    notes = [n, ...notes];
    selId = n.id;
    draftTitle = n.title;
    draftBody = n.body;
    dirty = false;
    await tick();
    renderAll();
    rootEl?.querySelector('.wz')?.focus();
  }

  async function togglePin(n) {
    const updated = await api.patch(`/api/notes/${n.id}`, { pinned: !n.pinned });
    if (updated && !updated.queued) notes = notes.map((x) => (x.id === n.id ? updated : x));
    notes.sort((a, b) => (b.pinned - a.pinned) || String(b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
  }

  async function toggleWidget(n) {
    const updated = await api.patch(`/api/notes/${n.id}`, { widget: !n.widget });
    if (updated && !updated.queued) notes = notes.map((x) => (x.id === n.id ? updated : x));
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

  /* ---------- WYSIWYG editor ----------
   * The editor is one contenteditable block per line; markdown syntax is
   * rendered on load and never shown. On every input the DOM is serialized
   * back into markdown, so the saved body stays plain markdown (widgets,
   * snippets and the API keep working unchanged).
   */

  const CHECK_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" class="w-3 h-3"><path d="m5 13 4 4L19 7"/></svg>';

  function bodyToHtml(body) {
    const ls = String(body || '').split('\n');
    return ls
      .map((l) => {
        let m;
        if (!l.trim()) return '<div class="wz p"><br></div>';
        if ((m = l.match(/^[-*] \[([ xX])\] (.*)$/))) {
          const on = m[1] !== ' ';
          return `<div class="wz cb${on ? ' checked' : ''}"><span class="wz-box" contenteditable="false">${on ? CHECK_SVG : ''}</span><span class="wz-text">${m[2] ? mdInline(m[2]) : '<br>'}</span></div>`;
        }
        if ((m = l.match(/^### (.*)$/))) return `<div class="wz h3">${mdInline(m[1])}</div>`;
        if ((m = l.match(/^## (.*)$/))) return `<div class="wz h2">${mdInline(m[1])}</div>`;
        if ((m = l.match(/^# (.*)$/))) return `<div class="wz h1">${mdInline(m[1])}</div>`;
        if ((m = l.match(/^[-*] (.*)$/))) return `<div class="wz li">${mdInline(m[1])}</div>`;
        return `<div class="wz p">${mdInline(l)}</div>`;
      })
      .join('');
  }

  function renderAll() {
    if (!rootEl) return;
    rootEl.innerHTML = bodyToHtml(draftBody);
  }

  function inlineToMd(node) {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) {
        out += n.nodeValue.replace(/\u00a0/g, ' ');
        continue;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      if (n.classList && n.classList.contains('wz-box')) continue;
      const nn = n.nodeName;
      if (nn === 'BR') continue;
      if (nn === 'B' || nn === 'STRONG') out += '**' + inlineToMd(n) + '**';
      else if (nn === 'I' || nn === 'EM') out += '*' + inlineToMd(n) + '*';
      else if (nn === 'U' || nn === 'INS') out += '++' + inlineToMd(n) + '++';
      else if (nn === 'CODE') out += '`' + n.textContent + '`';
      else if (nn === 'A') {
        const href = n.getAttribute('href') || '';
        out += href ? `[${inlineToMd(n)}](${href})` : inlineToMd(n);
      } else if (nn === 'DIV' || nn === 'P') out += ' ' + inlineToMd(n);
      else out += inlineToMd(n); // span/font and other pasted wrappers
    }
    return out;
  }

  function lineKind(div) {
    for (const k of KINDS) if (div.classList.contains(k)) return k;
    return 'p';
  }

  function bodyFromDOM() {
    const out = [];
    for (const el of rootEl.childNodes) {
      if (el.nodeType === Node.ELEMENT_NODE && el.classList.contains('wz')) {
        const kind = lineKind(el);
        const text = inlineToMd(el).replace(/\n/g, ' ').trimEnd();
        if (kind === 'cb') out.push(`- [${el.classList.contains('checked') ? 'x' : ' '}] ${text}`);
        else if (kind === 'h1') out.push(text ? '# ' + text : '');
        else if (kind === 'h2') out.push(text ? '## ' + text : '');
        else if (kind === 'h3') out.push(text ? '### ' + text : '');
        else if (kind === 'li') out.push(text ? '- ' + text : '');
        else out.push(text);
      } else {
        const stray = (el.textContent || '').trim();
        if (stray) out.push(stray);
      }
    }
    return out.join('\n');
  }

  function afterDomChange() {
    draftBody = bodyFromDOM();
    markDirty();
  }

  function caretWz() {
    const s = window.getSelection();
    if (!s || !s.rangeCount) return null;
    const n = s.anchorNode;
    const el = n && (n.nodeType === Node.TEXT_NODE ? n.parentElement : n);
    return el && el.closest ? el.closest('.wz') : null;
  }

  function mkLineEl(kind) {
    const d = document.createElement('div');
    d.className = 'wz ' + kind;
    if (kind === 'cb') {
      const b = document.createElement('span');
      b.className = 'wz-box';
      b.setAttribute('contenteditable', 'false');
      const t = document.createElement('span');
      t.className = 'wz-text';
      t.innerHTML = '<br>';
      d.append(b, t);
    } else {
      d.innerHTML = '<br>';
    }
    return d;
  }

  function focusStart(el) {
    el.focus();
    const r = document.createRange();
    r.setStart(el, 0);
    r.collapse(true);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  function focusEnd(el) {
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  function onInput() {
    afterDomChange();
    applyLineShortcuts();
    applyInlineTyping();
    refreshCaretKind();
  }

  // Markdown shortcuts applied live while typing (the syntax disappears):
  // "# "/"## "/"### " -> heading, "[] " or "[ ] " -> checkbox line.
  function applyLineShortcuts() {
    const div = caretWz();
    if (!div || !rootEl.contains(div)) return;
    if (lineKind(div) !== 'p') return;
    const text = inlineToMd(div);
    const hm = text.match(/^(#{1,3}) (.+)$/);
    if (hm) {
      div.className = 'wz h' + hm[1].length;
      div.innerHTML = mdInline(hm[2]);
      focusEnd(div);
      afterDomChange();
      return;
    }
    const cm = text.match(/^\[\s?\]\s(.*)$/);
    if (cm) {
      div.className = 'wz cb';
      const b = document.createElement('span');
      b.className = 'wz-box';
      b.setAttribute('contenteditable', 'false');
      const t = document.createElement('span');
      t.className = 'wz-text';
      t.innerHTML = cm[1] ? mdInline(cm[1]) : '<br>';
      div.replaceChildren(b, t);
      focusEnd(t);
      afterDomChange();
    }
  }

  // Typing "**bold**" or "++underlined++" converts the moment the closing
  // marker is finished — the user never sees markdown inside the editor.
  function applyInlineTyping() {
    const s = window.getSelection();
    if (!s || !s.rangeCount || !s.isCollapsed) return;
    const node = s.anchorNode;
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    if (s.anchorOffset !== node.nodeValue.length) return;
    const parent = node.parentElement;
    if (!parent) return;
    if (parent.closest('code')) return;
    const div = parent.closest ? parent.closest('.wz') : null;
    if (!div || !rootEl.contains(div)) return;
    const t = node.nodeValue;
    let m;
    // bold: convert inside underline/italic, but not inside already-bold text
    if ((m = t.match(/^(.*)\*\*([^*\n]+)\*\*$/)) && !parent.closest('b,strong')) wrapTyped(node, m, 'strong');
    // underline: convert inside bold, but not inside already-underlined text
    else if ((m = t.match(/^(.*)\+\+([^+\n]+)\+\+$/)) && !parent.closest('u,ins')) wrapTyped(node, m, 'u');
  }

  function wrapTyped(node, m, tag) {
    const strong = document.createElement(tag);
    strong.textContent = m[2];
    node.nodeValue = m[1];
    node.after(strong);
    const r = document.createRange();
    r.setStartAfter(strong);
    r.collapse(true);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    afterDomChange();
  }

  function onKeydown(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyFormat('bold');
      return;
    }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'u') {
      e.preventDefault();
      applyFormat('underline');
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault(); // keep blocks flat: Enter always starts the next line
      insertNextLine();
      return;
    }
    if (e.key === 'Backspace') {
      backspaceEmptyLine(e);
      return;
    }
  }

  // Enter continues the current block type (iOS Notes behaviour):
  // checkbox -> next checkbox (empty checkbox ends the list), bullet -> bullet.
  function insertNextLine() {
    const div = caretWz();
    if (!div) return;
    const k = lineKind(div);
    if (k === 'cb') {
      const txt = div.querySelector('.wz-text');
      if (!(txt?.textContent || '').trim()) {
        const nd = mkLineEl('p');
        div.replaceWith(nd);
        focusStart(nd);
        afterDomChange();
        return;
      }
      const nd = mkLineEl('cb');
      div.after(nd);
      focusStart(nd);
      afterDomChange();
      return;
    }
    const nd = mkLineEl(k === 'li' ? 'li' : 'p');
    div.after(nd);
    focusStart(nd);
    afterDomChange();
  }

  // Backspace on an empty line steps the block type down (h->p, cb->p) or
  // removes the line entirely when it is already a plain empty paragraph.
  function backspaceEmptyLine(e) {
    const div = caretWz();
    if (!div) return;
    const k = lineKind(div);
    const txt = (k === 'cb' ? div.querySelector('.wz-text')?.textContent : div.textContent) || '';
    if (txt.trim()) return;
    e.preventDefault();
    if (k === 'p') {
      const prev = div.previousElementSibling;
      if (!prev || !rootEl.querySelectorAll('.wz').length || rootEl.querySelectorAll('.wz').length <= 1) return;
      div.remove();
      focusEnd(prev);
    } else {
      const nd = mkLineEl('p');
      div.replaceWith(nd);
      focusStart(nd);
    }
    afterDomChange();
  }

  function onRootClick(e) {
    const box = e.target && e.target.closest ? e.target.closest('.wz-box') : null;
    if (!box) return;
    e.preventDefault();
    const div = box.closest('.wz');
    const on = div.classList.toggle('checked');
    box.innerHTML = on ? CHECK_SVG : '';
    afterDomChange();
  }

  function onPaste(e) {
    // plain text only: keeps the block model clean, pasted markdown stays literal
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') || '';
    document.execCommand('insertText', false, text);
  }

  // execCommand can restructure blocks (e.g. moving text out of the .wz-text
  // span when a whole line is selected). Rebuild those rows so the box/text
  // structure stays canonical; no text is lost (markdown round-trip) and the
  // caret is restored at the same text offset so the user keeps typing.
  function normalizeRows() {
    for (const div of rootEl.querySelectorAll('.wz.cb')) {
      const box = div.querySelector('.wz-box');
      const text = div.querySelector('.wz-text');
      if (!box || !text) continue;
      let broken = false;
      for (const n of div.childNodes) {
        if (n !== box && n !== text) { broken = true; break; }
      }
      if (broken) {
        const offset = caretOffsetIn(div);
        const md = inlineToMd(div);
        text.innerHTML = md ? mdInline(md) : '<br>';
        div.replaceChildren(box, text);
        if (offset >= 0) setCaretOffset(text, offset);
      }
    }
  }

  // Caret position as a plain text offset inside el (-1 if caret is not in el).
  function caretOffsetIn(el) {
    const s = window.getSelection();
    if (!s || !s.rangeCount) return -1;
    const r = s.getRangeAt(0);
    if (!el.contains(r.startContainer)) return -1;
    const pre = r.cloneRange();
    pre.selectNodeContents(el);
    pre.setEnd(r.startContainer, r.startOffset);
    return pre.toString().length;
  }

  function setCaretOffset(el, offset) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let rest = offset;
    let n;
    while ((n = walker.nextNode())) {
      if (rest <= n.nodeValue.length) {
        const r = document.createRange();
        r.setStart(n, rest);
        r.collapse(true);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
        return;
      }
      rest -= n.nodeValue.length;
    }
    focusEnd(el);
  }

  // Bold/Underline via toolbar button or shortcut. Works even if tapping the
  // button blurred the editor: the last editor selection is restored first.
  function applyFormat(cmd) {
    if (!rootEl) return;
    restoreSel();
    const s = window.getSelection();
    if (!s || !s.rangeCount || !rootEl.contains(s.anchorNode)) return;
    document.execCommand('styleWithCSS', false, false);
    document.execCommand(cmd);
    normalizeRows();
    afterDomChange();
    refreshCaretKind();
  }

  // Checkbox button: toggles ONLY the current line (iOS Notes behaviour).
  // p/li/h -> checkbox line, checkbox -> plain line; caret is preserved.
  function toggleCheckboxLine() {
    if (!rootEl) return;
    restoreSel();
    const div = caretWz();
    if (!div || !rootEl.contains(div)) return;
    const k = lineKind(div);
    const offset = Math.max(caretOffsetIn(div), 0);
    if (k === 'cb') {
      const txt = div.querySelector('.wz-text');
      const nd = mkLineEl('p');
      nd.innerHTML = txt && txt.innerHTML && txt.innerHTML !== '<br>' ? txt.innerHTML : '<br>';
      div.replaceWith(nd);
      setCaretOffset(nd, offset);
    } else {
      const nd = mkLineEl('cb');
      const t = nd.querySelector('.wz-text');
      t.innerHTML = (div.textContent || '').trim() ? div.innerHTML : '<br>';
      div.replaceWith(nd);
      setCaretOffset(t, offset);
    }
    afterDomChange();
    refreshCaretKind();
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
            {n.body.replace(/[#*`+>\-\[\]()]/g, '').trim().slice(0, 60) || 'Empty'}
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
            <button
              type="button"
              class="btn text-xs {caretBold ? 'bg-zinc-700/60 text-zinc-100 ring-1 ring-zinc-500/60' : 'btn-ghost'}"
              title="Bold (or Ctrl/Cmd+B)"
              aria-label="Bold"
              aria-pressed={caretBold}
              onpointerdown={(e) => e.preventDefault()}
              onmousedown={(e) => e.preventDefault()}
              onclick={() => applyFormat('bold')}
            >
              <span class="font-bold">B</span>
            </button>
            <button
              type="button"
              class="btn text-xs {caretUnderline ? 'bg-zinc-700/60 text-zinc-100 ring-1 ring-zinc-500/60' : 'btn-ghost'}"
              title="Underline (or Ctrl/Cmd+U)"
              aria-label="Underline"
              aria-pressed={caretUnderline}
              onpointerdown={(e) => e.preventDefault()}
              onmousedown={(e) => e.preventDefault()}
              onclick={() => applyFormat('underline')}
            >
              <span class="underline">U</span>
            </button>
            <button
              type="button"
              class="btn text-xs {caretKind === 'cb'
                ? 'bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/50'
                : 'btn-ghost'}"
              title="Checkbox for the current line"
              aria-label="Checkbox"
              aria-pressed={caretKind === 'cb'}
              onpointerdown={(e) => e.preventDefault()}
              onmousedown={(e) => e.preventDefault()}
              onclick={toggleCheckboxLine}
            >
              <Icon name="checklist" cls="w-3.5 h-3.5" />
              Check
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
            <button class="btn btn-primary text-xs" onclick={save} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save'}</button>
          </span>
        </div>
        <div class="relative mt-2 flex-1 min-h-0 overflow-y-auto bg-zinc-950/50 rounded-lg p-3 ring-1 ring-zinc-800/60 focus-within:ring-indigo-500/60">
          <div
            class="wz-root min-h-full text-sm leading-6 text-zinc-300 outline-none"
            contenteditable="true"
            spellcheck="false"
            bind:this={rootEl}
            oninput={onInput}
            onkeydown={onKeydown}
            onclick={onRootClick}
            onpaste={onPaste}
            aria-label="Note content"
          ></div>
          {#if draftBody.trim() === ''}
            <p class="pointer-events-none absolute inset-x-3 top-3 text-sm text-zinc-600">
              Write freely — formatting stays invisible. “B”/“U” bold or underline the selection, the “Check” button makes
              the current line a checkbox, “# ” makes a heading, Enter continues the list.
            </p>
          {/if}
        </div>
      </div>
    {:else}
      <div class="card grid place-items-center text-zinc-600 text-sm">Select a note or create a new one.</div>
    {/if}
  </div>
  {/if}
</div>

<style>
  .wz {
    min-height: 1.5em;
    word-break: break-word;
    white-space: pre-wrap;
  }
  .wz.h1 {
    font-size: 1.15rem;
    font-weight: 700;
    color: rgb(244 244 245);
    margin-top: 0.4em;
  }
  .wz.h2 {
    font-size: 1.05rem;
    font-weight: 600;
    color: rgb(244 244 245);
    margin-top: 0.35em;
  }
  .wz.h3 {
    font-size: 0.95rem;
    font-weight: 600;
    color: rgb(228 228 231);
    margin-top: 0.3em;
  }
  .wz.li {
    position: relative;
    padding-left: 1.15em;
  }
  .wz.li::before {
    content: '•';
    position: absolute;
    left: 0.2em;
    color: rgb(113 113 122);
  }
  .wz.cb {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
  }
  .wz-text {
    flex: 1 1 auto;
    min-width: 0;
  }
  .wz.cb.checked .wz-text {
    text-decoration: line-through;
    color: rgb(113 113 122);
  }
  .wz-box {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    margin-top: 3px;
    border-radius: 9999px;
    box-shadow: inset 0 0 0 1px rgb(63 63 70);
    cursor: pointer;
    color: transparent;
  }
  .wz-box:hover {
    box-shadow: inset 0 0 0 1px rgb(52 211 153);
  }
  .wz.cb.checked .wz-box {
    background: rgb(16 185 129 / 0.3);
    box-shadow: inset 0 0 0 1px rgb(52 211 153);
    color: rgb(110 231 183);
  }
  :global(.light) .wz.h1,
  :global(.light) .wz.h2 {
    color: rgb(24 24 27);
  }
  :global(.light) .wz.h3 {
    color: rgb(39 39 42);
  }
</style>
