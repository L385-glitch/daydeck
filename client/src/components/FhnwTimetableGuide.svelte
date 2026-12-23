<script>
  // Where FHNW students copy their timetable link: four steps with simplified
  // pictures of the student portal (words only, no FHNW logo or assets).
  // Shown by StudyTimetable for templates with calendarGuide: 'fhnw'.
  import StepGuide from './guide/StepGuide.svelte';
  import LinkScene from './guide/LinkScene.svelte';

  const STEPS = [
    {
      title: 'Open “Mein Stundenplan”',
      text: 'In the FHNW student portal (Mein Studium), in the menu on the left.',
      scene: { kind: 'menu', items: ['Meine Noten', 'Mein Stundenplan', 'Meine Dokumente'], hit: 1 },
    },
    {
      title: 'Click “Abonnieren”',
      text: 'The button is above the calendar.',
      scene: { kind: 'buttons', title: 'Mein Stundenplan', items: ['Heute', 'Abonnieren', 'PDF'], hit: 1 },
    },
    {
      title: 'Copy the link',
      text: 'Keep it to yourself. Anyone with it can see your timetable.',
      scene: { kind: 'copy', title: 'Kalender abonnieren', button: 'Kopieren', done: 'Link kopiert' },
    },
    {
      title: 'Paste it below',
      text: '',
      scene: { kind: 'paste', button: 'Add timetable', done: 'Courses added' },
    },
  ];
</script>

<StepGuide steps={STEPS} label="How to copy your FHNW timetable link">
  {#snippet stage(i)}
    <LinkScene scene={STEPS[i].scene} site="FHNW · Mein Studium" accent="#fde70f" />
  {/snippet}
</StepGuide>
