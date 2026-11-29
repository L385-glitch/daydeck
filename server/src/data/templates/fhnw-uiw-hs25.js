// Study program template: FHNW BSc Umwelttechnologie, Spezialisierung
// Umweltingenieurwesen (Musterstudienplan, Studienstart HS 2025).
//
// A template is applied once (modules/study/program.js): its courses are
// seeded into the courses table with source='roadmap' (the "All Courses" view,
// next to the calendar-imported "My Courses") and the rest (program name,
// credits, semesters, groups) is stored in the DB as the `study_program`
// setting. After that the DB is the source of truth; the template is only
// re-applied on request (POST /api/study/program/apply-template).
//
// Module-group membership and the group colors are taken from the
// Musterstudienplan legend (each group has a distinct tile color), not from
// semantic guessing. Verified against the plan's official requirement counts.
// QSQ Digitalisierung modules carry the tag 'QSQ Digitalisierung': a course
// counts toward a group whose name matches one of its tags (dual membership).
// QSQ Digitalisierung has no color in the plan (its modules are listed as
// plain text under "weitere Module"), so it keeps a distinct color of its own.
//
// `ects` overrides the default 3 CP per module (Projektarbeit = 6 CP -> two
// planner slots; Praxissemester = 30 CP but stays one tile).
// `offer` is the semester type a module is offered in: 'HS' (winter), 'FS'
// (summer) or 'BEIDE' (both). Derived 2026-10-23 from two sources:
//  - Stundenplan HS 2026 (FHNW-HLS): every module that appears there is
//    offered in a winter semester (HS); the plan's odd semesters are HS.
//  - the Musterstudienplan's own annotations, e.g. "AT I - Wissenschaftliches
//    Schreiben (HS, FS)" -> BEIDE, "Einf. Informatik (HS)" -> HS,
//    "Einf. Programmieren (FS)" -> FS.
// Modules absent from the HS timetable and placed in an even (FS) semester of
// the Musterstudienplan are 'FS'.

export const TEMPLATE = {
  id: 'fhnw-uiw-hs25',
  title: 'FHNW · BSc Umwelttechnologie, Umweltingenieurwesen (Start HS 2025)',
  program: 'Umweltingenieurwesen (HS 2025)',
  // Minimum ECTS required to finish the degree (the ECTS card's target).
  ectsRequired: 180,
  // How it counts (see modules/study/scheme.js).
  terms: 'hs-fs',
  grading: 'ch',
  creditUnit: 'ECTS',
  defaultCredits: 3,
  semesters: { 1: 'HS 25', 2: 'FS 26', 3: 'HS 26', 4: 'FS 27', 5: 'HS 27', 6: 'FS 28' },
  // Luca's part-time plan: 8 semesters (the Musterstudienplan pattern extended).
  plannerSemesters: { 1: 'HS 25', 2: 'FS 26', 3: 'HS 26', 4: 'FS 27', 5: 'HS 27', 6: 'FS 28', 7: 'HS 28', 8: 'FS 29' },
  // `required` is the minimum CP (credit points) Luca must collect in the group
  // to fulfil the study plan (the overview's "passed / required" denominator).
  // Groups with `unit: 'modules'` are counted in modules instead. The free-text
  // `requirement` is shown next to the group name in the "All Courses" view.
  // Colors are the exact vector fill values of the Musterstudienplan PDF
  // (verified 2026-10-23 by extracting every filled rect + its color behind each
  // group name in the legend and the group tables; legend == table == tiles).
  // QSQ Digitalisierung has no color in the plan (plain text), so it keeps a
  // distinct color of its own.
  groups: [
    { name: 'Grundlagen Mathematik', required: 9, requirement: 'mind. 9 CP', color: '#fae898' },
    { name: 'Grundlagen Naturwissenschaft', required: 18, requirement: 'mind. 18 CP', color: '#fad090' },
    { name: 'Grundlagen Technologie', required: 9, requirement: 'mind. 9 CP', color: '#bcc8e0' },
    { name: 'Fachgrundlagen', required: 15, requirement: 'mind. 15 CP', color: '#cce4a8' },
    { name: 'Fachvertiefung', required: 39, requirement: 'mind. 39 CP', color: '#a8cc78' },
    { name: 'Betriebswirtschaft, Methodik, Soft Skills', required: 9, requirement: 'mind. 9 CP', color: '#eeeeee' },
    { name: 'Praktika', required: 21, requirement: 'mind. 21 CP', color: '#f4b8d4' },
    { name: 'English', required: 6, requirement: 'mind. 6 CP', color: '#ede6fa' },
    { name: 'Interdisziplinär', required: 9, requirement: 'mind. 9 CP', color: '#c0c0c0' },
    { name: 'QSQ Digitalisierung', required: 5, unit: 'modules', requirement: 'min. 5 modules + orientation in the PS', color: '#f97316' },
    { name: 'Praxissemester', required: 1, unit: 'modules', requirement: '30 ECTS', color: '#f8b8a8' },
  ],
  courses: [
    // 1. Sem (HS 25)
    { name: 'Allgemeine und anorganische Chemie', group: 'Grundlagen Naturwissenschaft', sem: 1, offer: 'HS' },
    { name: 'Grundlagen Biologie und Genetik', group: 'Grundlagen Naturwissenschaft', sem: 1, offer: 'HS' },
    { name: 'Grundlagen Physik', group: 'Grundlagen Naturwissenschaft', sem: 1, offer: 'HS' },
    { name: 'Statistik und Computeranwendungen', group: 'Grundlagen Mathematik', sem: 1, offer: 'HS' },
    { name: 'Einführung Informatik', group: 'Grundlagen Mathematik', sem: 1, offer: 'HS', tags: ['QSQ Digitalisierung'] }, // plan: "Einf. Informatik (HS)"
    { name: 'Grundlagen Mathematik Analysis I', group: 'Grundlagen Mathematik', sem: 1, offer: 'HS' },
    { name: 'Umweltmanagement Industrie', group: 'Fachgrundlagen', sem: 1, offer: 'HS' },
    { name: 'Einführung Umweltwissenschaften', group: 'Fachgrundlagen', sem: 1, offer: 'HS' },
    { name: 'Einführung Laborarbeit Umweltwissenschaften', group: 'Praktika', sem: 1, offer: 'HS' },
    { name: 'Arbeitstechnik I', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 1, offer: 'BEIDE' }, // plan: "AT I (HS, FS)"
    { name: 'Analytische Trenntechniken I', group: 'Grundlagen Naturwissenschaft', sem: 1, offer: 'HS' },
    { name: 'Lineare Algebra', group: 'Grundlagen Mathematik', sem: 1, offer: 'HS' },
    { name: 'Basic English (falls nötig)', group: 'English', sem: 1, offer: 'HS' },
    // 2. Sem (FS 26)
    { name: 'Grundlagen Kompakt Organische Chemie', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS' },
    { name: 'Grundlagen Kompakt Analytische Chemie', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS' },
    { name: 'Mikrobiologie', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS' },
    { name: 'Erweiterte mathematische Grundlagen', group: 'Grundlagen Mathematik', sem: 2, offer: 'FS' },
    { name: 'Grundlagen Umwelttechnologie', group: 'Grundlagen Technologie', sem: 2, offer: 'FS' },
    { name: 'Einführung Programmieren', group: 'Grundlagen Technologie', sem: 2, offer: 'FS', tags: ['QSQ Digitalisierung'] }, // plan: "Einf. Programmieren (FS)"
    { name: 'Einführung Ökotoxikologie', group: 'Fachgrundlagen', sem: 2, offer: 'FS' },
    { name: 'Umweltchemie', group: 'Fachgrundlagen', sem: 2, offer: 'FS' },
    { name: 'Praktikum Grundlagen Umwelttechnologie', group: 'Praktika', sem: 2, offer: 'FS' },
    { name: 'English written', group: 'English', sem: 2, offer: 'BEIDE' }, // plan: "Written Academic English (HS, FS)"
    { name: 'Humanbiologie', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS' },
    { name: 'Grundlagen Physikalische Chemie', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS' },
    { name: 'Grundlagen Elektrotechnik', group: 'Grundlagen Technologie', sem: 2, offer: 'FS' },
    { name: 'Praktikum Mikrobiologie I', group: 'Praktika', sem: 2, offer: 'FS' },
    // 3. Sem (HS 26)
    { name: 'Anlagenplanung und -technik', group: 'Grundlagen Technologie', sem: 3, offer: 'HS' },
    { name: 'Partikeltechnik I', group: 'Grundlagen Technologie', sem: 3, offer: 'HS' },
    { name: 'Umweltmikrobiologie', group: 'Fachgrundlagen', sem: 3, offer: 'HS' },
    { name: 'Praktikum Umweltmikrobiologie', group: 'Praktika', sem: 3, offer: 'HS' },
    { name: 'Umweltverfahrenstechnik I', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'Nachhaltige Entwicklung', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'Ökobilanzierung', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'Wasseringenieurwesen I', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'Abfall- und Kreislaufwirtschaft', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'English spoken', group: 'English', sem: 3, offer: 'BEIDE' }, // plan: "Spoken Academic English (FS, HS)"
    { name: 'Strömungslehre', group: 'Grundlagen Technologie', sem: 3, offer: 'HS' },
    { name: 'Materialien und Werkstoffe', group: 'Grundlagen Technologie', sem: 3, offer: 'HS' },
    { name: 'Toxikologie', group: 'Fachgrundlagen', sem: 3, offer: 'HS' },
    { name: 'Praktikum Ökotoxikologie', group: 'Praktika', sem: 3, offer: 'HS' },
    { name: 'Praktikum Umwelt und Gesundheit', group: 'Praktika', sem: 3, offer: 'HS' },
    { name: 'Umwelt und Gesundheit', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'Wissenskommunikation', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 3, offer: 'HS' },
    { name: 'Arbeitstechnik II', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 3, offer: 'BEIDE' }, // plan: "AT II (HS, FS)"
    // 4. Sem (FS 27)
    { name: 'Angewandte Statistik in Life Sciences', group: 'Grundlagen Mathematik', sem: 4, offer: 'FS' },
    { name: 'Wärme- und Stoffübertragung', group: 'Grundlagen Technologie', sem: 4, offer: 'FS' },
    { name: 'GIS und Geodaten', group: 'Grundlagen Technologie', sem: 4, offer: 'FS', tags: ['QSQ Digitalisierung'] },
    { name: 'Water Lab', group: 'Praktika', sem: 4, offer: 'FS' },
    { name: 'Projektarbeit (6 ECTS)', group: 'Praktika', sem: 4, offer: 'FS', ects: 6 },
    { name: 'Umwelt und Daten', group: 'Fachvertiefung', sem: 4, offer: 'FS', tags: ['QSQ Digitalisierung'] },
    { name: 'Wasseringenieurwesen II', group: 'Fachvertiefung', sem: 4, offer: 'FS' },
    { name: 'Cleaner Production', group: 'Fachvertiefung', sem: 4, offer: 'FS' },
    { name: 'Einführung Unternehmensführung', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 4, offer: 'FS' },
    { name: 'Datenbanken und Datenmodellierung', group: 'Grundlagen Technologie', sem: 4, offer: 'FS', tags: ['QSQ Digitalisierung'] },
    { name: 'Umweltrecht', group: 'Fachgrundlagen', sem: 4, offer: 'FS' },
    { name: 'Allgemeine Pflanzenwissenschaft und Physiologie', group: 'Fachgrundlagen', sem: 4, offer: 'FS' },
    { name: 'Praktikum Umweltbiotechnologie', group: 'Praktika', sem: 4, offer: 'FS' },
    { name: 'Umweltbiotechnologie', group: 'Fachvertiefung', sem: 4, offer: 'FS' },
    { name: 'Molekulare Toxikologie', group: 'Fachvertiefung', sem: 4, offer: 'FS' },
    { name: 'Ethik für Naturwissenschaften', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 4, offer: 'FS' },
    // 5. Sem (HS 27)
    { name: 'Membranverfahren in der Prozesstechnik', group: 'Praktika', sem: 5, offer: 'HS' },
    { name: 'Umweltverfahrenstechnik II', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Bio- und Arbeitssicherheit Gefährliche Stoffe', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Entwurf, humane Hilfe & Umwelt', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Nachhaltiges Ressourcenmanagement – Wasser', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'RE & Energie – Industrielle Netzwerke', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Ethik für Ingenieurwissenschaften', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 5, offer: 'HS' },
    { name: 'Praktikum Bioinformatik', group: 'Praktika', sem: 5, offer: 'HS' },
    { name: 'Umwelt und Hygiene', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Bioinformatik und biologische Datenbanken', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Risikomanagement und Qualitätssicherung', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'IELTS oder TOEFL Preparation', group: 'English', sem: 5, offer: 'HS' },
    { name: 'My Future + Modul zu 1 Credit', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 5, offer: 'HS' },
    { name: 'Einführung Betriebswirtschaft', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 5, offer: 'HS' },
    // 6. Sem (FS 28)
    { name: 'Praxissemester', group: 'Praxissemester', sem: 6, offer: 'FS', ects: 30 },
    // Additional modules outside the plan (code kept for display; offer from
    // the code marker, cross-checked against the HS 2026 timetable)
    { name: 'Bioprozesstechnik I – Upstream Processing', group: 'Interdisziplinär', sem: null, code: 'FS', offer: 'FS' },
    { name: 'Bioprozesstechnik II – Downstream Processing', group: 'Interdisziplinär', sem: null, code: 'FS', offer: 'FS' },
    { name: 'Konstruktion und CAD', group: 'Interdisziplinär', sem: null, code: 'FS', offer: 'FS' },
    { name: 'Molekularbiologie', group: 'Interdisziplinär', sem: null, code: 'FS', offer: 'FS' },
    { name: 'Technische Mechanik', group: 'Interdisziplinär', sem: null, code: 'HS', offer: 'HS' },
    { name: 'Verfahrensentwicklung', group: 'Interdisziplinär', sem: null, code: 'HS', offer: 'HS' }, // in HS timetable (UT 3. Sem)
    { name: 'Zellbiologie', group: 'Interdisziplinär', sem: null, code: 'HS', offer: 'HS' }, // in HS timetable (UT 1./3. Sem)
    { name: 'Artificial Intelligence', group: 'QSQ Digitalisierung', sem: null, code: 'FS', offer: 'FS', tags: ['QSQ Digitalisierung'] },
    { name: 'Netzwerke und Kommunikation', group: 'QSQ Digitalisierung', sem: null, code: 'HS', offer: 'HS', tags: ['QSQ Digitalisierung'] }, // in HS timetable
    { name: 'Industrielle Automatisierungssysteme', group: 'QSQ Digitalisierung', sem: null, code: 'HS', offer: 'HS', tags: ['QSQ Digitalisierung'] }, // in HS timetable
    { name: 'Programmieren I', group: 'QSQ Digitalisierung', sem: null, code: 'FS', offer: 'FS', tags: ['QSQ Digitalisierung'] },
    // QSQ modules that also belong to a regular module group (group tables, p.2
    // of the Musterstudienplan). Einf. Bioinformatik (BZ 049) replaces
    // Bioinformatik u. biolog. Datenbanken (BZ 004) in the 5. Sem per the plan's
    // Anpassungen note; both are kept selectable.
    { name: 'Einführung Bioinformatik', group: 'Fachvertiefung', sem: null, offer: 'HS', tags: ['QSQ Digitalisierung'] }, // in HS timetable (Einf. Bioinformatik)
    { name: 'Fortgeschrittene Bioinformatik', group: 'Praktika', sem: null, offer: 'FS', tags: ['QSQ Digitalisierung'] }, // not in HS timetable
  ],
};
