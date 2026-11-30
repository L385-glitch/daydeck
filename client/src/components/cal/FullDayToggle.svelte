<script>
  // The "Full day" button of the time grids (Calendar day/week, Quests Plan and
  // Calendar): off = only the hours with something in them, on = all 24 hours.
  let { on = false, onclick, fitTitle = 'Showing only the hours with events' } = $props();
</script>

<button
  type="button"
  class="tap rounded-lg px-2.5 py-1 text-[13px] font-medium ring-1 transition-colors {on ? 'seg-on ring-transparent' : 'text-zinc-400 ring-zinc-700 hover:text-zinc-200'}"
  aria-pressed={on}
  title={on ? 'Showing all 24 hours' : fitTitle}
  {onclick}
>Full day</button>
