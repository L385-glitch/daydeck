import Notes from '../../pages/Notes.svelte';
import NotesWidget from '../../components/widgets/NotesWidget.svelte';
import NoteChecklistWidget from '../../components/widgets/NoteChecklistWidget.svelte';

export default {
  id: 'notes',
  core: false,
  description: 'Notes with checklists, pinnable to the Today page.',
  nav: { label: 'Notes', icon: 'notes' },
  page: Notes,
  widgets: {
    notes: {
      title: 'Notes',
      icon: 'notes',
      component: NotesWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/notes', label: 'Notes →' },
    },
    // Added to the layout automatically when a note is flagged, not by default.
    notewidget: {
      title: 'Note checklist',
      icon: 'checklist',
      component: NoteChecklistWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/notes', label: 'Notes →' },
      autoOnly: true,
    },
  },
};
