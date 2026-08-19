/** Tiny, safe markdown renderer (no library). Input is HTML-escaped first. */
export function md(src) {
  let s = String(src ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  s = s.replace(/`([^`\n]+)`/g, '<code class="rounded bg-zinc-800 px-1 py-0.5 text-[13px] text-indigo-300">$1</code>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong class="text-zinc-100">$1</strong>');
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  s = s.replace(
    /\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener" class="text-indigo-400 underline underline-offset-2 hover:text-indigo-300">$1</a>'
  );
  s = s.replace(/^### (.*)$/gm, '<h3 class="text-sm font-semibold text-zinc-100 mt-4 mb-1">$1</h3>');
  s = s.replace(/^## (.*)$/gm, '<h2 class="text-base font-semibold text-zinc-100 mt-4 mb-1">$1</h2>');
  s = s.replace(/^# (.*)$/gm, '<h1 class="text-lg font-bold text-zinc-100 mt-4 mb-2">$1</h1>');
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
    if (line.startsWith('<li>')) {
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
