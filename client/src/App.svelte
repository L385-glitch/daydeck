<script>
  import { onMount } from 'svelte';
  import Login from './pages/Login.svelte';
  import Shell from './pages/Shell.svelte';
  import { api } from './lib/api.js';

  let authed = $state(false);
  let checking = $state(true);
  let page = $state('today');

  const readHash = () => (window.location.hash || '#/today').replace(/^#\//, '').split('/')[0] || 'today';
  const onChange = () => (page = readHash());

  onMount(() => {
    window.addEventListener('hashchange', onChange);
    api
      .get('/api/me')
      .then(() => (authed = true))
      .catch(() => {
        window.location.hash = '#/login';
      })
      .finally(() => (checking = false));
    return () => window.removeEventListener('hashchange', onChange);
  });
</script>

{#if checking}
  <div class="min-h-screen grid place-items-center">
    <div class="text-zinc-500 text-sm animate-pulse">Loading Daydeck…</div>
  </div>
{:else if !authed}
  <Login onOk={() => (authed = true)} />
{:else}
  <Shell page={page} onLogout={() => api.post('/api/logout').then(() => (authed = false))} />
{/if}
