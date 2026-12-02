<script>
  // Today: "Next up" from Quests → Direction — the most important open tasks
  // (see components/quests/NextUpList.svelte). Tasks shown by a widget above
  // aren't repeated.
  import NextUpList from '../quests/NextUpList.svelte';
  import { watchTimer } from '../../lib/quests.svelte.js';
  $effect(() => watchTimer());
</script>

<NextUpList limit={6} compact claimAs="nextup" />
