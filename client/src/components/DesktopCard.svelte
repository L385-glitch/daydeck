<script>
  // Settings → "This computer": only shown inside the desktop app.
  //  - Data: this computer's own data (built-in server) or a Daydeck server
  //    (e.g. the Docker install on a NAS) — live, in sync with browser + phone.
  //  - Native reminders (the app asks its backend what's due and shows them).
  import { desktop } from '../lib/desktop.js';

  let state = $state(null);
  let msg = $state(null); // { text, error }
  let serverUrl = $state('');
  let serverMsg = $state(null); // { text, error }
  let busy = $state(false);

  async function load() {
    try {
      state = await desktop.getState();
      serverUrl = state.backend.server || state.backend.fallbackFrom || '';
    } catch (e) {
      msg = { text: e.message, error: true };
    }
  }
  if (desktop) load();

  async function toggle() {
    msg = null;
    try {
      state = await desktop.setNotifications(!state.notifications.enabled);
    } catch (e) {
      msg = { text: e.message, error: true };
    }
  }

  async function testServer() {
    busy = true;
    serverMsg = null;
    try {
      const r = await desktop.testServer(serverUrl);
      serverMsg = r.ok ? { text: `Found Daydeck ${r.version ? `v${r.version} ` : ''}at ${r.origin}.` } : { text: r.error, error: true };
    } catch (e) {
      serverMsg = { text: e.message, error: true };
    } finally {
      busy = false;
    }
  }

  async function useServer(url) {
    const leaving = url ? 'Daydeck will show the data of that server' : "Daydeck will show this computer's own data again";
    if (!confirm(`${leaving} and restart.\n\nNothing is copied or deleted: this computer's data stays here, the server's data stays on the server.`)) return;
    busy = true;
    serverMsg = null;
    try {
      const r = await desktop.useServer(url);
      if (!r.ok) throw new Error(r.error);
      serverMsg = { text: 'Restarting…' };
    } catch (e) {
      serverMsg = { text: e.message, error: true };
      busy = false;
    }
  }

  async function test() {
    msg = null;
    try {
      const r = await desktop.testNotification();
      msg = r.ok ? { text: 'Sent — check your notifications.' } : { text: 'This system does not support notifications.', error: true };
    } catch (e) {
      msg = { text: e.message, error: true };
    }
  }
</script>

{#if desktop && state}
  <div class="card p-5">
    <div class="flex items-center justify-between">
      <h2 class="text-sm font-semibold text-zinc-200">This computer</h2>
      <span class="text-[11px] text-zinc-500">Daydeck desktop {state.version}</span>
    </div>
    <div class="mt-3">
      <p class="text-[13px] text-zinc-300">Data</p>
      {#if state.backend.mode === 'server'}
        <p class="mt-0.5 text-xs text-zinc-500 leading-5">
          Connected to the Daydeck server <span class="text-zinc-300">{state.backend.origin}</span> — the same data as in the
          browser and on your phone, live.
        </p>
        <button class="btn btn-ghost mt-2 !py-1 text-xs ring-1 ring-zinc-700" onclick={() => useServer(null)} disabled={busy}>Use this computer's data instead</button>
      {:else}
        <p class="mt-0.5 text-xs text-zinc-500 leading-5">
          {#if state.backend.fallbackFrom}
            <span class="text-amber-300">Your server {state.backend.fallbackFrom} couldn't be reached at launch</span> — showing this computer's data for now.
          {:else}
            Stored on this computer. To use the same data everywhere, connect to your Daydeck server (e.g. the Docker install on your NAS):
          {/if}
        </p>
        <div class="mt-2 flex flex-wrap gap-2">
          <input class="input flex-1 min-w-52 font-mono text-xs" placeholder="http://<server-address>:3000" bind:value={serverUrl} aria-label="Daydeck server address" />
          <button class="btn btn-ghost text-xs ring-1 ring-zinc-700" onclick={testServer} disabled={busy || !serverUrl.trim()}>Test</button>
          <button class="btn btn-primary text-xs" onclick={() => useServer(serverUrl)} disabled={busy || !serverUrl.trim()}>Connect</button>
        </div>
        <p class="mt-1.5 text-[11px] text-zinc-600 leading-4">
          To move this computer's data to the server: Data → Download backup here, then Restore it in the server's Settings.
        </p>
      {/if}
      {#if serverMsg}<p class="mt-2 text-xs {serverMsg.error ? 'text-rose-400' : 'text-emerald-400'}">{serverMsg.text}</p>{/if}
    </div>
    <div class="mt-4 flex items-start justify-between gap-3 border-t border-zinc-800 pt-4">
      <div>
        <p class="text-[13px] text-zinc-300">Reminders as notifications</p>
        <p class="mt-0.5 text-xs text-zinc-500 leading-5">
          Tasks and deadlines that are due today, within the hour or overdue — once each, while Daydeck is running.
          {state.platform === 'darwin' ? 'Closing the window keeps Daydeck running (quit with ⌘Q).' : ''}
        </p>
      </div>
      <label class="flex shrink-0 items-center gap-2 text-xs text-zinc-400 cursor-pointer select-none">
        <input type="checkbox" class="accent-indigo-500" checked={state.notifications.enabled} onchange={toggle} disabled={!state.notifications.supported} />
        {state.notifications.supported ? 'On' : 'Not supported'}
      </label>
    </div>
    <button class="btn btn-ghost mt-2 !py-1 text-xs ring-1 ring-zinc-700" onclick={test} disabled={!state.notifications.supported}>Send test</button>
    {#if msg}<p class="mt-2 text-xs {msg.error ? 'text-rose-400' : 'text-emerald-400'}">{msg.text}</p>{/if}
  </div>
{/if}
