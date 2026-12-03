// Study program file (.json): an example and a prompt that turns a study-plan
// PDF into one with any AI chat. Must match what the server accepts:
// server/src/modules/study/program.js → programFromFile().

export const EXAMPLE_PROGRAM = {
  format: 'daydeck-study-program',
  version: 1,
  title: 'Example University · BSc Computer Science (start autumn 2025)',
  program: 'BSc Computer Science',
  ectsRequired: 180,
  terms: 'hs-fs',
  grading: 'ch',
  creditUnit: 'ECTS',
  defaultCredits: 3,
  semesters: { 1: 'HS 25', 2: 'FS 26', 3: 'HS 26', 4: 'FS 27', 5: 'HS 27', 6: 'FS 28' },
  groups: [
    { name: 'Mathematics', required: 24, requirement: 'at least 24 ECTS', color: '#6366f1' },
    { name: 'Programming', required: 30, requirement: 'at least 30 ECTS', color: '#10b981' },
    { name: 'Electives', required: 12, requirement: 'at least 12 ECTS', color: '#f59e0b' },
    { name: 'Seminars', required: 2, unit: 'modules', requirement: 'at least 2 seminars', color: '#ec4899' },
    { name: 'Assessment', required: 2, unit: 'modules', requirement: 'assessment modules: pass all of them', color: '#b45309' },
  ],
  courses: [
    { name: 'Analysis I', code: 'MA101', group: 'Mathematics', sem: 1, offer: 'HS', ects: 6, tags: ['Assessment'] },
    { name: 'Introduction to Programming', group: 'Programming', sem: 1, offer: 'HS', ects: 6, tags: ['Assessment'] },
    { name: 'Linear Algebra', group: 'Mathematics', sem: 2, offer: 'FS', ects: 6 },
    { name: 'Data Science Seminar', group: 'Electives', sem: 4, offer: 'BEIDE', tags: ['Seminars'] },
  ],
};

export const EXAMPLE_JSON = JSON.stringify(EXAMPLE_PROGRAM, null, 2);

export const AI_PROMPT = `I'm attaching the official study plan of my degree (curriculum / module handbook / sample study plan). Turn it into a Daydeck study program file.

Reply with the file as one JSON code block (valid JSON, no comments; if you can create files, also give it to me as program.json). After the block, list briefly anything you weren't sure about. Shape:

{
  "format": "daydeck-study-program",
  "version": 1,
  "title": "<university> · <degree> (start <term> <year>)",
  "program": "<degree name, max 120 characters>",
  "ectsRequired": <total credits needed to graduate>,
  "terms": "hs-fs" | "ws-ss" | "fall-spring",
  "grading": "ch" | "de" | "percent" | "gpa",
  "creditUnit": "ECTS" | "CP" | "credits",
  "defaultCredits": <credits of a typical course>,
  "semesters": { "1": "<label>", "2": "<label>", ... },
  "groups": [
    { "name": "<module group>", "required": <minimum credits>, "requirement": "<the rule as written in the plan>", "color": "#rrggbb" }
  ],
  "courses": [
    { "name": "<course name as written in the plan>", "code": "<course code, if any>", "group": "<one group name from above>", "sem": <recommended semester number>, "offer": "HS" | "FS" | "BEIDE", "ects": <credits> }
  ]
}

Rules:
- terms: "hs-fs" = Herbst-/Frühjahrssemester (labels like "HS 25", "FS 26"); "ws-ss" = Winter-/Sommersemester ("WS 25/26", "SS 26"); "fall-spring" = Fall/Spring ("Fall 25", "Spring 26"). Number the semesters from the first one and label each in that style (max 20 characters).
- grading: "ch" = Swiss 1–6 (6 best), "de" = German 1–5 (1 best), "percent" = 0–100, "gpa" = 0–4.
- offer: when the course is offered — "HS" = autumn/winter term, "FS" = spring/summer term, "BEIDE" = both. Leave it out if the plan doesn't say.
- A group whose requirement counts courses instead of credits ("at least 5 modules"): set "required" to that number and add "unit": "modules".
- A course that also counts toward a second requirement (minor, language, seminar, certificate): add "tags": ["<name of that other group>"].
- Assessment courses: look for courses the plan marks as assessment / first-year or orientation exams (e.g. "Assessmentmodule", "Assessmentstufe", "Orientierungsprüfung", "Grundlagenprüfung", "Propädeutikum", often bold or with a legend). If there are any, add a group for them (named as in the plan, e.g. "Assessmentmodule"). Set "required" to what the plan asks for, or if it only lists the courses, to the number of listed courses with "unit": "modules". Tag each of those courses with that group's name. They keep their normal "group". If the plan has no assessment courses, don't add the group.
- Every group gets a different color; if the plan color-codes the groups, use those colors.
- Use the exact course names from the plan, include every course (also electives), and leave out "ects" only if the course has the default credits.
- Don't invent anything: if something is missing in the plan, leave the field out.`;
