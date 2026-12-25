import { tr } from '../../i18n/index.js';
import Notes from '../../pages/Notes.svelte';
import NoteChecklistWidget from '../../components/widgets/NoteChecklistWidget.svelte';

export default {
  id: 'notes',
  core: false,
  description: tr('Notes with checklists. Flag one to tick its list off on Today.'),
  nav: { label: tr('Notes'), icon: 'notes' },
  page: Notes,
  widgets: {
    // Added to the layout automatically when a note is flagged, not by default.
    notewidget: {
      title: tr('Note checklist'),
      icon: 'checklist',
      component: NoteChecklistWidget,
      default: { w: 4, h: 5 },
      action: { href: '#/notes', label: tr('Notes →') },
      autoOnly: true,
    },
  },
};
