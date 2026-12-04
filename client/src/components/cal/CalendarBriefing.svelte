<script>
  // "How to add a calendar": a short animated briefing on the calendars
  // Daydeck supports and where each kind is added. Opens by itself the first
  // time the Calendar section is opened (while no calendar is set up yet), and
  // from the "How to add a calendar" button next to "Calendar accounts".
  //   0. Two kinds          — feeds (read-only) vs a CalDAV account (editable)
  //   1. Where              — Calendar → Calendar accounts: account on top, feeds below
  //   2. Feeds              — Google, Outlook / Microsoft 365, iCloud, timetables: where the link is
  //   3. CalDAV account     — openCloud, Nextcloud, any CalDAV server: address, user, app token
  //   4. Fine-tune          — colour, hide, 📖 courses into Study, remove
  // CSS-only animations, stopped by "reduce motion".
  import Icon from '../Icon.svelte';

  let { onDone = null, doneLabel = 'Got it' } = $props();

  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const SLIDES = [
    {
      title: 'Two kinds of calendars',
      text: 'A calendar feed is a link you subscribe to: Daydeck shows its events, read-only. A CalDAV account connects a calendar server you can also write to: create, move and edit events right in Daydeck, and they sync back to your phone. Reminders (to-dos) in these calendars show up too — on a CalDAV account you can tick them off.',
    },
    {
      title: 'Where: Calendar accounts',
      text: 'Everything is added in Calendar → Calendar accounts, at the end of the row of calendar names. The CalDAV account sits at the top of that window; feeds are added at the bottom, under “Add a calendar feed (ICS)”.',
    },
    {
      title: 'Subscribe to a feed (read-only)',
      text: 'Copy the calendar’s private or public ICS link from where it lives, then paste it with a name and a colour. https:// and webcal:// links both work. Daydeck checks feeds every 5 minutes.',
    },
    {
      title: 'Connect a CalDAV account (editable)',
      text: 'For openCloud, Nextcloud or any other CalDAV server: the server address, your username and an app token — created in the server’s account settings; your normal password won’t work. Daydeck finds all your calendars by itself.',
    },
    {
      title: 'Then fine-tune each calendar',
      text: 'Every calendar gets a colour, can be hidden, and can be removed (that only removes it from Daydeck). Press “Study” next to your university timetable and Study imports your courses from it.',
    },
  ];
  const FEEDS = [
    ['Google Calendar', 'Settings → your calendar → Integrate calendar → Secret address in iCal format', '#4285f4'],
    ['Outlook / Microsoft 365', 'Settings → Calendar → Shared calendars → Publish a calendar → ICS link', '#0078d4'],
    ['iCloud', 'Calendar → share a calendar → Public Calendar → copy the link', '#a1a1aa'],
    ['University / school', 'the timetable’s “subscribe” or ICS export link', '#22c55e'],
  ];

  let slide = $state(0);
  function next() {
    if (slide < SLIDES.length - 1) slide++;
    else onDone?.();
  }
  function onKey(e) {
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft' && slide > 0) slide--;
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="cb select-none outline-none" class:still={reduceMotion} tabindex="0" role="group" aria-roledescription="slides" aria-label="How to add a calendar" onkeydown={onKey}>
  <div class="relative aspect-[16/10] overflow-hidden rounded-xl bg-zinc-950/70 ring-1 ring-zinc-800">
    {#key slide}
      <div class="absolute inset-0 p-[4%] fade-in">
        {#if slide === 0}
          <!-- feed vs account -->
          <div class="grid h-full grid-cols-2 gap-[4%]">
            <div class="pop flex flex-col gap-[5%] rounded-lg bg-zinc-900 p-[5%] ring-1 ring-zinc-800" style="animation-delay: 100ms">
              <div class="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-100"><span class="grid h-5 w-5 place-items-center rounded-md bg-sky-500/15 text-sky-300">🔗</span>Calendar feed</div>
              <div class="text-[8px] text-zinc-400">Google · Outlook · iCloud · timetables</div>
              <div class="mt-auto flex flex-col gap-[6%]">
                {#each ['Lecture: Statistics', 'Team meeting'] as t, i (t)}
                  <div class="slide-in flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-1 text-[8px] text-sky-100" style="animation-delay: {600 + i * 250}ms">{t}<span class="ml-auto text-[7px] text-sky-300/70">read-only</span></div>
                {/each}
              </div>
              <div class="text-[7.5px] text-zinc-500">👁 see events</div>
            </div>
            <div class="pop flex flex-col gap-[5%] rounded-lg bg-zinc-900 p-[5%] ring-1 ring-zinc-800" style="animation-delay: 350ms">
              <div class="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-100"><span class="grid h-5 w-5 place-items-center rounded-md bg-indigo-500/15 text-indigo-300">☁</span>CalDAV account</div>
              <div class="text-[8px] text-zinc-400">openCloud · Nextcloud · other CalDAV</div>
              <div class="mt-auto flex flex-col gap-[6%]">
                <div class="slide-in flex items-center gap-1 rounded bg-indigo-500/15 px-1.5 py-1 text-[8px] text-indigo-100" style="animation-delay: 900ms">Dentist<span class="ml-auto text-[7px] text-indigo-300/80">✎ edit</span></div>
                <div class="new-event flex items-center gap-1 rounded border border-dashed border-indigo-400/60 px-1.5 py-1 text-[8px] text-indigo-200" style="animation-delay: 1400ms">+ New event<span class="ml-auto text-[7px]">↻ phone</span></div>
              </div>
              <div class="text-[7.5px] text-zinc-500">👁 see · ✎ create & edit · ↻ syncs back</div>
            </div>
          </div>
        {:else if slide === 1}
          <!-- the Calendar page → Calendar accounts -->
          <div class="flex h-full flex-col gap-[3%]">
            <div class="flex items-center gap-1.5 rounded-md bg-zinc-900 px-2 py-1 ring-1 ring-zinc-800">
              {#each [['Personal', '#6366f1'], ['Uni', '#22c55e']] as [n, c] (n)}
                <span class="flex items-center gap-1 text-[8px] text-zinc-300"><span class="h-2 w-2 rounded-[2px]" style="background: {c}"></span>{n}</span>
              {/each}
              <span class="ml-auto text-[7.5px] text-zinc-500">? How to add a calendar</span>
              <span class="pulse-target rounded-full px-1.5 py-0.5 text-[7.5px] text-zinc-200">⚙ Calendar accounts</span>
            </div>
            <div class="pop relative flex flex-1 flex-col gap-[3%] self-center rounded-lg bg-zinc-900 p-[3%] ring-1 ring-zinc-700 shadow-2xl" style="width: 78%; animation-delay: 900ms">
              <div class="text-[9px] font-semibold text-zinc-100">Calendar accounts</div>
              <div class="hl rounded-md p-[2.5%]" style="--d: 1500ms">
                <div class="text-[7px] font-semibold uppercase tracking-wider text-indigo-300">① CalDAV account — editable</div>
                <div class="mt-1 grid grid-cols-3 gap-1">
                  {#each ['Server URL', 'Username', 'App token'] as f (f)}<div class="rounded bg-zinc-800 px-1 py-0.5 text-[6.5px] text-zinc-500">{f}</div>{/each}
                </div>
              </div>
              <div class="rounded-md bg-zinc-800/40 px-[2.5%] py-[1.5%] text-[7px] text-zinc-500">Calendars · Personal · Uni</div>
              <div class="hl rounded-md p-[2.5%]" style="--d: 2600ms">
                <div class="text-[7px] font-semibold uppercase tracking-wider text-sky-300">② Feeds — read-only</div>
                <div class="mt-0.5 text-[8px] text-zinc-300">+ Add a calendar feed (ICS)</div>
              </div>
            </div>
          </div>
        {:else if slide === 2}
          <!-- where each feed link lives, then the add-feed form -->
          <div class="flex h-full gap-[3%]">
            <div class="flex w-[58%] flex-col gap-[3%]">
              {#each FEEDS as [name, where, c], i (name)}
                <div class="slide-in rounded-md bg-zinc-900 px-[4%] py-[2.5%] ring-1 ring-zinc-800" style="animation-delay: {150 + i * 220}ms; box-shadow: inset 2px 0 0 {c}">
                  <div class="text-[8.5px] font-medium text-zinc-100">{name}</div>
                  <div class="text-[7px] leading-tight text-zinc-400">{where}</div>
                </div>
              {/each}
            </div>
            <div class="pop flex flex-1 flex-col gap-[4%] self-center rounded-lg bg-zinc-900 p-[5%] ring-1 ring-zinc-700" style="animation-delay: 1200ms">
              <div class="text-[8px] font-semibold text-zinc-200">Add a calendar feed</div>
              <div class="rounded bg-zinc-800 px-1.5 py-1 text-[7.5px] text-zinc-300">Uni timetable</div>
              <div class="overflow-hidden rounded bg-zinc-800 px-1.5 py-1 font-mono text-[6.5px] text-zinc-300"><span class="typing" style="--n: 24; animation-delay: 1600ms">webcal://…/timetable.ics</span></div>
              <div class="flex gap-1">{#each ['#22c55e', '#6366f1', '#f59e0b', '#ec4899'] as c, i (c)}<span class="h-2.5 w-2.5 rounded-full {i === 0 ? 'ring-1 ring-zinc-200' : ''}" style="background: {c}"></span>{/each}</div>
              <div class="press self-end rounded bg-indigo-500 px-2 py-0.5 text-[7.5px] font-medium text-white" style="animation-delay: 3000ms">Add feed</div>
              <div class="ok text-[7px] text-emerald-400" style="animation-delay: 3400ms">✓ 124 events · every 5 min</div>
            </div>
          </div>
        {:else if slide === 3}
          <!-- the CalDAV form fills in, then connects -->
          <div class="flex h-full items-center justify-center">
            <div class="flex w-[72%] flex-col gap-[4%] rounded-lg bg-zinc-900 p-[4%] ring-1 ring-zinc-700">
              <div class="text-[9px] font-semibold text-zinc-100">CalDAV account</div>
              {#each [['Server URL', 'https://cloud.example.com', 200], ['Username', 'luca', 1100], ['App token', '••••••••••••', 1700]] as [label, value, d] (label)}
                <div>
                  <div class="text-[7px] text-zinc-500">{label}</div>
                  <div class="overflow-hidden rounded bg-zinc-800 px-1.5 py-1 font-mono text-[7.5px] text-zinc-200"><span class="typing" style="--n: {value.length}; animation-delay: {d}ms">{value}</span></div>
                </div>
              {/each}
              <div class="text-[6.5px] leading-tight text-amber-300/90">App token: account settings → App Tokens (openCloud) / Security → create an app password (Nextcloud). Not your login password.</div>
              <div class="press self-stretch rounded bg-indigo-500 py-1 text-center text-[8px] font-medium text-white" style="animation-delay: 2500ms">Connect</div>
              <div class="ok text-[7.5px] text-emerald-400" style="animation-delay: 2900ms">✓ Connected — 3 calendars found</div>
            </div>
          </div>
        {:else}
          <!-- the calendar list with its per-calendar buttons -->
          <div class="flex h-full items-center justify-center">
            <div class="flex w-[80%] flex-col gap-[3%] rounded-lg bg-zinc-900 p-[4%] ring-1 ring-zinc-700">
              <div class="text-[9px] font-semibold text-zinc-100">Calendars</div>
              {#each [['Personal', '#6366f1', 'CalDAV, 212 events', false], ['Uni timetable', '#22c55e', 'Read-only feed, 124 events', true], ['Holidays CH', '#f59e0b', 'Read-only feed, 18 events', false]] as [n, c, sub, study], i (n)}
                <div class="slide-in flex items-center gap-1.5 rounded-md bg-zinc-800/50 px-1.5 py-1" style="animation-delay: {150 + i * 200}ms">
                  <span class="h-3 w-3 rounded-full {i === 0 ? 'swatch' : ''}" style="background: {c}"></span>
                  <div class="min-w-0 flex-1">
                    <div class="text-[8.5px] text-zinc-100">{n}</div>
                    <div class="text-[6.5px] text-zinc-500">{sub}</div>
                  </div>
                  <span class="text-[8px] {i === 2 ? 'eye text-zinc-400' : 'text-zinc-500'}">👁</span>
                  <span class="rounded px-1 py-0.5 text-[7px] {study ? 'book bg-emerald-500/20 text-emerald-300' : 'text-zinc-500 ring-1 ring-zinc-700'}">📖 Study</span>
                  <span class="text-[8px] text-zinc-600">🗑</span>
                </div>
              {/each}
              <div class="ok rounded bg-emerald-500/10 px-1.5 py-1 text-[7px] text-emerald-300" style="animation-delay: 1700ms">📖 “Study” on Uni timetable → Study imports your courses from it</div>
            </div>
          </div>
        {/if}
      </div>
    {/key}
  </div>

  <h3 class="mt-4 text-[15px] font-semibold text-zinc-100">{SLIDES[slide].title}</h3>
  <p class="mt-1 min-h-[4.5rem] text-[13px] leading-relaxed text-zinc-400">{SLIDES[slide].text}</p>

  <div class="mt-3 flex items-center gap-3">
    <div class="flex flex-1 gap-1.5">
      {#each SLIDES as s, i (i)}
        <button
          type="button"
          class="h-1.5 rounded-full transition-all {i === slide ? 'w-6 bg-indigo-400' : 'w-1.5 bg-zinc-700 hover:bg-zinc-600'}"
          aria-label="Slide {i + 1}: {s.title}"
          aria-current={i === slide ? 'step' : undefined}
          onclick={() => (slide = i)}
        ></button>
      {/each}
    </div>
    {#if slide > 0}
      <button type="button" class="btn btn-ghost text-xs" onclick={() => slide--}>Back</button>
    {/if}
    <button type="button" class="btn btn-primary px-4 text-sm" onclick={next}>
      {#if slide === SLIDES.length - 1 && doneLabel !== 'Got it'}<Icon name="plus" cls="w-4 h-4" />{/if}
      {slide < SLIDES.length - 1 ? 'Next' : doneLabel}
    </button>
  </div>
</div>

<style>
  .fade-in { animation: fade 0.35s ease-out both; }
  .pop { animation: pop 0.45s cubic-bezier(0.2, 0.8, 0.3, 1.2) both; }
  .slide-in { animation: slide-in 0.45s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
  @keyframes fade { from { opacity: 0; } }
  @keyframes pop { from { opacity: 0; scale: 0.92; } }
  @keyframes slide-in { from { opacity: 0; transform: translateX(-8px); } }

  /* slide 0: a new event appears in the editable calendar */
  .new-event { animation: new-event 2.6s ease-in-out both infinite; }
  @keyframes new-event {
    0%, 15% { opacity: 0; transform: scale(0.9); }
    30%, 85% { opacity: 1; transform: none; }
    100% { opacity: 0; }
  }

  /* slide 1: the button pulses, then the two parts of the window light up in turn */
  .pulse-target { background: rgb(99 102 241 / 0.25); box-shadow: 0 0 0 1px rgb(129 140 248 / 0.8); animation: pulse 1.4s ease-out 0.2s 2 both; }
  @keyframes pulse {
    0% { box-shadow: 0 0 0 1px rgb(129 140 248 / 0.8), 0 0 0 0 rgb(99 102 241 / 0.6); }
    100% { box-shadow: 0 0 0 1px rgb(129 140 248 / 0.8), 0 0 0 8px rgb(99 102 241 / 0); }
  }
  .hl { background: rgb(39 39 42 / 0.5); animation: hl 0.6s ease-out var(--d) both; }
  @keyframes hl {
    from { background: rgb(39 39 42 / 0.5); box-shadow: none; }
    to { background: rgb(99 102 241 / 0.12); box-shadow: 0 0 0 1px rgb(129 140 248 / 0.6); }
  }

  /* typing into a field, a button press, a success line */
  .typing { display: inline-block; overflow: hidden; white-space: nowrap; vertical-align: bottom; max-width: 0; animation: typing 1s steps(var(--n)) forwards; }
  @keyframes typing { to { max-width: 100%; } }
  .press { animation: press 0.4s ease-out both; }
  @keyframes press {
    0% { opacity: 0.5; transform: scale(1); }
    50% { transform: scale(0.92); filter: brightness(1.3); }
    100% { opacity: 1; transform: scale(1); }
  }
  .ok { animation: fade 0.4s ease-out both; }

  /* slide 4: colour, hide and the study book get a nudge */
  .swatch { animation: swatch 2.4s ease-in-out 0.8s infinite; }
  @keyframes swatch {
    0%, 30% { background: #6366f1; }
    40%, 70% { background: #ec4899; }
    80%, 100% { background: #6366f1; }
  }
  .eye { animation: blink 2.4s ease-in-out 1.1s infinite; }
  @keyframes blink { 0%, 40%, 100% { opacity: 1; } 50%, 80% { opacity: 0.25; } }
  .book { animation: pop 0.45s ease-out 1.3s both; box-shadow: 0 0 0 1px rgb(52 211 153 / 0.6); }

  .still :global(*) { animation: none !important; }
  .still .typing { max-width: 100%; }
</style>
