<script>
  import { api } from '../lib/api.js';

  let { onOk } = $props();
  let pin = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(e) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      await api.post('/api/login', { pin });
      window.location.hash = '#/today';
      onOk();
    } catch (err) {
      error = err.message === 'unauthorized' ? 'Wrong PIN' : err.message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="min-h-screen grid place-items-center px-4">
  <div class="w-full max-w-sm card p-8">
    <div class="flex items-center gap-3 mb-1">
      <div class="w-10 h-10 rounded-xl bg-indigo-500/20 ring-1 ring-indigo-500/40 grid place-items-center text-indigo-400 font-bold text-lg">D</div>
      <div>
        <h1 class="text-lg font-semibold text-zinc-100">Daydeck</h1>
        <p class="text-xs text-zinc-500">Your daily dashboard</p>
      </div>
    </div>

    <p class="mt-6 text-sm text-zinc-400">Enter your PIN to unlock the board.</p>
    <form class="mt-4 flex gap-2" onsubmit={submit}>
      <input
        class="input flex-1 tracking-[0.4em] text-center text-lg"
        type="password"
        inputmode="numeric"
        maxlength="6"
        autocomplete="off"
        placeholder="••••••"
        bind:value={pin}
      />
      <button class="btn btn-primary" disabled={busy || !pin}>
        {busy ? '…' : 'Unlock'}
      </button>
    </form>
    {#if error}
      <p class="mt-3 text-sm text-rose-400">{error}</p>
    {/if}
    <p class="mt-6 text-[11px] text-zinc-600">
      Access is protected by Tailscale. The PIN is printed in the container logs
      (<code class="text-zinc-500">docker logs daydeck</code>) on first start.
    </p>
  </div>
</div>
