/** Tiny, safe markdown renderer (no library). Input is HTML-escaped first. */
const escapeMd = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/** Inline markdown only (code/bold/italic/links) -> HTML. Input is escaped. */
export function mdInline(src) {
  let s = escapeMd(src);
  s = s.replace(/`([^`\n]+)`/g, '<code class="rounded bg-zinc-800 px-1 py-0.5 text-[13px] text-indigo-300">$1</code>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong class="text-zinc-100">$1</strong>');
  s = s.replace(/\+\+([^+\n]+)\+\+/g, '<u>$1</u>');
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  s = s.replace(
    /\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener" class="text-indigo-400 underline underline-offset-2 hover:text-indigo-300">$1</a>'
  );
  return s;
}

export function md(src) {
  let s = escapeMd(src);

  s = s.replace(/`([^`\n]+)`/g, '<code class="rounded bg-zinc-800 px-1 py-0.5 text-[13px] text-indigo-300">$1</code>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong class="text-zinc-100">$1</strong>');
  s = s.replace(/\+\+([^+\n]+)\+\+/g, '<u>$1</u>');
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  s = s.replace(
    /\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener" class="text-indigo-400 underline underline-offset-2 hover:text-indigo-300">$1</a>'
  );
  s = s.replace(/^### (.*)$/gm, '<h3 class="text-sm font-semibold text-zinc-100 mt-4 mb-1">$1</h3>');
  s = s.replace(/^## (.*)$/gm, '<h2 class="text-base font-semibold text-zinc-100 mt-4 mb-1">$1</h2>');
  s = s.replace(/^# (.*)$/gm, '<h1 class="text-lg font-bold text-zinc-100 mt-4 mb-2">$1</h1>');
  // Interactive checklist items: - [ ] / - [x]  (data-idx = index among checkbox lines)
  let cbIdx = -1;
  s = s.replace(/^[ \t]*[-*] \[( |x|X)\] (.*)$/gm, (_m, on, text) => {
    cbIdx++;
    const checked = on !== ' ';
    const box = checked
      ? '<span class="absolute inset-0 flex items-center justify-center"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" class="w-3 h-3"><path d="m5 13 4 4L19 7"/></svg></span>'
      : '';
    return `<li class="leading-6 flex items-start gap-2 list-none -ml-5" data-checkbox="${cbIdx}"><button type="button" data-cb="${cbIdx}" aria-label="toggle" class="relative mt-1 h-4 w-4 shrink-0 cursor-pointer rounded ring-1 ${checked ? 'bg-emerald-500/30 ring-emerald-400 text-emerald-300' : 'ring-zinc-600 hover:ring-emerald-400'}">${box}</button><span class="${checked ? 'text-zinc-500 line-through' : ''}">${text}</span></li>`;
  });
  s = s.replace(/^[ \t]*[-*] (.*)$/gm, '<li class="leading-6">$1</li>');

  const lines = s.split('\n');
  const out = [];
  let para = [];
  let inList = false;

  const flushPara = () => {
    if (para.length) {
      out.push(`<p class="leading-6">${para.join('<br/>')}</p>`);
      para = [];
    }
  };
  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    if (!line.trim()) {
      flushPara();
      closeList();
      continue;
    }
    if (/^<h\d/.test(line)) {
      flushPara();
      closeList();
      out.push(line);
      continue;
    }
    if (/^<li/.test(line)) {
      flushPara();
      if (!inList) {
        out.push('<ul class="list-disc pl-5 space-y-0.5">');
        inList = true;
      }
      out.push(line);
      continue;
    }
    closeList();
    para.push(line);
  }
  flushPara();
  closeList();
  return out.join('\n');
}
