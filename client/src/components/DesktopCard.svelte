<script>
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

  if (desktop && !desktopInfo.state) loadDesktop();
</script>

{#if desktop && state}
  <SettingsSection
    id="desktop"
    title="This computer"
    icon="laptop"
    summary="Daydeck desktop {state.version} · {state.backend.mode === 'server' ? 'shows a Daydeck server' : 'data on this computer'} · reminders {state.notifications.enabled ? 'on' : 'off'}"
  >
    <div>
      <p class="text-[13px] text-zinc-300">Mode</p>
      <div class="mt-2"><ModePicker /></div>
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
