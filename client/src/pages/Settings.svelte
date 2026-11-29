<script>
  import { api } from '../lib/api.js';
  import { clearOfflineData } from '../lib/offline.js';
  import Icon from '../components/Icon.svelte';
  import { MODULES } from '../modules/index.js';
  import { isEnabled, saveModules } from '../modules/state.svelte.js';
  import WeatherLocation from '../components/WeatherLocation.svelte';
  import DesktopCard from '../components/DesktopCard.svelte';
  import HowItWorks from '../components/HowItWorks.svelte';
  import { desktopInfo, isServerDisplay } from '../lib/desktopState.svelte.js';

  // Desktop app in "Server display" mode: the settings that belong to the
  // server (ntfy, KalTrack, backup/restore) are hidden here — they are managed
  // in the server's web page. Sections and weather stay: they change what this
  // window shows (and are shared with the server's other devices).
  const serverDisplay = $derived(isServerDisplay());
  let introOpen = $state(false);

  // Integrations that aren't set up show as a compact "Set up" row until opened.
  let ktLoaded = $state(false);
  let ktOpen = $state(false);
  let ntLoaded = $state(false);
  let ntConfigured = $state(false);
  let ntOpen = $state(false);

  // ---------- sections (modules) ----------
  let modSaving = $state('');
  let modMsg = $state('');

  // ---------- data: backup export / import ----------
  let importing = $state(false);
  let dataMsg = $state(null); // { text, error }

  async function importBackup(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    if (!confirm(`Replace ALL Daydeck data with "${file.name}"?\n\nYour current data is kept on the server as an undo copy (app.db.before-import-…). Daydeck restarts afterwards.`)) return;
    importing = true;
    dataMsg = { text: 'Uploading…' };
    try {
      const res = await fetch('/api/backup', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      dataMsg = { text: 'Imported — restarting Daydeck…' };
      await waitForRestart();
      clearOfflineData(); // cached answers and queued writes belong to the old data
      window.location.reload();
    } catch (err) {
      dataMsg = { text: `Import failed: ${err.message}`, error: true };
      importing = false;
    }
  }

  // The server goes down and comes back (Docker restart policy / desktop relaunch).
  async function waitForRestart() {
    await new Promise((r) => setTimeout(r, 1500));
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch('/api/ping', { cache: 'no-store' });
        if (res.ok) return;
      } catch {
        /* still restarting */
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error('Daydeck did not come back after the restart — check that its container restarts automatically.');
  }

  // Version of the backend this page talks to (Docker image, desktop app or dev).
  let version = $state(null);
  api.get('/api/version').then((v) => (version = v)).catch(() => {});

  async function toggleModule(m) {
    if (m.core || modSaving) return;
    const turnOn = !isEnabled(m.id);
    const ids = MODULES.filter((x) => (x.id === m.id ? turnOn : isEnabled(x.id))).map((x) => x.id);
    modSaving = m.id;
    modMsg = '';
    try {
      await saveModules(ids);
      if (turnOn && m.id === 'health') loadKt();
    } catch (e) {
      modMsg = `Failed: ${e.message}`;
    } finally {
      modSaving = '';
    }
  }

  let ktUrl = $state('');
  let ktEnvUrl = $state('');
  let ktUser = $state('');
  let ktEnvUser = $state('');
  let ktSaving = $state(false);
  let ktTesting = $state(false);
  let ktMsg = $state('');
  let ktPin = $state('');
  let ktPinSet = $state(false);
  let ktEnvPin = $state(false);
  const ktConfigured = $derived(!!(ktUrl.trim() || ktEnvUrl));


  let ntEnabled = $state(false);
  let ntUrl = $state('');
  let ntTopic = $state('');
  let ntDefaultUrl = $state('http://ntfy:2020');
  let ntSaving = $state(false);
  let ntTesting = $state(false);
  let ntMsg = $state('');
  let ntLastSent = $state(null);
  let ntLastError = $state(null);

  // KalTrack settings belong to the Health module: only loaded while it's on.
  async function loadKt() {
    const kt = await api.get('/api/health/config');
    ktUrl = kt.url || '';
    ktEnvUrl = kt.env_url || '';
    ktUser = kt.user || '';
    ktEnvUser = kt.env_user || '';
    ktPinSet = !!kt.pin_set;
    ktEnvPin = !!kt.env_pin;
    ktLoaded = true;
  }

  async function loadNt() {
    const nt = await api.get('/api/notifications');
    ntEnabled = nt.enabled;
    ntUrl = nt.url || nt.env_url || nt.default_url || '';
    ntTopic = nt.topic || '';
    ntDefaultUrl = nt.default_url;
    ntLastSent = nt.last_sent;
    ntLastError = nt.last_error;
    ntConfigured = !!(nt.enabled || nt.topic || nt.env_topic);
    ntLoaded = true;
    if (!ntTopic) ntTopic = suggestTopic();
  }
  if (isEnabled('health')) loadKt().catch(() => {});
  loadNt().catch(() => {});

  function suggestTopic() {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    return 'daydeck-' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function saveNt() {
    ntSaving = true;
    ntMsg = '';
    try {
      await api.patch('/api/notifications', { enabled: ntEnabled, url: ntUrl.trim(), topic: ntTopic.trim() });
      ntMsg = 'Saved.';
      const nt = await api.get('/api/notifications');
      ntLastSent = nt.last_sent;
      ntLastError = nt.last_error;
    } catch (e) {
      ntMsg = `Failed: ${e.message}`;
    } finally {
      ntSaving = false;
    }
  }

  async function testNt() {
    ntTesting = true;
    ntMsg = '';
    try {
      await api.post('/api/notifications/test');
      ntMsg = 'Test notification sent — check your phone.';
    } catch (e) {
      ntMsg = `Failed: ${e.message}`;
    } finally {
      ntTesting = false;
    }
  }

  async function saveKtUrl() {
    ktSaving = true;
    ktMsg = '';
    try {
      const body = { url: ktUrl.trim(), user: ktUser.trim() };
      if (ktPin.trim()) body.pin = ktPin.trim(); // empty field = keep the saved PIN
      await api.patch('/api/health/config', body);
      if (body.pin) ktPinSet = true;
      ktPin = '';
      ktMsg = ktUrl.trim() ? 'Saved — the Health widget now uses this URL.' : 'Saved — using the KALTRACK_URL environment variable for the URL.';
    } catch (e) {
      ktMsg = `Failed: ${e.message}`;
    } finally {
      ktSaving = false;
    }
  }

  async function clearKtPin() {
    ktMsg = '';
    try {
      await api.patch('/api/health/config', { pin: '' });
      ktPinSet = false;
      ktMsg = ktEnvPin ? 'PIN removed — falling back to the KALTRACK_PIN environment variable.' : 'PIN removed.';
    } catch (e) {
      ktMsg = `Failed: ${e.message}`;
    }
  }

  async function testKtUrl() {
    ktTesting = true;
    ktMsg = '';
    try {
      // Test the URL and PIN as typed (empty fields fall back to the saved/env values)
      const q = new URLSearchParams();
      if (ktUrl.trim()) q.set('url', ktUrl.trim());
      if (ktPin.trim()) q.set('pin', ktPin.trim());
      if (ktUser.trim()) q.set('user', ktUser.trim());
      const r = await api.get(q.toString() ? `/api/health/summary?${q}` : '/api/health/summary');
      ktMsg = `Connected — ${r.user}: ${r.protein} g protein${r.proteinTarget ? ` / ${r.proteinTarget} g` : ''}, ${r.kcal} kcal today.`;
    } catch (e) {
      ktMsg = `Failed: ${e.message}`;
    } finally {
      ktTesting = false;
    }
  }

  function fmtWhen(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
</script>

<div>
  <div class="flex items-start justify-between gap-3">
    <div>
      <h1 class="text-xl font-semibold text-zinc-100">Settings</h1>
      <p class="mt-1 text-sm text-zinc-500">Calendars are managed on the Calendar page, under Calendar accounts.</p>
    </div>
    <button type="button" class="btn btn-ghost shrink-0 text-xs ring-1 ring-zinc-700" onclick={() => (introOpen = true)}>
      <Icon name="sparkles" cls="w-4 h-4 text-indigo-400" /> How Daydeck works
    </button>
  </div>

  {#if introOpen}
    <div
      class="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
      role="presentation"
      onclick={() => (introOpen = false)}
    >
      <div
        class="card w-full max-w-xl bg-zinc-900 p-5 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="How Daydeck works"
        tabindex="-1"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.key === 'Escape' && (introOpen = false)}
      >
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-sm font-semibold text-zinc-200">How Daydeck works</h2>
          <button type="button" class="btn btn-ghost !p-1" aria-label="Close" onclick={() => (introOpen = false)}><Icon name="x" cls="w-4 h-4" /></button>
        </div>
        <HowItWorks onDone={() => (introOpen = false)} doneLabel="Done" />
      </div>
    </div>
  {/if}

  <div class="mt-6 grid items-start gap-6 xl:grid-cols-2">
  <div class="card p-5 xl:col-span-2">
    <h2 class="text-sm font-semibold text-zinc-200">Sections</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      Choose which parts of Daydeck you use. A switched-off section disappears from the tabs and the Today page,
      but nothing is deleted: switch it back on and everything is still there.
    </p>
    <div class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {#each MODULES as m (m.id)}
        {@const on = isEnabled(m.id)}
        <button
          type="button"
          class="flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm ring-1 transition-colors {m.core
            ? 'cursor-default text-zinc-300 ring-zinc-800'
            : on
              ? 'cursor-pointer bg-indigo-500/10 text-zinc-200 ring-indigo-500/40'
              : 'cursor-pointer text-zinc-400 ring-zinc-800 hover:text-zinc-200 hover:ring-zinc-700'}"
          aria-pressed={on}
          disabled={m.core || modSaving === m.id}
          onclick={() => toggleModule(m)}
        >
          <Icon name={m.nav.icon} cls="mt-0.5 w-4 h-4 shrink-0 {on ? 'text-indigo-400' : 'text-zinc-500'}" />
          <span class="flex-1 min-w-0">
            <span class="block">{m.nav.label}</span>
            <span class="block text-[11px] leading-4 text-zinc-500">{m.core ? 'Always on' : m.description}</span>
          </span>
          {#if !m.core}
            <Icon name={on ? 'check' : 'plus'} cls="mt-0.5 w-4 h-4 shrink-0 {on ? 'text-emerald-400' : ''}" />
          {/if}
        </button>
      {/each}
    </div>
    {#if modMsg}
      <p class="mt-2 text-xs text-rose-400">{modMsg}</p>
    {/if}
  </div>

  <DesktopCard />

  <div class="card p-5">
    <h2 class="text-sm font-semibold text-zinc-200">Weather</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      The Today schedule and the calendar show a daily forecast for this place (from
      <a href="https://open-meteo.com" target="_blank" rel="noopener" class="text-zinc-300 underline decoration-zinc-600 hover:text-zinc-100">Open-Meteo</a>,
      no account needed).
    </p>
    <div class="mt-3"><WeatherLocation /></div>
  </div>

  {#if serverDisplay}
  <div class="card p-5">
    <h2 class="text-sm font-semibold text-zinc-200">Server settings</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      This window shows your Daydeck server <span class="text-zinc-300">{desktopInfo.state?.backend?.origin}</span>.
      Phone notifications, KalTrack and backups belong to the server: open that address in your browser to change them.
      Reminders on this computer are under This computer.
    </p>
  </div>
  {:else if isEnabled('health') && ktLoaded && !ktConfigured && !ktOpen}
  <div class="card p-5 flex items-center justify-between gap-3">
    <div>
      <h2 class="text-sm font-semibold text-zinc-200">KalTrack (Health widget)</h2>
      <p class="mt-1 text-xs text-zinc-500">Not set up. Connect a KalTrack instance to see protein and energy on the Today page.</p>
    </div>
    <button class="btn btn-ghost shrink-0 ring-1 ring-zinc-700 text-xs" onclick={() => (ktOpen = true)}>Set up</button>
  </div>
  {:else if isEnabled('health')}
  <div class="card p-5">
    <h2 class="text-sm font-semibold text-zinc-200">KalTrack (Health widget)</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      The Health widget on the Today page reads today's protein and energy for a profile
      of your KalTrack instance. Enter its URL (as reachable
      <em>from the daydeck container</em>, e.g. your NAS IP with the KalTrack port) and the profile name
      (leave empty to use {ktEnvUser ? `KALTRACK_USER (currently ${ktEnvUser})` : 'the only profile, if there is just one'}).
      Leave empty to use the <code class="text-zinc-400">KALTRACK_URL</code> environment variable
      {ktEnvUrl ? `(currently ${ktEnvUrl})` : '(not set)'}.
      If the profile has a PIN in KalTrack, enter it below so daydeck can log in.
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <input
        class="input flex-1 min-w-56 font-mono text-xs"
        placeholder="http://<nas-ip>:8770"
        bind:value={ktUrl}
      />
      <input
        class="input w-36 text-xs"
        autocomplete="off"
        placeholder={ktEnvUser || 'Profile'}
        bind:value={ktUser}
      />
      <input
        class="input w-36 font-mono text-xs"
        type="password"
        inputmode="numeric"
        autocomplete="off"
        placeholder={ktPinSet ? 'PIN saved' : ktEnvPin ? 'PIN from env' : 'Profile PIN'}
        bind:value={ktPin}
      />
      <button class="btn btn-primary" onclick={saveKtUrl} disabled={ktSaving}>
        {ktSaving ? 'Saving…' : 'Save'}
      </button>
      <button class="btn btn-ghost" onclick={testKtUrl} disabled={ktTesting}>
        {ktTesting ? 'Testing…' : 'Test'}
      </button>
    </div>
    {#if ktPinSet}
      <button class="mt-2 text-[11px] text-zinc-500 hover:text-zinc-300 underline" onclick={clearKtPin}>Remove saved PIN</button>
    {/if}
    {#if ktMsg}
      <p class="mt-2 text-xs {ktMsg.startsWith('Failed') ? 'text-rose-400' : 'text-emerald-400'}">{ktMsg}</p>
    {/if}
  </div>
  {/if}

  {#if serverDisplay}
    <!-- managed on the server -->
  {:else if ntLoaded && !ntConfigured && !ntOpen}
  <div class="card p-5 flex items-center justify-between gap-3">
    <div>
      <h2 class="text-sm font-semibold text-zinc-200">Notifications (phone)</h2>
      <p class="mt-1 text-xs text-zinc-500">Not set up. Get a push notification when tasks and deadlines are due (via ntfy).</p>
    </div>
    <button class="btn btn-ghost shrink-0 ring-1 ring-zinc-700 text-xs" onclick={() => (ntOpen = true)}>Set up</button>
  </div>
  {:else}
  <div class="card p-5">
    <div class="flex items-center justify-between">
      <h2 class="text-sm font-semibold text-zinc-200">Notifications (phone)</h2>
      <label class="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer select-none">
        <input type="checkbox" class="accent-indigo-500" bind:checked={ntEnabled} />
        Enabled
      </label>
    </div>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      Daydeck sends a push notification for every task and study deadline that is
      <em>due today</em>, <em>due within the next hour</em> or <em>overdue</em> — once per item, so
      you are not spammed. It does this via
      <a href="https://ntfy.sh" target="_blank" rel="noopener" class="text-zinc-300 underline decoration-zinc-600 hover:text-zinc-100">ntfy</a>,
      a small server that runs next to Daydeck.
    </p>
    <p class="mt-2 text-xs text-zinc-500 leading-5">
      On your phone: install the free <span class="text-zinc-300">ntfy</span> app (App Store / Google Play) →
      <em>add server</em> with <code class="text-zinc-400">http://&lt;your-server-address&gt;:2020</code> →
      subscribe to the topic below.
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <input
        class="input flex-1 min-w-44 font-mono text-xs"
        placeholder={ntDefaultUrl}
        bind:value={ntUrl}
      />
      <input
        class="input w-44 font-mono text-xs"
        placeholder="topic"
        bind:value={ntTopic}
      />
      <button class="btn btn-primary" onclick={saveNt} disabled={ntSaving}>
        {ntSaving ? 'Saving…' : 'Save'}
      </button>
      <button class="btn btn-ghost" onclick={testNt} disabled={ntTesting}>
        {ntTesting ? 'Sending…' : 'Send test'}
      </button>
    </div>
    {#if ntMsg}
      <p class="mt-2 text-xs {ntMsg.startsWith('Failed') ? 'text-rose-400' : 'text-emerald-400'}">{ntMsg}</p>
    {/if}
    <div class="mt-3 grid grid-cols-2 gap-3 text-xs">
      <div class="rounded-lg bg-zinc-950/60 p-3">
        <div class="text-zinc-500">Last notification sent</div>
        <div class="mt-1 text-zinc-200">{fmtWhen(ntLastSent)}</div>
      </div>
      <div class="rounded-lg bg-zinc-950/60 p-3">
        <div class="text-zinc-500">Last error</div>
        <div class="mt-1 text-rose-300 break-all">{ntLastError || '—'}</div>
      </div>
    </div>
  </div>
  {/if}
</div>
  {#if !serverDisplay}
  <div class="card p-5 mt-6">
    <h2 class="text-sm font-semibold text-zinc-200">Data</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      Download a backup of everything (tasks, calendars, study, notes, settings) as one file, or restore one —
      e.g. to move from this computer to your server. Restoring replaces all current data; the current data is kept
      as an undo copy next to the database.
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <a class="btn btn-primary text-xs" href="/api/backup" download>Download backup</a>
      <label class="btn btn-ghost text-xs ring-1 ring-zinc-700 {importing ? 'opacity-40 pointer-events-none' : ''}">
        Restore from file…
        <input type="file" accept=".db,application/vnd.sqlite3,application/octet-stream" class="hidden" onchange={importBackup} disabled={importing} />
      </label>
    </div>
    {#if dataMsg}<p class="mt-2 text-xs {dataMsg.error ? 'text-rose-400' : 'text-emerald-400'}" role="status">{dataMsg.text}</p>{/if}
  </div>
  {/if}

  {#if version}
    <p class="mt-8 text-center text-[11px] text-zinc-600" title={version.commit ? `commit ${version.commit}` : ''}>
      Daydeck {version.label}
    </p>
  {/if}
</div>
