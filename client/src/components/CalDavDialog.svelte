<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import CalendarList from './cal/CalendarList.svelte';

  // CalDAV connection setup (openCloud + Radicale with an app token, or any CalDAV server).
  let { open = $bindable(false), onsaved = () => {} } = $props();

  let status = $state(null);
  let form = $state({ url: '', user: '', token: '', insecure: false });
  let saving = $state(false);
  let error = $state('');
  let info = $state('');

  async function load() {
    try {
      status = await api.get('/api/caldav');
      form = { url: status.url || '', user: status.user || '', token: '', insecure: !!status.insecure };
    } catch (e) {
      error = e.message;
    }
  }

  $effect(() => {
    if (open) {
      error = '';
      info = '';
      load();
    }
  });

  async function connect() {
    saving = true;
    error = '';
    info = '';
    try {
      const body = { url: form.url.trim(), user: form.user.trim(), insecure: !!form.insecure };
      if (form.token.trim()) body.token = form.token.trim();
      await api.put('/api/caldav', body);
      const res = await api.post('/api/caldav/discover');
      info = `Connected — ${res.found} calendar${res.found === 1 ? '' : 's'} found.`;
      await load();
      await onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  async function disconnect() {
    if (!confirm('Disconnect this CalDAV account? Synced calendars are removed from Daydeck (your calendar app keeps its data).')) return;
    saving = true;
    error = '';
    try {
      await api.del('/api/caldav');
      status = null;
      await load();
      await onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    onclick={(e) => e.target === e.currentTarget && (open = false)}
    onkeydown={(e) => e.key === 'Escape' && (open = false)}
    tabindex="-1"
  >
    <div class="max-h-[92vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl bg-zinc-900 p-5 shadow-2xl ring-1 ring-zinc-800">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-semibold text-zinc-200 flex items-center gap-2">
          <Icon name="cloud" cls="w-4 h-4 text-indigo-400" />
          Calendar accounts
        </h2>
        <button class="btn btn-ghost px-1.5" onclick={() => (open = false)} aria-label="Close"><Icon name="x" cls="w-4 h-4" /></button>
      </div>

      {#if status?.configured}
        <p class="text-xs text-zinc-400">
          Connected as <span class="text-zinc-200">{status.user}</span>
          ({status.url}) — {status.calendars} calendar{status.calendars === 1 ? '' : 's'} synced.
        </p>
        <div class="flex gap-2">
          <button class="btn btn-primary text-xs" onclick={connect} disabled={saving}>Re-discover calendars</button>
          <button class="btn btn-ghost text-xs text-red-400 hover:text-red-300 ml-auto" onclick={disconnect} disabled={saving}>Disconnect</button>
        </div>
      {/if}

      <form class="space-y-3" onsubmit={(e) => { e.preventDefault(); connect(); }}>
        <label class="block text-[11px] text-zinc-500 space-y-1">
          Server URL
          <input class="input w-full" placeholder="https://cloud.example.com" bind:value={form.url} required />
          <span class="block text-[10px] text-zinc-600">For openCloud just the server address — calendars are found automatically. A full CalDAV calendar or principal URL also works.</span>
        </label>
        <label class="block text-[11px] text-zinc-500 space-y-1">
          Username
          <input class="input w-full" autocomplete="username" bind:value={form.user} required />
        </label>
        <label class="block text-[11px] text-zinc-500 space-y-1">
          App token{status?.configured ? ' (leave empty to keep current)' : ''}
          <span class="block text-[10px] text-zinc-600">Create one in openCloud under your account settings → App Tokens. Your normal password won't work.</span>
          <input class="input w-full" type="password" autocomplete="current-password" bind:value={form.token} placeholder={status?.token_set ? '••••••••' : ''} />
        </label>
        <label class="flex items-center gap-2 text-[11px] text-zinc-500">
          <input type="checkbox" class="accent-indigo-500" checked={!!status?.insecure} onchange={(e) => (form.insecure = e.target.checked)} />
          <span>Allow self-signed certificate <span class="text-zinc-600">(insecure TLS — for homelab certs)</span></span>
        </label>
        {#if error}<p class="text-xs text-red-400">{error}</p>{/if}
        {#if info}<p class="text-xs text-emerald-400">{info}</p>{/if}
        <button class="btn btn-primary text-xs w-full" type="submit" disabled={saving}>
          {saving ? 'Connecting…' : status?.configured ? 'Save & re-discover' : 'Connect'}
        </button>
      </form>

      {#key status?.calendars}
        <div class="border-t border-zinc-800 pt-4">
          <CalendarList onchange={onsaved} />
        </div>
      {/key}
    </div>
  </div>
{/if}
