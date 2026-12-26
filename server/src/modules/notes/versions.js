// The same note was written on two devices: the text that would be replaced is
// kept as a note of its own. Used when a note is saved (routes.js) and by full
// sync (sync/engine.js).

/** The extra note { title, body } for `cur`, about to become `next` — or null when nothing would be lost. */
export function otherVersion(cur, next) {
  const theirs = String(cur.body ?? '').trim();
  if (!theirs || theirs === '#' || String(next ?? '').includes(theirs)) return null;
  const title = `${cur.title} (other version)`;
  // The first line of a note is its title (Notes editor).
  const first = String(cur.body).split('\n', 1)[0];
  const body = first.replace(/^#+\s*/, '').trim() === cur.title ? `# ${title}${String(cur.body).slice(first.length)}` : cur.body;
  return { title, body };
}

/** Only boxes were ticked: nothing to keep a second note for. */
export const sameButTicks = (a, b) => {
  const plain = (s) => String(s ?? '').replace(/^([ \t]*[-*] \[)[ xX]\]/gm, '$1 ]');
  return plain(a) === plain(b);
};
