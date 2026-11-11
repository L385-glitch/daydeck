<script>
  import { onMount } from 'svelte';
  import Shell from './pages/Shell.svelte';

  // "#/calendar?date=2026-11-16&view=day" → "calendar"
  const readHash = () => (window.location.hash || '#/today').replace(/^#\//, '').split(/[/?]/)[0] || 'today';
  let page = $state(readHash());
  const onChange = () => (page = readHash());

  onMount(() => {
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  });
</script>

<Shell page={page} />
