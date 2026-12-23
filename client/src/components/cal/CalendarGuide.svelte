<script>
  // "How to add a calendar": first "Which calendar do you use?", then only the
  // steps for that one, with a picture per step. The last button opens Calendar
  // accounts at the right form. Opens by itself the first time Calendar is
  // opened while there's no calendar yet, and from its button on that page.
  //   onAdd({ start: 'feed' | 'account', name })  open the form to add it
  //
  // Steps checked in Dec 2026 against the help pages of Google, Microsoft and Apple.
  import Icon from '../Icon.svelte';
  import StepGuide from '../guide/StepGuide.svelte';
  import LinkScene from '../guide/LinkScene.svelte';

  let { onAdd } = $props();

  const PASTE = {
    title: 'Paste the link in Daydeck',
    text: 'Daydeck then checks it for changes every 5 minutes.',
    scene: { kind: 'paste', button: 'Add calendar', done: 'Your events show up' },
  };

  const SOURCES = [
    {
      id: 'google',
      label: 'Google Calendar',
      icon: 'calendar',
      accent: '#c7d7fe',
      name: 'Google',
      steps: [
        {
          title: 'Open Google Calendar on a computer',
          text: 'Go to Settings and pick your calendar on the left. The phone app doesn’t show the link.',
          scene: { kind: 'menu', items: ['General', 'My calendar', 'Holidays'], hit: 1 },
        },
        { title: 'Click “Integrate calendar”', text: 'It’s in the menu under your calendar’s name.', scene: { kind: 'menu', items: ['Access permissions', 'Integrate calendar', 'Remove calendar'], hit: 1 } },
        {
          title: 'Copy the “Secret address in iCal format”',
          text: 'Keep it to yourself. Anyone with this link can see your events.',
          scene: { kind: 'copy', title: 'Secret address in iCal format', button: 'Copy', done: 'Link copied' },
        },
        PASTE,
      ],
    },
    {
      id: 'outlook',
      label: 'Outlook',
      icon: 'calendar',
      accent: '#bfdbfe',
      name: 'Outlook',
      steps: [
        { title: 'Open Outlook in your browser', text: 'Go to Settings → Calendar → Shared calendars.', scene: { kind: 'menu', items: ['View', 'Events and invitations', 'Shared calendars'], hit: 2 } },
        {
          title: 'Publish your calendar',
          text: 'Under “Publish a calendar”, pick it and choose to show all details. Not there? Your school or company has turned it off.',
          scene: { kind: 'buttons', title: 'Publish a calendar', items: ['Calendar', 'All details', 'Publish'], hit: 2 },
        },
        { title: 'Copy the ICS link', text: 'There’s also an HTML link. That one doesn’t work here.', scene: { kind: 'copy', title: 'ICS', button: 'Copy', done: 'Link copied' } },
        PASTE,
      ],
    },
    {
      id: 'icloud',
      label: 'iPhone / iCloud',
      icon: 'phone',
      accent: '#e4e4e7',
      name: 'iCloud',
      steps: [
        { title: 'Open Calendar on your iPhone', text: 'Tap Calendars, then the ⓘ next to the one you want.', scene: { kind: 'menu', items: ['Home  ⓘ', 'Family  ⓘ'], hit: 0 } },
        { title: 'Turn on “Public Calendar”', text: 'Anyone with the link can then see this calendar.', scene: { kind: 'switch', title: 'Public Calendar' } },
        { title: 'Tap “Share Link”, then Copy', text: 'It starts with webcal://, which works in Daydeck.', scene: { kind: 'copy', title: 'Share Link', button: 'Copy', done: 'Link copied' } },
        PASTE,
      ],
    },
    {
      id: 'uni',
      label: 'University timetable',
      icon: 'study',
      accent: '#bbf7d0',
      name: 'Timetable',
      steps: [
        { title: 'Open your timetable', text: 'It’s in your university’s portal or app.', scene: { kind: 'menu', items: ['My grades', 'My timetable', 'My documents'], hit: 1 } },
        { title: 'Look for “Subscribe” or “Export”', text: 'Some call it iCal or ICS.', scene: { kind: 'buttons', title: 'My timetable', items: ['Today', 'Subscribe', 'PDF'], hit: 1 } },
        { title: 'Copy the link', text: 'It usually ends in .ics.', scene: { kind: 'copy', title: 'Subscribe', button: 'Copy', done: 'Link copied' } },
        { ...PASTE, text: 'Daydeck then asks if Study should create your courses from it.' },
      ],
    },
    {
      id: 'dav',
      label: 'Nextcloud, openCloud',
      icon: 'cloud',
      accent: '#bae6fd',
      name: '',
      start: 'account',
      note: 'With an account you can also add and change events in Daydeck.',
      steps: [
        {
          title: 'Create an app password',
          text: 'Nextcloud: Settings → Security. openCloud: account settings → App Tokens. Your normal password won’t work.',
          scene: { kind: 'copy', title: 'New app password', value: 'x7Kp-9mQa-…', button: 'Copy', done: 'Copied' },
        },
        { title: 'Enter it in Daydeck', text: 'With your server’s address and your username. Daydeck finds your calendars by itself.', scene: { kind: 'login', done: '3 calendars found' } },
      ],
    },
    { id: 'link', label: 'I already have a link', icon: 'link', name: '' },
  ];

  let source = $state(null);

  function choose(s) {
    if (s.steps) source = s;
    else onAdd({ start: 'feed', name: s.name });
  }
</script>

{#if !source}
  <h3 class="text-base font-semibold text-zinc-100">Which calendar do you use?</h3>
  <p class="mt-1 text-sm text-zinc-400">You can add more than one, one after the other.</p>
  <div class="mt-4 grid gap-2 sm:grid-cols-2">
    {#each SOURCES as s (s.id)}
      <button
        type="button"
        class="flex items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-medium text-zinc-100 ring-1 ring-zinc-700 transition-colors hover:bg-zinc-800/60 hover:ring-indigo-500/60"
        onclick={() => choose(s)}
      >
        <Icon name={s.icon} cls="w-5 h-5 shrink-0 text-indigo-300" />
        <span class="flex-1">{s.label}</span>
        <Icon name="chevronRight" cls="w-4 h-4 shrink-0 text-zinc-500" />
      </button>
    {/each}
  </div>
{:else}
  <div class="mb-3 flex items-center gap-2">
    <button type="button" class="btn btn-ghost -ml-2 !px-2 !py-1 text-[13px] text-zinc-400" onclick={() => (source = null)}><Icon name="chevronLeft" cls="w-4 h-4" /> Other calendar</button>
    <h3 class="ml-auto text-sm font-semibold text-zinc-100">{source.label}</h3>
  </div>
  <StepGuide steps={source.steps} label="How to add {source.label}">
    {#snippet stage(i)}
      <LinkScene scene={source.steps[i].scene} site={source.label} accent={source.accent} />
    {/snippet}
  </StepGuide>
  <p class="mt-3 text-xs leading-5 text-zinc-400">{source.note || 'With a link, you see the events in Daydeck but change them in the original calendar.'}</p>
  <button type="button" class="btn btn-primary mt-3 w-full" onclick={() => onAdd({ start: source.start || 'feed', name: source.name })}>
    {source.start === 'account' ? 'Connect my account' : 'I have the link, add it'}
  </button>
{/if}
