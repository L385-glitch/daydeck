// The Notes editor: Tiptap (ProseMirror) configured like Apple Notes.
//
// Notes are still stored as Markdown (via tiptap-markdown), so the Today
// widgets and the checklist API keep reading "- [ ] item" lines. Formatting
// Markdown has no syntax for (underline, merged table cells) is stored as
// inline HTML. The first line of a note is its title.
import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { tr } from '../i18n/index.js';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { Markdown } from 'tiptap-markdown';

/** Apple Notes keyboard shortcuts on top of Tiptap's own (⌘B, ⌘I, ⌘U, ⌘Z …). */
const NotesShortcuts = Extension.create({
  name: 'notesShortcuts',
  addKeyboardShortcuts() {
    const e = () => this.editor;
    return {
      'Mod-Shift-t': () => e().chain().focus().setHeading({ level: 1 }).run(), // Title
      'Mod-Shift-h': () => e().chain().focus().setHeading({ level: 2 }).run(), // Heading
      'Mod-Shift-j': () => e().chain().focus().setHeading({ level: 3 }).run(), // Subheading
      'Mod-Shift-b': () => e().chain().focus().setParagraph().run(), // Body
      'Mod-Shift-m': () => e().chain().focus().toggleCodeBlock().run(), // Monostyled
      'Mod-Shift-l': () => e().chain().focus().toggleTaskList().run(), // Checklist
      'Mod-Alt-t': () => e().chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), // Table
    };
  },
});

/** Older Daydeck notes wrote underline as ++text++. */
const legacy = (md) => String(md || '').replace(/\+\+([^+\n]+)\+\+/g, '<u>$1</u>');

/** Plain text of a heading/paragraph markdown line, for comparing titles. */
const plainLine = (line) =>
  String(line || '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_~`]/g, '')
    .trim();

/**
 * Markdown to load for a note. Notes from before this editor kept the title
 * separately: it becomes the note's first line.
 */
export function noteMarkdown(note) {
  const body = legacy(note.body);
  if (!body.trim() || body.trim() === '#') return '# '; // a new, empty note: just the title line
  const first = body.split('\n').find((l) => l.trim()) || '';
  if (!note.title || note.title === 'Untitled' || note.title === 'New Note' || plainLine(first) === note.title.trim()) return body;
  return `# ${note.title}\n\n${body}`;
}

export function createNoteEditor(element, { markdown = '', editable = true, onUpdate, onSelection } = {}) {
  const editor = new Editor({
    element,
    editable,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline,
      Link.configure({ openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } }),
      Placeholder.configure({
        includeChildren: true,
        placeholder: ({ node, pos }) => (pos === 0 ? 'Title' : node.type.name === 'paragraph' ? '' : ''),
      }),
      TaskList,
      TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node) => tr('Tick “{text}”', { text: node.textContent }) } }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Markdown.configure({ html: true, tightLists: true, linkify: true, transformPastedText: true, transformCopiedText: false }),
      NotesShortcuts,
    ],
    content: legacy(markdown),
    editorProps: {
      attributes: { class: 'note-prose', spellcheck: 'true' },
      // ⌘/Ctrl-click opens a link, a plain click edits it (like Apple Notes).
      handleClick(view, pos, event) {
        const a = event.target instanceof Element ? event.target.closest('a[href]') : null;
        if (a && (event.metaKey || event.ctrlKey)) {
          window.open(a.getAttribute('href'), '_blank', 'noopener');
          return true;
        }
        return false;
      },
    },
    onUpdate: () => onUpdate?.(),
    onSelectionUpdate: () => onSelection?.(),
    onTransaction: () => onSelection?.(),
  });
  return editor;
}

/** Current note as Markdown. */
export const getMarkdown = (editor) => editor.storage.markdown.getMarkdown();

/** The note's title: the text of its first line. */
export function getTitle(editor) {
  const first = editor.state.doc.firstChild;
  const text = first ? first.textContent.trim() : '';
  return text.slice(0, 200);
}

/** True when the note has no content at all (only an empty first line). */
export function isEmptyNote(editor) {
  return !editor.state.doc.textContent.trim() && !editor.isActive('table');
}

/** One-line preview: the text after the title, without Markdown syntax. */
export function snippetOf(note) {
  const lines = noteMarkdown(note).split('\n');
  const firstIdx = lines.findIndex((l) => l.trim());
  return lines
    .slice(firstIdx + 1)
    .map((l) =>
      l
        .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, '') // list and checklist markers
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*\|?\s*:?-{3,}.*$/, '') // table separator rows
        .replace(/\|/g, ' ')
    )
    .filter((l) => l.trim())
    .join(' · ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links
    .replace(/<[^>]+>/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, '$1')
    .replace(/[*_~`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}
