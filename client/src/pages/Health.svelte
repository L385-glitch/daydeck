<script>
  import { api } from '../lib/api.js';
  import HealthWidget from '../components/widgets/HealthWidget.svelte';

  let data = $state(null);
  let loading = $state(true);

  async function load() {
    loading = true;
    try {
      data = await api.get('/api/health/summary');
    } catch (e) {
      data = { error: e.message };
    } finally {
      loading = false;
    }
  }
  load();
</script>

<div class="max-w-2xl">
  <header class="mb-6">
    <h1 class="text-xl font-semibold text-zinc-100">Health</h1>
    <p class="mt-1 text-sm text-zinc-500">Your nutrition at a glance — live from KalTrack.</p>
  </header>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
    <div class="card p-5">
      <HealthWidget data={data} />
    </div>
  {/if}
</div>
