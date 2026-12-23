// Study program template: FHNW Hochschule für Life Sciences, BSc Umweltwissenschaften
// und Technologie, Spezialisierung Umweltingenieurswesen (Musterstudienplan, Studienstart
// HS 2025; "Studienpläne BSLS", erstellt 24.07.2026).
//
// A template is applied once (modules/study/program.js): its courses are
// seeded into the courses table with source='roadmap' (the "All Courses" view,
// next to the calendar-imported "My Courses") and the rest (program name,
// credits, semesters, groups) is stored in the DB as the `study_program`
// setting. After that the DB is the source of truth; the template is only
// re-applied on request (POST /api/study/program/apply-template).
//
// Rebuilt 2026-12-03 from the official PDF (pages 4-5, start 2025):
//  - names and codes exactly as in the plan's group tables, every module of
//    every group (also the electives), module groups with the plan's minimums
//    and notes, colors = the plan's tile colors;
//  - `sem` = the row a module sits in (Musterstudienplan or "weitere Module");
//    Interdisziplinär modules have none (taken in the 3. to 5. Sem by choice);
//  - `ects` overrides the default 3 CP: Projektarbeit UT 6 and Bachelor-Arbeit 30
//    (from the plan); Wasserwesen I/II (HABG) 4 + 2 read from the tile widths
//    in the Musterstudienplan (the plan states no number for them);
//  - `offer` ('HS' | 'FS' | 'BEIDE'): the plan's own markers where it has one
//    ("(HS, FS)" -> BEIDE), else the value derived on 2026-10-23 from the
//    Stundenplan HS 2026 + the plan's semester rows (unknown = left out);
//    Technische Mechanik was HS until 2026-12-23: every plan with a row for it
//    has it in the 4. Sem (FS);
//  - tags: 'Assessmentmodule' (the plan's assessment list, bold in the
//    Musterstudienplan), 'Pflichtmodule UT - Umweltingenieurswesen' (the
//    specialisation's 8 required modules) and 'QSQ Digitalisierung' (the plan's QSQ list). A
//    course counts toward a group whose name matches one of its tags. The
//    Pflichtmodule group has no color in the plan (bold border), so it gets a
//    neutral slate; Assessmentmodule (bold text) gets amber-brown.
// Not in this version (no longer in the plan): "My Future", "Bioinformatik und
// biologische Datenbanken" (BZ 004, replaced by BZ 049) and "Praktikum
// Bioinformatik". Re-applying never deletes them from an install that has them.
//
// `renames`: the names this template used before 2026-12-03 -> the plan's names.
// Re-applying the template renames those plan courses instead of adding the new
// names next to them (grades, links and planner placements stay on the row).

export const TEMPLATE = {
  id: 'fhnw-uiw-hs25',
  // For the degree list (see index.js).
  school: 'FHNW · Hochschule für Life Sciences',
  // Same degree as fhnw-hls-ut-uiw-hs24.json / -hs26.json (the other start years).
  degree: 'fhnw-hls-ut-uiw',
  start: 'HS 2025',
  calendarGuide: 'fhnw',
  title: 'FHNW HLS · Umweltwissenschaften und Technologie – Umweltingenieurswesen (start HS 2025)',
  program: 'Umweltwissenschaften und Technologie - Spezialisierung Umweltingenieurswesen',
  // Minimum ECTS required to finish the degree (the ECTS card's target).
  ectsRequired: 180,
  // How it counts (see modules/study/scheme.js).
  terms: 'hs-fs',
  grading: 'ch',
  creditUnit: 'ECTS',
  defaultCredits: 3,
  semesters: { 1: 'HS 25', 2: 'FS 26', 3: 'HS 26', 4: 'FS 27', 5: 'HS 27', 6: 'FS 28' },
  // `required` is the minimum CP per group ("passed / required"); groups with
  // `unit: 'modules'` count modules. `requirement` is the rule as written in the plan.
  groups: [
    { name: 'Grundlagen Naturwissenschaft', required: 18, requirement: 'mind. 18 CP', color: '#fad090' },
    { name: 'Grundlagen Mathematik', required: 9, requirement: 'mind. 9 CP', color: '#fae898' },
    { name: 'Grundlagen Technologie', required: 9, requirement: 'mind. 9 CP. Hinweis: Das Erfüllen der Modulgruppen mit jeweils nur der minimal angegebenen Anzahl der Module ergibt 165 Credits. Die fehlenden 15 Credits müssen aus den Modulgruppen "Grundlagen Technologie" und/oder "Fachgrundlagen" erworben werden.', color: '#bcc8e0' },
    { name: 'Fachgrundlagen', required: 15, requirement: 'mind. 15 CP. Hinweis: Das Erfüllen der Modulgruppen mit jeweils nur der minimal angegebenen Anzahl der Module ergibt 165 Credits. Die fehlenden 15 Credits müssen aus den Modulgruppen "Grundlagen Technologie" und/oder "Fachgrundlagen" erworben werden.', color: '#cce4a8' },
    { name: 'Praktika', required: 21, requirement: 'mind. 21 CP', color: '#f4b8d4' },
    { name: 'Fachvertiefung', required: 39, requirement: 'mind. 39 CP', color: '#a8cc78' },
    { name: 'English', required: 6, requirement: 'mind. 6 CP', color: '#ede6fa' },
    { name: 'Interdisziplinär', required: 9, requirement: 'mind. 9 CP. Die Verteilung / Belegung der 3 interdisziplinären Module kann nach individueller Wahl zwischen dem 3. und dem 5. Semester erfolgen.', color: '#c0c0c0' },
    { name: 'Praxissemester', required: 30, requirement: 'mind. 30 CP', color: '#f8b8a8' },
    { name: 'Betriebswirtschaft, Methodik, Soft Skills', required: 9, requirement: 'mind. 9 CP. Von den Ethik Modulen wird nur EINES (Ethik für Ingenieurwesen ODER Ethik für Naturwissenschaften) angerechnet!', color: '#eeeeee' },
    { name: 'Assessmentmodule', required: 12, unit: 'modules', requirement: 'Assessmentmodule (im Musterstudienplan fett): alle 12 Module der Liste', color: '#b45309' },
    { name: 'Pflichtmodule UT - Umweltingenieurswesen', required: 8, unit: 'modules', requirement: 'Pflicht für Spezialisierung (alle 8 Pflichtmodule UT - Umweltingenieurswesen)', color: '#64748b' },
    { name: 'QSQ Digitalisierung', required: 5, unit: 'modules', requirement: 'Erwerb der Querschnittsqualifikation DIGITALISIERUNG: Belegung von fünf entsprechenden Modulen plus Ausrichtung der Bachelorarbeit', color: '#1f5fa8' },
  ],
  courses: [
    // 1. Sem (HS 25)
    { name: 'Grundlagen Biologie und Genetik', code: 'B-LS-BZ 009', group: 'Grundlagen Naturwissenschaft', sem: 1, offer: 'HS', tags: ['Assessmentmodule'] },
    { name: 'Allgemeine und anorganische Chemie', code: 'B-LS-CH 001', group: 'Grundlagen Naturwissenschaft', sem: 1, offer: 'HS', tags: ['Assessmentmodule'] },
    { name: 'Analytische Trenntechniken I', code: 'B-LS-CH 106', group: 'Grundlagen Naturwissenschaft', sem: 1, offer: 'HS' },
    { name: 'Grundlagen Physik', code: 'B-LS-KT 007', group: 'Grundlagen Naturwissenschaft', sem: 1, offer: 'HS' },
    { name: 'Lineare Algebra', code: 'B-LS-KT 022', group: 'Grundlagen Mathematik', sem: 1, offer: 'HS' },
    { name: 'Statistik und Computeranwendungen', code: 'B-LS-KT 028', group: 'Grundlagen Mathematik', sem: 1, offer: 'HS', tags: ['Assessmentmodule'] },
    { name: 'Analysis I - Grundlagen Mathematik', code: 'B-LS-KT 039', group: 'Grundlagen Mathematik', sem: 1, offer: 'HS' },
    { name: 'Einführung in die Informatik', code: 'B-LS-MI 001', group: 'Grundlagen Mathematik', sem: 1, offer: 'BEIDE', tags: ['Assessmentmodule', 'QSQ Digitalisierung'] },
    { name: 'Einführung in die Umweltwissenschaften', code: 'B-LS-UT 027', group: 'Fachgrundlagen', sem: 1, offer: 'HS', tags: ['Assessmentmodule'] },
    { name: 'Einführung in die Laborarbeit in den Umweltwissenschaften', code: 'B-LS-UT 028', group: 'Praktika', sem: 1, offer: 'HS', tags: ['Assessmentmodule'] },
    { name: 'Basic English', code: 'B-LS-KT 014', group: 'English', sem: 1, offer: 'HS' },
    { name: 'Written Academic English', code: 'B-LS-KT 036', group: 'English', sem: 1, offer: 'BEIDE' },
    { name: 'AT I - Wissenschaftliches Schreiben', code: 'B-LS-KT 029', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 1, offer: 'BEIDE', tags: ['Assessmentmodule'] },
    // 2. Sem (FS 26)
    { name: 'Humanbiologie', code: 'B-LS-BZ 003', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS' },
    { name: 'Grundlagen Organische Chemie (Kompaktmodul)', code: 'B-LS-BZ 022', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS', tags: ['Assessmentmodule'] },
    { name: 'Grundlagen Physikalische Chemie', code: 'B-LS-CH 004', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS' },
    { name: 'Grundlagen Analytische Chemie (Kompaktmodul)', code: 'B-LS-CH 005', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS' },
    { name: 'Mikrobiologie', code: 'B-LS-UT 005', group: 'Grundlagen Naturwissenschaft', sem: 2, offer: 'FS', tags: ['Assessmentmodule'] },
    { name: 'Erweiterte mathematische Grundlagen', code: 'B-LS-KT 004', group: 'Grundlagen Mathematik', sem: 2, offer: 'FS' },
    { name: 'Grundlagen Elektrotechnik', code: 'B-LS-CB 012', group: 'Grundlagen Technologie', sem: 2, offer: 'FS' },
    { name: 'Einführung in das Programmieren', code: 'B-LS-MI 002', group: 'Grundlagen Technologie', sem: 2, offer: 'BEIDE', tags: ['QSQ Digitalisierung'] },
    { name: 'Grundlagen Umwelttechnologie', code: 'B-LS-UT 024', group: 'Grundlagen Technologie', sem: 2, offer: 'FS', tags: ['Assessmentmodule'] },
    { name: 'Einführung in die Ökotoxikologie', code: 'B-LS-UT 008', group: 'Fachgrundlagen', sem: 2, offer: 'FS', tags: ['Assessmentmodule'] },
    { name: 'Umweltchemie', code: 'B-LS-UT 019', group: 'Fachgrundlagen', sem: 2, offer: 'FS', tags: ['Assessmentmodule'] },
    { name: 'Praktikum Mikrobiologie I', code: 'B-LS-BZ 013', group: 'Praktika', sem: 2, offer: 'FS' },
    { name: 'Praktikum Grundlagen Umwelttechnologie', code: 'B-LS-UT 023', group: 'Praktika', sem: 2, offer: 'FS' },
    { name: 'Spoken Academic English', code: 'B-LS-KT 016', group: 'English', sem: 2, offer: 'BEIDE' },
    // 3. Sem (HS 26)
    { name: 'Strömungslehre', code: 'B-LS-CB 019', group: 'Grundlagen Technologie', sem: 3, offer: 'HS' },
    { name: 'Materialien und Werkstoffe', code: 'B-LS-MT 007', group: 'Grundlagen Technologie', sem: 3, offer: 'HS' },
    { name: 'Anlagenplanung und Anlagentechnik', code: 'B-LS-PT 001', group: 'Grundlagen Technologie', sem: 3, offer: 'HS' },
    { name: 'Partikeltechnik I', code: 'B-LS-PT 009', group: 'Grundlagen Technologie', sem: 3, offer: 'HS' },
    { name: 'Toxikologie', code: 'B-LS-BZ 020', group: 'Fachgrundlagen', sem: 3, offer: 'HS' },
    { name: 'Umweltmanagement in der Industrie', code: 'B-LS-UT 002', group: 'Fachgrundlagen', sem: 3, offer: 'HS' },
    { name: 'Umweltmikrobiologie', code: 'B-LS-UT 021', group: 'Fachgrundlagen', sem: 3, offer: 'HS' },
    { name: 'Praktikum Ökotoxikologie', code: 'B-LS-UT 012', group: 'Praktika', sem: 3, offer: 'HS' },
    { name: 'Praktikum Umwelt und Gesundheit', code: 'B-LS-UT 015', group: 'Praktika', sem: 3, offer: 'HS' },
    { name: 'Praktikum Umweltmikrobiologie', code: 'B-LS-UT 022', group: 'Praktika', sem: 3, offer: 'HS' },
    { name: 'Nachhaltige Entwicklung', code: 'B-LS-UT 003', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'Abfall- und Kreislaufwirtschaft', code: 'B-LS-UT 009', group: 'Fachvertiefung', sem: 3, offer: 'HS', tags: ['Pflichtmodule UT - Umweltingenieurswesen'] },
    { name: 'Umwelt und Gesundheit', code: 'B-LS-UT 014', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'Ökobilanzierung', code: 'B-LS-UT 020', group: 'Fachvertiefung', sem: 3, offer: 'HS' },
    { name: 'Umweltverfahrenstechnik I', code: 'B-LS-UT 025', group: 'Fachvertiefung', sem: 3, offer: 'HS', tags: ['Pflichtmodule UT - Umweltingenieurswesen'] },
    { name: 'Wasserwesen I (HABG)', code: 'B-LS-UT 037', group: 'Fachvertiefung', sem: 3, offer: 'HS', ects: 4 },
    { name: 'AT II - Projekt- und Selbstmanagement', code: 'B-LS-KT 002', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 3, offer: 'BEIDE' },
    // 4. Sem (FS 27)
    { name: 'Angewandte Statistik in den Life Sciences', code: 'B-LS-KT 008', group: 'Grundlagen Mathematik', sem: 4, offer: 'FS', tags: ['Pflichtmodule UT - Umweltingenieurswesen'] },
    { name: 'Wärme- und Stoffübertragung', code: 'B-LS-CB 024', group: 'Grundlagen Technologie', sem: 4, offer: 'FS' },
    { name: 'Datenbanken und Datenmodellierung', code: 'B-LS-MI 005', group: 'Grundlagen Technologie', sem: 4, offer: 'FS', tags: ['QSQ Digitalisierung'] },
    { name: 'Geograf. Informationssysteme (GIS) und Geodaten', code: 'B-LS-UT 034', group: 'Grundlagen Technologie', sem: 4, offer: 'FS', tags: ['Pflichtmodule UT - Umweltingenieurswesen', 'QSQ Digitalisierung'] },
    { name: 'Allgemeine Pflanzenwissenschaften und Physiologie der Pflanze', code: 'B-LS-BZ 019', group: 'Fachgrundlagen', sem: 4, offer: 'FS' },
    { name: 'Umweltrecht', code: 'B-LS-UT 035', group: 'Fachgrundlagen', sem: 4, offer: 'FS' },
    { name: 'Fortgeschrittene Bioinformatik', code: 'B-LS-BZ 050', group: 'Praktika', sem: 4, offer: 'FS', tags: ['QSQ Digitalisierung'] },
    { name: 'Praktikum Umweltbiotechnologie', code: 'B-LS-UT 018', group: 'Praktika', sem: 4, offer: 'FS' },
    { name: 'Projektarbeit UT', code: 'B-LS-UT 029', group: 'Praktika', sem: 4, offer: 'FS', ects: 6 },
    { name: 'Water Lab', code: 'B-LS-UT 036', group: 'Praktika', sem: 4, offer: 'FS', tags: ['Pflichtmodule UT - Umweltingenieurswesen'] },
    { name: 'Cleaner Production', code: 'B-LS-UT 001', group: 'Fachvertiefung', sem: 4, offer: 'FS' },
    { name: 'Molekulare Toxikologie', code: 'B-LS-UT 004', group: 'Fachvertiefung', sem: 4, offer: 'FS' },
    { name: 'Umwelt und Daten', code: 'B-LS-UT 013', group: 'Fachvertiefung', sem: 4, offer: 'FS', tags: ['Pflichtmodule UT - Umweltingenieurswesen', 'QSQ Digitalisierung'] },
    { name: 'Umweltbiotechnologie', code: 'B-LS-UT 017', group: 'Fachvertiefung', sem: 4, offer: 'FS' },
    { name: 'Wasserwesen II (HABG)', code: 'B-LS-UT 038', group: 'Fachvertiefung', sem: 4, offer: 'FS', ects: 2 },
    { name: 'Ethik für Naturwissenschaftlerinnen und -wissenschaftler', code: 'B-LS-KT 025', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 4, offer: 'FS' },
    { name: 'Einführung Unternehmensführung', code: 'B-LS-KT 033', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 4, offer: 'FS' },
    // 5. Sem (HS 27)
    { name: 'Membranverfahren in Prozesstechnik', code: 'B-LS-CB 010', group: 'Praktika', sem: 5, offer: 'HS' },
    { name: 'Einführung in die Bioinformatik', code: 'B-LS-BZ 049', group: 'Fachvertiefung', sem: 5, offer: 'HS', tags: ['QSQ Digitalisierung'] },
    { name: 'Risikomanagement und Qualitätssicherung', code: 'B-LS-CB 030', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Nachhaltiges Ressourcenmanagement - Wasser', code: 'B-LS-UT 007', group: 'Fachvertiefung', sem: 5, offer: 'HS', tags: ['Pflichtmodule UT - Umweltingenieurswesen'] },
    { name: 'Biosicherheit, Arbeitssicherheit und Umgang mit Gefahrenstoffen', code: 'B-LS-UT 011', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Umwelt und Hygiene', code: 'B-LS-UT 016', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Umweltverfahrenstechnik II', code: 'B-LS-UT 026', group: 'Fachvertiefung', sem: 5, offer: 'HS', tags: ['Pflichtmodule UT - Umweltingenieurswesen'] },
    { name: 'Entwicklung, humanitäre Hilfe und Umwelt', code: 'B-LS-UT 033', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'Ressourceneffizienz & nachhaltige Energie in industriellen Netzwerken', code: 'B-LS-UT 106', group: 'Fachvertiefung', sem: 5, offer: 'HS' },
    { name: 'IELTS or TOEFL Preparation', code: 'B-LS-KT 017', group: 'English', sem: 5, offer: 'HS' },
    { name: 'Einführung in die Betriebswirtschaft', code: 'B-LS-KT 009', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 5, offer: 'HS' },
    { name: 'Ethik für Ingenieurwissenschaftlerinnen und -wissenschaftler', code: 'B-LS-KT 024', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 5, offer: 'HS' },
    { name: 'Wissenskommunikation', code: 'B-LS-KT 030', group: 'Betriebswirtschaft, Methodik, Soft Skills', sem: 5, offer: 'HS' },
    // 6. Sem (FS 28)
    { name: 'Bachelor-Arbeit UT 30 ECTS', code: 'B-LS-UT 300', group: 'Praxissemester', sem: 6, offer: 'FS', ects: 30 },
    // Interdisziplinär: no fixed semester (3. to 5. Sem by choice)
    { name: 'Zellbiologie', code: 'B-LS-BZ 010', group: 'Interdisziplinär', sem: null, offer: 'HS' },
    { name: 'Molekularbiologie', code: 'B-LS-BZ 014', group: 'Interdisziplinär', sem: null, offer: 'FS' },
    { name: 'Industrielle Automatisierungssysteme', code: 'B-LS-CB 001', group: 'Interdisziplinär', sem: null, offer: 'HS', tags: ['QSQ Digitalisierung'] },
    { name: 'Bioprozesstechnik I - Upstream Processing', code: 'B-LS-CB 003', group: 'Interdisziplinär', sem: null, offer: 'FS' },
    { name: 'Bioprozesstechnik II - Downstream Processing', code: 'B-LS-CB 004', group: 'Interdisziplinär', sem: null, offer: 'FS' },
    { name: 'Verfahrensentwicklung', code: 'B-LS-CB 027', group: 'Interdisziplinär', sem: null, offer: 'HS' },
    { name: 'Netzwerke und Kommunikation', code: 'B-LS-MI 004', group: 'Interdisziplinär', sem: null, offer: 'HS', tags: ['QSQ Digitalisierung'] },
    { name: 'Programmieren I', code: 'B-LS-MI 006', group: 'Interdisziplinär', sem: null, offer: 'FS', tags: ['QSQ Digitalisierung'] },
    { name: 'Artificial Intelligence', code: 'B-LS-MI 108', group: 'Interdisziplinär', sem: null, offer: 'FS', tags: ['QSQ Digitalisierung'] },
    { name: 'Konstruktion und CAD', code: 'B-LS-MT 003', group: 'Interdisziplinär', sem: null, offer: 'FS' },
    { name: 'Technische Mechanik', code: 'B-LS-MT 006', group: 'Interdisziplinär', sem: null, offer: 'FS' },
  ],
  renames: {
    'Einführung Informatik': 'Einführung in die Informatik',
    'Grundlagen Mathematik Analysis I': 'Analysis I - Grundlagen Mathematik',
    'Umweltmanagement Industrie': 'Umweltmanagement in der Industrie',
    'Einführung Umweltwissenschaften': 'Einführung in die Umweltwissenschaften',
    'Einführung Laborarbeit Umweltwissenschaften': 'Einführung in die Laborarbeit in den Umweltwissenschaften',
    'Arbeitstechnik I': 'AT I - Wissenschaftliches Schreiben',
    'Basic English (falls nötig)': 'Basic English',
    'Grundlagen Kompakt Organische Chemie': 'Grundlagen Organische Chemie (Kompaktmodul)',
    'Grundlagen Kompakt Analytische Chemie': 'Grundlagen Analytische Chemie (Kompaktmodul)',
    'Einführung Programmieren': 'Einführung in das Programmieren',
    'Einführung Ökotoxikologie': 'Einführung in die Ökotoxikologie',
    'English written': 'Written Academic English',
    'Anlagenplanung und -technik': 'Anlagenplanung und Anlagentechnik',
    'Wasseringenieurwesen I': 'Wasserwesen I (HABG)',
    'English spoken': 'Spoken Academic English',
    'Arbeitstechnik II': 'AT II - Projekt- und Selbstmanagement',
    'Angewandte Statistik in Life Sciences': 'Angewandte Statistik in den Life Sciences',
    'GIS und Geodaten': 'Geograf. Informationssysteme (GIS) und Geodaten',
    'Projektarbeit (6 ECTS)': 'Projektarbeit UT',
    'Wasseringenieurwesen II': 'Wasserwesen II (HABG)',
    'Allgemeine Pflanzenwissenschaft und Physiologie': 'Allgemeine Pflanzenwissenschaften und Physiologie der Pflanze',
    'Ethik für Naturwissenschaften': 'Ethik für Naturwissenschaftlerinnen und -wissenschaftler',
    'Membranverfahren in der Prozesstechnik': 'Membranverfahren in Prozesstechnik',
    'Bio- und Arbeitssicherheit Gefährliche Stoffe': 'Biosicherheit, Arbeitssicherheit und Umgang mit Gefahrenstoffen',
    'Entwurf, humane Hilfe & Umwelt': 'Entwicklung, humanitäre Hilfe und Umwelt',
    'Nachhaltiges Ressourcenmanagement – Wasser': 'Nachhaltiges Ressourcenmanagement - Wasser',
    'RE & Energie – Industrielle Netzwerke': 'Ressourceneffizienz & nachhaltige Energie in industriellen Netzwerken',
    'Ethik für Ingenieurwissenschaften': 'Ethik für Ingenieurwissenschaftlerinnen und -wissenschaftler',
    'IELTS oder TOEFL Preparation': 'IELTS or TOEFL Preparation',
    'Einführung Betriebswirtschaft': 'Einführung in die Betriebswirtschaft',
    'Praxissemester': 'Bachelor-Arbeit UT 30 ECTS',
    'Bioprozesstechnik I – Upstream Processing': 'Bioprozesstechnik I - Upstream Processing',
    'Bioprozesstechnik II – Downstream Processing': 'Bioprozesstechnik II - Downstream Processing',
    'Einführung Bioinformatik': 'Einführung in die Bioinformatik',
  },
};
