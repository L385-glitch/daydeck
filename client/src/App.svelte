<script>
  import { onMount } from 'svelte';
  import Shell from './pages/Shell.svelte';

  let page = $state('today');

  const readHash = () => (window.location.hash || '#/today').replace(/^#\//, '').split('/')[0] || 'today';
  const onChange = () => (page = readHash());

  onMount(() => {
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  });
</script>

<Shell page={page} />
