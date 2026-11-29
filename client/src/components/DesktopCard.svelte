<script>
  // Settings → "This computer": only shown inside the desktop app. Native
  // reminders (the app asks the backend what's due and shows them here).
  import { desktop } from '../lib/desktop.js';

  let state = $state(null);
  let msg = $state(null); // { text, error }

  async function load() {
    try {
      state = await desktop.getState();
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
    <div class="mt-3 flex items-start justify-between gap-3">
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
