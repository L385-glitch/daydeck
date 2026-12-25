<script>
  import { tr } from '../i18n/index.js';
  import { confirmDialog, promptDialog } from '../lib/dialog.svelte.js';
  // Desktop app only: Standalone or Server display. Used in Settings → This
  // computer and on the first-launch screen. Picking the other mode shows what
  // it takes (a server address, or a confirm); switching restarts the app.
  import Icon from './Icon.svelte';
  import { desktop } from '../lib/desktop.js';
  import { desktopInfo } from '../lib/desktopState.svelte.js';

  const backend = $derived(desktopInfo.state?.backend || { mode: 'local' });
  const current = $derived(backend.mode === 'server' ? 'server' : 'local');
  let picked = $state(null); // null = the current mode
  const selected = $derived(picked || current);

  let serverUrl = $state(desktopInfo.state?.backend?.server || desktopInfo.state?.backend?.fallbackFrom || '');
  let serverMsg = $state(null); // { text, error }
  let busy = $state(false);

  const MODES = [
    {
      id: 'local',
      title: tr('Standalone'),
      icon: 'panelLeft',
      text: tr('Everything is stored on this computer. Nothing else to run.'),
    },
    {
      id: 'server',
      title: tr('Server display'),
      icon: 'cloud',
      text: tr('Shows your Daydeck server (e.g. Docker on a NAS): the same data as in the browser and on your phone, live.'),
    },
  ];

  async function testServer() {
    busy = true;
    serverMsg = null;
    try {
      const r = await desktop.testServer(serverUrl);
      serverMsg = r.ok ? { text: r.version ? tr('Found Daydeck v{version} at {origin}.', { version: r.version, origin: r.origin }) : tr('Found Daydeck at {origin}.', { origin: r.origin }) } : { text: r.error, error: true };
    } catch (e) {
      serverMsg = { text: e.message, error: true };
    } finally {
      busy = false;
    }
  }

  async function useServer(url) {
    const leaving = url ? tr('Daydeck will show the data of that server and restart.') : tr('Daydeck will show this computer\'s own data again and restart.');
    if (!(await confirmDialog({ title: url ? tr('Switch to Server display?') : tr('Switch to Standalone?'), message: `${leaving}\n\n${tr('Nothing is copied or deleted: this computer\'s data stays here, the server\'s data stays on the server.')}`, confirmLabel: tr('Switch and restart') }))) return;
    busy = true;
    serverMsg = null;
    try {
      const r = await desktop.useServer(url);
      if (!r.ok) throw new Error(r.error);
      serverMsg = { text: tr('Restarting…') };
    } catch (e) {
      serverMsg = { text: e.message, error: true };
      busy = false;
    }
  }
</script>

<div class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={tr('Mode')}>
  {#each MODES as m (m.id)}
    {@const on = selected === m.id}
    <button
      type="button"
      role="radio"
      aria-checked={on}
      class="flex items-start gap-3 rounded-lg px-3 py-3 text-left ring-1 transition-colors cursor-pointer {on ? 'bg-indigo-500/10 ring-indigo-500/40' : 'ring-zinc-800 hover:ring-zinc-700'}"
      onclick={() => {
        picked = m.id === current ? null : m.id;
        serverMsg = null;
      }}
      disabled={busy}
    >
      <Icon name={m.icon} cls="mt-0.5 w-5 h-5 shrink-0 {on ? 'text-indigo-400' : 'text-zinc-500'}" />
      <span>
        <span class="block text-sm text-zinc-200">
          {m.title}{#if current === m.id}<span class="ml-2 text-[11px] text-zinc-500">{tr('current')}</span>{/if}
        </span>
        <span class="block text-xs leading-5 text-zinc-500">{m.text}</span>
      </span>
    </button>
  {/each}
</div>

<div class="mt-3">
  {#if selected === 'server' && current === 'server'}
    <p class="text-xs text-zinc-500 leading-5">
      {tr('Showing')} <span class="text-zinc-300">{backend.origin}</span>. {tr('Settings that belong to the server (phone notifications, backups) are managed in its web page; open that address in your browser.')}
    </p>
  {:else if selected === 'server'}
    {#if backend.fallbackFrom}
      <p class="mb-2 text-xs leading-5 text-amber-300">{tr('Your server {fallbackFrom} couldn\'t be reached at launch — showing this computer\'s data for now.', { fallbackFrom: backend.fallbackFrom })}</p>
    {/if}
    <div class="flex flex-wrap gap-2">
      <input class="input flex-1 min-w-52 font-mono text-xs" placeholder={tr('http://<server-address>:3000')} bind:value={serverUrl} aria-label={tr('Daydeck server address')} />
      <button class="btn btn-ghost text-xs ring-1 ring-zinc-700" onclick={testServer} disabled={busy || !serverUrl.trim()}>{tr('Test')}</button>
      <button class="btn btn-primary text-xs" onclick={() => useServer(serverUrl)} disabled={busy || !serverUrl.trim()}>{tr('Connect')}</button>
    </div>
  {:else if current === 'server'}
    <p class="text-xs text-zinc-500 leading-5">{tr('Daydeck restarts and shows the data stored on this computer. The server keeps its data.')}</p>
    <button class="btn btn-primary mt-2 text-xs" onclick={() => useServer(null)} disabled={busy}>{tr('Switch to Standalone')}</button>
  {:else if backend.fallbackFrom}
    <p class="text-xs leading-5 text-amber-300">
      {tr('Your server {fallbackFrom} couldn\'t be reached at launch — showing this computer\'s data for now. Pick Server display to reconnect.', { fallbackFrom: backend.fallbackFrom })}
    </p>
  {/if}
  {#if serverMsg}<p class="mt-2 text-xs {serverMsg.error ? 'text-rose-400' : 'text-emerald-400'}">{serverMsg.text}</p>{/if}
</div>
