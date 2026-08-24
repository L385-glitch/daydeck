// Study plan roadmap: BSc Umwelttechnologie, Spezialisierung Umweltingenieurwesen
// (Musterstudienplan, Studienstart HS 2025). Seeded into the courses table with
// source='roadmap' so the Study section can show "All Courses" next to the
// calendar-imported "My Courses".
//
// Module-group membership and the group colors are taken from the
// Musterstudienplan legend (each group has a distinct tile color), not from
// semantic guessing. Verified against the plan's official requirement counts.
// QSQ Digitalisierung has no color in the plan (its modules are listed as
// plain text under "weitere Module"), so it keeps a distinct color of its own.

export const ROADMAP = {
  program: 'Umweltingenieurwesen (HS 2025)',
  // Minimum ECTS required to finish the degree (the ECTS card's target).
  ectsRequired: 180,
  semesters: { 1: 'HS 25', 2: 'FS 26', 3: 'HS 26', 4: 'FS 27', 5: 'HS 27', 6: 'FS 28' },
  // `required` is the number of modules Luca must pass in the group to fulfil the
  // study plan (the overview's "passed / required" denominator). The free-text
  // `requirement` keeps the plan's full wording (available modules + ECTS) for the
  // "All Courses" view.
  groups: [
    { name: 'Grundlagen Mathematik', required: 5, requirement: '5 of 6 modules · 15 ECTS', color: '#ffd154' },
    { name: 'Grundlagen Naturwissenschaft', required: 7, requirement: '7 of 9 modules · 21 ECTS', color: '#fffd77' },
    { name: 'Grundlagen Technologie', required: 3, requirement: 'min. 3 of 10 modules · 9 ECTS', color: '#ffb385' },
    { name: 'Fachgrundlagen', required: 5, requirement: 'min. 5 of 8 modules · 15 ECTS', color: '#a3edd6' },
    { name: 'Fachvertiefung', required: 13, requirement: '13 of 19 modules · 39 ECTS', color: '#a5c8eb' },
    { name: 'Betriebwirtschaft, Methodik, Soft Skills', required: 3, requirement: '3 of 8 modules · 9 ECTS', color: '#e8e8e8' },
    { name: 'Praktika', required: 6, requirement: '6 of 11 modules · 21 ECTS', color: '#8ed872' },
    { name: 'English', required: 2, requirement: '2 modules · 6 ECTS', color: '#f0dfff' },
    { name: 'Interdisziplinär', required: 3, requirement: '3 modules · 9 ECTS (Semester 3–5)', color: '#bfbfbf' },
    { name: 'QSQ Digitalisierung', required: 5, requirement: 'min. 5 modules + orientation in the PS', color: '#f97316' },
    { name: 'Praxissemester', required: 1, requirement: '30 ECTS', color: '#ff807c' },
  ],
  courses: [
    // 1. Sem (HS 25)
    { name: 'Allgemeine und anorganische Chemie', group: 'Grundlagen Naturwissenschaft', sem: 1 },
    { name: 'Grundlagen Biologie und Genetik', group: 'Grundlagen Naturwissenschaft', sem: 1 },
    { name: 'Grundlagen Physik', group: 'Grundlagen Naturwissenschaft', sem: 1 },
    { name: 'Statistik und Computeranwendungen', group: 'Grundlagen Mathematik', sem: 1 },
    { name: 'Einführung Informatik', group: 'Grundlagen Mathematik', sem: 1 },
    { name: 'Grundlagen Mathematik Analysis I', group: 'Grundlagen Mathematik', sem: 1 },
    { name: 'Umweltmanagement Industrie', group: 'Fachgrundlagen', sem: 1 },
    { name: 'Einführung Umweltwissenschaften', group: 'Fachgrundlagen', sem: 1 },
    { name: 'Einführung Laborarbeit Umweltwissenschaften', group: 'Praktika', sem: 1 },
    { name: 'Arbeitstechnik I', group: 'Betriebwirtschaft, Methodik, Soft Skills', sem: 1 },
    { name: 'Analytische Trenntechniken I', group: 'Grundlagen Naturwissenschaft', sem: 1 },
    { name: 'Lineare Algebra', group: 'Grundlagen Mathematik', sem: 1 },
    { name: 'Basic English (falls nötig)', group: 'English', sem: 1 },
    // 2. Sem (FS 26)
    { name: 'Grundlagen Kompakt Organische Chemie', group: 'Grundlagen Naturwissenschaft', sem: 2 },
    { name: 'Grundlagen Kompakt Analytische Chemie', group: 'Grundlagen Naturwissenschaft', sem: 2 },
    { name: 'Mikrobiologie', group: 'Grundlagen Naturwissenschaft', sem: 2 },
    { name: 'Erweiterte mathematische Grundlagen', group: 'Grundlagen Mathematik', sem: 2 },
    { name: 'Grundlagen Umwelttechnologie', group: 'Grundlagen Technologie', sem: 2 },
    { name: 'Einführung Programmieren', group: 'Grundlagen Technologie', sem: 2 },
    { name: 'Einführung Ökotoxikologie', group: 'Fachgrundlagen', sem: 2 },
    { name: 'Umweltchemie', group: 'Fachgrundlagen', sem: 2 },
    { name: 'Praktikum Grundlagen Umwelttechnologie', group: 'Praktika', sem: 2 },
    { name: 'English written', group: 'English', sem: 2 },
    { name: 'Humanbiologie', group: 'Grundlagen Naturwissenschaft', sem: 2 },
    { name: 'Grundlagen Physikalische Chemie', group: 'Grundlagen Naturwissenschaft', sem: 2 },
    { name: 'Grundlagen Elektrotechnik', group: 'Grundlagen Technologie', sem: 2 },
    { name: 'Praktikum Mikrobiologie I', group: 'Praktika', sem: 2 },
    // 3. Sem (HS 26)
    { name: 'Anlagenplanung und -technik', group: 'Grundlagen Technologie', sem: 3 },
    { name: 'Partikeltechnik I', group: 'Grundlagen Technologie', sem: 3 },
    { name: 'Umweltmikrobiologie', group: 'Fachgrundlagen', sem: 3 },
    { name: 'Praktikum Umweltmikrobiologie', group: 'Praktika', sem: 3 },
    { name: 'Umweltverfahrenstechnik I', group: 'Fachvertiefung', sem: 3 },
    { name: 'Nachhaltige Entwicklung', group: 'Fachvertiefung', sem: 3 },
    { name: 'Ökobilanzierung', group: 'Fachvertiefung', sem: 3 },
    { name: 'Wasseringenieurwesen I', group: 'Fachvertiefung', sem: 3 },
    { name: 'Abfall- und Kreislaufwirtschaft', group: 'Fachvertiefung', sem: 3 },
    { name: 'English spoken', group: 'English', sem: 3 },
    { name: 'Strömungslehre', group: 'Grundlagen Technologie', sem: 3 },
    { name: 'Materialien und Werkstoffe', group: 'Grundlagen Technologie', sem: 3 },
    { name: 'Toxikologie', group: 'Fachgrundlagen', sem: 3 },
    { name: 'Praktikum Ökotoxikologie', group: 'Praktika', sem: 3 },
    { name: 'Praktikum Umwelt und Gesundheit', group: 'Praktika', sem: 3 },
    { name: 'Umwelt und Gesundheit', group: 'Fachvertiefung', sem: 3 },
    { name: 'Wissenskommunikation', group: 'Betriebwirtschaft, Methodik, Soft Skills', sem: 3 },
    { name: 'Arbeitstechnik II', group: 'Betriebwirtschaft, Methodik, Soft Skills', sem: 3 },
    // 4. Sem (FS 27)
    { name: 'Angewandte Statistik in Life Sciences', group: 'Grundlagen Mathematik', sem: 4 },
    { name: 'Wärme- und Stoffübertragung', group: 'Grundlagen Technologie', sem: 4 },
    { name: 'GIS und Geodaten', group: 'Grundlagen Technologie', sem: 4 },
    { name: 'Water Lab', group: 'Praktika', sem: 4 },
    { name: 'Projektarbeit (6 ECTS)', group: 'Praktika', sem: 4 },
    { name: 'Umwelt und Daten', group: 'Fachvertiefung', sem: 4 },
    { name: 'Wasseringenieurwesen II', group: 'Fachvertiefung', sem: 4 },
    { name: 'Cleaner Production', group: 'Fachvertiefung', sem: 4 },
    { name: 'Einführung Unternehmensführung', group: 'Betriebwirtschaft, Methodik, Soft Skills', sem: 4 },
    { name: 'Datenbanken und Datenmodellierung', group: 'Grundlagen Technologie', sem: 4 },
    { name: 'Umweltrecht', group: 'Fachgrundlagen', sem: 4 },
    { name: 'Allgemeine Pflanzenwissenschaft und Physiologie', group: 'Fachgrundlagen', sem: 4 },
    { name: 'Praktikum Umweltbiotechnologie', group: 'Praktika', sem: 4 },
    { name: 'Umweltbiotechnologie', group: 'Fachvertiefung', sem: 4 },
    { name: 'Molekulare Toxikologie', group: 'Fachvertiefung', sem: 4 },
    { name: 'Ethik für Naturwissenschaften', group: 'Betriebwirtschaft, Methodik, Soft Skills', sem: 4 },
    // 5. Sem (HS 27)
    { name: 'Membranverfahren in der Prozesstechnik', group: 'Praktika', sem: 5 },
    { name: 'Umweltverfahrenstechnik II', group: 'Fachvertiefung', sem: 5 },
    { name: 'Bio- und Arbeitssicherheit Gefährliche Stoffe', group: 'Fachvertiefung', sem: 5 },
    { name: 'Entwurf, humane Hilfe & Umwelt', group: 'Fachvertiefung', sem: 5 },
    { name: 'Nachhaltiges Ressourcenmanagement – Wasser', group: 'Fachvertiefung', sem: 5 },
    { name: 'RE & Energie – Industrielle Netzwerke', group: 'Fachvertiefung', sem: 5 },
    { name: 'Ethik für Ingenieurwissenschaften', group: 'Betriebwirtschaft, Methodik, Soft Skills', sem: 5 },
    { name: 'Praktikum Bioinformatik', group: 'Praktika', sem: 5 },
    { name: 'Umwelt und Hygiene', group: 'Fachvertiefung', sem: 5 },
    { name: 'Bioinformatik und biologische Datenbanken', group: 'Fachvertiefung', sem: 5 },
    { name: 'Risikomanagement und Qualitätssicherung', group: 'Fachvertiefung', sem: 5 },
    { name: 'IELTS oder TOEFL Preparation', group: 'English', sem: 5 },
    { name: 'My Future + Modul zu 1 Credit', group: 'Betriebwirtschaft, Methodik, Soft Skills', sem: 5 },
    { name: 'Einführung Betriebswirtschaft', group: 'Betriebwirtschaft, Methodik, Soft Skills', sem: 5 },
    // 6. Sem (FS 28)
    { name: 'Praxissemester', group: 'Praxissemester', sem: 6 },
    // Additional modules outside the plan (FS/HS = offered in summer/winter semester)
    { name: 'Bioprozesstechnik I – Upstream Processing', group: 'Interdisziplinär', sem: null, code: 'FS' },
    { name: 'Bioprozesstechnik II – Downstream Processing', group: 'Interdisziplinär', sem: null, code: 'FS' },
    { name: 'Konstruktion und CAD', group: 'Interdisziplinär', sem: null, code: 'FS' },
    { name: 'Molekularbiologie', group: 'Interdisziplinär', sem: null, code: 'FS' },
    { name: 'Technische Mechanik', group: 'Interdisziplinär', sem: null, code: 'HS' },
    { name: 'Verfahrensentwicklung', group: 'Interdisziplinär', sem: null, code: 'HS' },
    { name: 'Zellbiologie', group: 'Interdisziplinär', sem: null, code: 'HS' },
    { name: 'Artificial Intelligence', group: 'QSQ Digitalisierung', sem: null, code: 'FS' },
    { name: 'Netzwerke und Kommunikation', group: 'QSQ Digitalisierung', sem: null, code: 'HS' },
    { name: 'Industrielle Automatisierungssysteme', group: 'QSQ Digitalisierung', sem: null, code: 'HS' },
    { name: 'Programmieren I', group: 'QSQ Digitalisierung', sem: null, code: 'FS' },
  ],
};
