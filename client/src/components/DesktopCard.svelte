<script>
  import Icon from './Icon.svelte';
  import SettingsSection from './SettingsSection.svelte';
  // Settings → "This computer": only shown inside the desktop app.
  //  - Mode: Standalone (this computer's own data, built-in server) or
  //    Server display (the window shows a Daydeck server, e.g. the Docker
  //    install on a NAS — live, in sync with browser + phone). Switching
  //    restarts the app; nothing is copied or deleted.
  //  - Native reminders (the app asks its backend what's due and shows them).
  import { desktop } from '../lib/desktop.js';
  import { desktopInfo, loadDesktop } from '../lib/desktopState.svelte.js';
  import ModePicker from './ModePicker.svelte';

  const state = $derived(desktopInfo.state);
  let msg = $state(null); // { text, error }

  async function toggle() {
    msg = null;
    try {
      desktopInfo.state = await desktop.setNotifications(!state.notifications.enabled);
    } catch (e) {
      msg = { text: e.message, error: true };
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

  // Server mode: the Docker command to update the server (the desktop app
  // checks GitHub; older desktop apps don't have desktop.serverUpdate).
  let checking = $state(false);
  async function serverUpdate() {
    checking = true;
    try {
      desktopInfo.state = await desktop.serverUpdate();
    } finally {
      checking = false;
    }
  }
  const upd = $derived(state?.backend?.update || null);

  // "Check for updates" for the app itself (older desktop apps don't have it).
  let checkingApp = $state(false);
  async function checkApp() {
    checkingApp = true;
    try {
      desktopInfo.state = await desktop.checkForUpdates();
    } finally {
      checkingApp = false;
    }
  }

  if (desktop && !desktopInfo.state) loadDesktop();
</script>

{#if desktop && state}
  <SettingsSection
    id="desktop"
    title="This computer"
    icon="laptop"
    summary="Daydeck desktop {state.version} · {state.backend.mode === 'server' ? 'shows a Daydeck server' : 'data on this computer'} · reminders {state.notifications.enabled ? 'on' : 'off'}"
  >
    {#if desktop.checkForUpdates}
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-[13px] text-zinc-300">Daydeck {state.version}</p>
          <p class="text-xs text-zinc-500">Updates download by themselves and install on restart.</p>
        </div>
        <button class="btn btn-ghost !py-1 text-xs ring-1 ring-zinc-700" onclick={checkApp} disabled={checkingApp}>
          <Icon name="refresh" cls="w-3.5 h-3.5 {checkingApp ? 'animate-spin' : ''}" />{checkingApp ? 'Checking…' : 'Check for updates'}
        </button>
      </div>
    {/if}
    <div>
      <p class="text-[13px] text-zinc-300">Mode</p>
      <div class="mt-2"><ModePicker /></div>
      {#if state.backend.mode === 'server' && desktop.serverUpdate}
        <div class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-900/60 px-3 py-2 ring-1 {upd?.available ? 'ring-indigo-500/40' : 'ring-zinc-800'}">
          <p class="text-xs text-zinc-400">
            {#if upd?.available}
              <span class="text-indigo-200">Server update available:</span> {upd.server} → {upd.latest}{upd.appNewer ? ' · this app is newer than the server' : ''}
            {:else if upd}
              Server runs {upd.server}{upd.latest ? ' — up to date' : ''}
            {:else}
              Server updates: the app checks GitHub and gives you the Docker command.
            {/if}
          </p>
          <button class="btn btn-ghost !py-1 text-xs ring-1 ring-zinc-700" onclick={serverUpdate} disabled={checking}>{checking ? 'Checking…' : upd?.available ? 'Update server…' : 'Check server'}</button>
        </div>
      {/if}
      {#if state.backend.mode !== 'server'}
        <p class="mt-2 text-[11px] text-zinc-600 leading-4">
          To move this computer's data to a server: Data → Download backup here, then Restore it in the server's Settings.
        </p>
      {/if}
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
  </SettingsSection>
{/if}
