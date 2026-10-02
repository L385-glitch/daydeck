<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { loadWeekCount, saveWeekCount, loadShowKw, saveShowKw } from '../lib/weekPref.js';

  const CAL_COLORS = [
    '#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7',
    '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#71717a', '#64748b',
  ];

  let calendars = $state([]);
  let status = $state(null);
  let newName = $state('');
  let newUrl = $state('');
  let newColor = $state(CAL_COLORS[1]);
  let busy = $state(false);
  let err = $state('');
  let added = $state(false);
  let syncingId = $state(null);
  let syncingAll = $state(false);
  let syncMsg = $state('');
  let colorPickerFor = $state(null);

  let weekCount = $state(loadWeekCount());
  let showKw = $state(loadShowKw());
  let wkMsg = $state('');

  function setWeekCount(n) {
    weekCount = n;
    saveWeekCount(n);
    wkMsg = 'Saved.';
    setTimeout(() => (wkMsg = ''), 2000);
  }

  function toggleShowKw(e) {
    showKw = e.target.checked;
    saveShowKw(showKw);
    wkMsg = 'Saved.';
    setTimeout(() => (wkMsg = ''), 2000);
  }

  let ktUrl = $state('');
  let ktEnvUrl = $state('');
  let ktUser = $state('');
  let ktSaving = $state(false);
  let ktTesting = $state(false);
  let ktMsg = $state('');

  let cbResetting = $state(false);
  let cbMsg = $state('');

  let ntEnabled = $state(false);
  let ntUrl = $state('');
  let ntTopic = $state('');
  let ntDefaultUrl = $state('http://ntfy:2020');
  let ntSaving = $state(false);
  let ntTesting = $state(false);
  let ntMsg = $state('');
  let ntLastSent = $state(null);
  let ntLastError = $state(null);

  async function load() {
    const [cals, st, kt, nt] = await Promise.all([
      api.get('/api/calendars'),
      api.get('/api/calendar/status'),
      api.get('/api/health/config'),
      api.get('/api/notifications'),
    ]);
    calendars = cals;
    status = st;
    ktUrl = kt.url || '';
    ktEnvUrl = kt.env_url || '';
    ktUser = kt.user;
    ntEnabled = nt.enabled;
    ntUrl = nt.url || nt.env_url || nt.default_url || '';
    ntTopic = nt.topic || '';
    ntDefaultUrl = nt.default_url;
    ntLastSent = nt.last_sent;
    ntLastError = nt.last_error;
    if (!ntTopic) ntTopic = suggestTopic();
  }
  load();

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
      await api.patch('/api/health/config', { url: ktUrl.trim() });
      ktMsg = ktUrl.trim() ? 'Saved — the Health widget now uses this URL.' : 'Cleared — falling back to the KALTRACK_URL environment variable.';
    } catch (e) {
      ktMsg = `Failed: ${e.message}`;
    } finally {
      ktSaving = false;
    }
  }

  async function testKtUrl() {
    ktTesting = true;
    ktMsg = '';
    try {
      // Test the URL as typed (falls back to the saved/env URL when the field is empty)
      const r = await api.get(ktUrl.trim() ? `/api/health/summary?url=${encodeURIComponent(ktUrl.trim())}` : '/api/health/summary');
      ktMsg = `Connected — ${r.user}: ${r.protein} g protein${r.proteinTarget ? ` / ${r.proteinTarget} g` : ''}, ${r.kcal} kcal today.`;
    } catch (e) {
      ktMsg = `Failed: ${e.message}`;
    } finally {
      ktTesting = false;
    }
  }

  async function resetCookbook() {
    if (!confirm('Reset the cookbook setup? The onboarding wizard will appear again next time you open the Cookbook tab. Your recipes and likes are kept.')) return;
    cbResetting = true;
    cbMsg = '';
    try {
      await api.del('/api/cookbook/prefs');
      cbMsg = 'Done — open the Cookbook tab to run the setup again.';
    } catch (e) {
      cbMsg = `Failed: ${e.message}`;
    } finally {
      cbResetting = false;
    }
  }

  async function addCalendar() {
    busy = true;
    err = '';
    try {
      await api.post('/api/calendars', { name: newName.trim(), url: newUrl.trim(), color: newColor });
      newName = '';
      newUrl = '';
      added = true;
      setTimeout(() => (added = false), 2000);
      await load();
    } catch (e) {
      err = e.message;
    } finally {
      busy = false;
    }
  }

  async function removeCalendar(cal) {
    if (!confirm(`Remove "${cal.name}" and all its events?`)) return;
    try {
      await api.del(`/api/calendars/${cal.id}`);
      await load();
    } catch (e) {
      err = e.message;
    }
  }

  async function setColor(cal, color) {
    const old = cal.color;
    cal.color = color; // optimistic
    colorPickerFor = null;
    try {
      await api.patch(`/api/calendars/${cal.id}`, { color });
    } catch (e) {
      cal.color = old;
      err = e.message;
    }
  }

  async function toggleCalendar(cal) {
    cal.enabled = !cal.enabled; // optimistic
    try {
      await api.patch(`/api/calendars/${cal.id}`, { enabled: cal.enabled });
    } catch (e) {
      cal.enabled = !cal.enabled;
      err = e.message;
    }
  }

  async function setStudy(cal) {
    const was = !!cal.is_study;
    cal.is_study = !was; // optimistic
    try {
      await api.patch(`/api/calendars/${cal.id}`, { study: cal.is_study });
    } catch (e) {
      cal.is_study = was;
      err = e.message;
    }
  }

  async function syncOne(cal) {
    syncingId = cal.id;
    syncMsg = '';
    try {
      const r = await api.post(`/api/calendars/${cal.id}/sync`);
      syncMsg = `Synced ${r.count} events from "${cal.name}"`;
      await load();
    } catch (e) {
      syncMsg = `Failed: ${e.message}`;
      await load();
    } finally {
      syncingId = null;
    }
  }

  async function syncAll() {
    syncingAll = true;
    syncMsg = '';
    try {
      const r = await api.post('/api/calendar/sync');
      syncMsg = `Synced ${r.count} events`;
      await load();
    } catch (e) {
      syncMsg = `Failed: ${e.message}`;
    } finally {
      syncingAll = false;
    }
  }

  function fmtWhen(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
</script>

<div class="max-w-2xl">
  <h1 class="text-xl font-semibold text-zinc-100">Settings</h1>
  <p class="mt-1 text-sm text-zinc-500">Calendar sync and account.</p>

  <div class="card mt-6 p-5">
    <h2 class="text-sm font-semibold text-zinc-200">This week widget</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      Choose how many weeks the "This week" widget on the Today page shows. With two weeks, the current week is on top
      and the next week appears below it.
    </p>
    <div class="mt-3 flex gap-2">
      <button
        type="button"
        class="btn {weekCount === 1 ? 'btn-primary' : 'btn-ghost'}"
        onclick={() => setWeekCount(1)}
      >
        1 week
      </button>
      <button
        type="button"
        class="btn {weekCount === 2 ? 'btn-primary' : 'btn-ghost'}"
        onclick={() => setWeekCount(2)}
      >
        2 weeks
      </button>
    </div>
    <label class="mt-3 flex cursor-pointer select-none items-center gap-2 text-xs text-zinc-400">
      <input type="checkbox" class="accent-indigo-500" checked={showKw} onchange={toggleShowKw} />
      Show calendar week (KW)
    </label>
    {#if wkMsg}
      <p class="mt-2 text-xs text-emerald-400">{wkMsg}</p>
    {/if}
  </div>

  <div class="card mt-6 p-5">
    <div class="flex items-center justify-between">
      <h2 class="text-sm font-semibold text-zinc-200">Calendars</h2>
      <button class="btn btn-ghost text-xs" onclick={syncAll} disabled={syncingAll || calendars.length === 0}>
        {syncingAll ? 'Syncing…' : 'Sync all now'}
      </button>
    </div>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      Add one entry per calendar. In Google Calendar: open the calendar → <em>Settings &amp; sharing</em> →
      <em>Integrate with other calendars</em> → copy the <em>Private address (iCal)</em> URL.
      Daydeck polls each calendar automatically (default every 5&nbsp;min, set
      <code class="text-zinc-400">CAL_SYNC_MINUTES</code> to change).
    </p>

    {#if calendars.length > 0}
      <div class="mt-4 space-y-2">
        {#each calendars as cal (cal.id)}
          <div class="rounded-lg bg-zinc-950/60 ring-1 ring-zinc-800/60 {cal.enabled ? '' : 'opacity-50'}">
            <div class="flex items-center gap-3 p-3">
            <button
              type="button"
               class="w-4 h-4 rounded-full shrink-0 cursor-pointer ring-2 ring-zinc-400/30 hover:ring-zinc-400/60 hover:scale-110 transition-transform"
              style="background: {cal.color}"
              title="Change color"
              aria-label="Change color"
              onclick={() => (colorPickerFor = colorPickerFor === cal.id ? null : cal.id)}
            ></button>
            <div class="min-w-0 flex-1">
              <p class="text-sm text-zinc-200 truncate">{cal.name}</p>
              <p class="text-[11px] text-zinc-500 font-mono truncate">{cal.url}</p>
              <p class="text-[11px] text-zinc-500 mt-0.5">
                {cal.event_count ?? 0} events · last sync {fmtWhen(cal.last_synced_at)}
                {#if cal.last_error}
                  <span class="text-rose-400"> · {cal.last_error}</span>
                {/if}
              </p>
            </div>
            <button
              type="button"
              class="btn btn-ghost px-2"
              aria-label={cal.enabled ? 'Disable calendar' : 'Enable calendar'}
              title={cal.enabled ? 'Hide events' : 'Show events'}
              onclick={() => toggleCalendar(cal)}
            >
              <Icon name={cal.enabled ? 'check' : 'x'} cls="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              class="btn btn-ghost px-2 {cal.is_study ? '!text-indigo-300 ring-1 ring-indigo-500/40' : ''}"
              aria-label="Mark as study calendar"
              title="Study calendar — courses are imported from this calendar into the Study section"
              onclick={() => setStudy(cal)}
            >
              <Icon name="book" cls="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              class="btn btn-ghost px-2"
              aria-label="Sync calendar"
              title="Sync now"
              disabled={syncingId === cal.id}
              onclick={() => syncOne(cal)}
            >
              {syncingId === cal.id ? '…' : 'Sync'}
            </button>
            <button
              type="button"
              class="btn btn-ghost px-2 hover:text-rose-300"
              aria-label="Remove calendar"
              title="Remove calendar"
              onclick={() => removeCalendar(cal)}
            >
              <Icon name="trash" cls="w-3.5 h-3.5" />
            </button>
            </div>
            {#if colorPickerFor === cal.id}
              <div class="flex flex-wrap items-center gap-1.5 px-3 pb-3">
                <span class="text-[11px] text-zinc-500 mr-1">Color</span>
                {#each CAL_COLORS as c}
                  <button
                    type="button"
                    class="w-5 h-5 rounded-full cursor-pointer ring-2 transition-transform {cal.color === c ? 'ring-zinc-400/80 scale-110' : 'ring-transparent hover:scale-105'}"
                    style="background: {c}"
                    aria-label="Pick color"
                    onclick={() => setColor(cal, c)}
                  ></button>
                {/each}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {:else}
      <p class="mt-4 text-sm text-zinc-600 py-3 text-center">No calendars yet — add your first one below.</p>
    {/if}

    <div class="mt-4 border-t border-zinc-800/60 pt-4">
      <div class="flex flex-wrap gap-2">
        <input class="input w-40 shrink-0" placeholder="Name (e.g. Work)" bind:value={newName} />
        <input
          class="input flex-1 min-w-52 font-mono text-xs"
          placeholder="https://calendar.google.com/calendar/ical/……/private-….ics"
          bind:value={newUrl}
        />
        <button class="btn btn-primary" onclick={addCalendar} disabled={busy || !newName.trim() || !newUrl.trim()}>
          <Icon name="plus" cls="w-3.5 h-3.5" /> Add
        </button>
      </div>
      <div class="mt-2 flex items-center gap-1.5">
        <span class="text-[11px] text-zinc-500 mr-1">Color</span>
        {#each CAL_COLORS as c}
          <button
            type="button"
            class="w-5 h-5 rounded-full cursor-pointer ring-2 transition-transform {newColor === c ? 'ring-zinc-400/80 scale-110' : 'ring-transparent hover:scale-105'}"
            style="background: {c}"
            aria-label="Pick color"
            onclick={() => (newColor = c)}
          ></button>
        {/each}
      </div>
    </div>

    {#if added}
      <p class="mt-2 text-xs text-emerald-400">Calendar added.</p>
    {/if}
    {#if err}
      <p class="mt-2 text-xs text-rose-400">{err}</p>
    {/if}
    {#if syncMsg}
      <p class="mt-2 text-xs text-zinc-300">{syncMsg}</p>
    {/if}

    <div class="mt-4 grid grid-cols-2 gap-3 text-xs">
      <div class="rounded-lg bg-zinc-950/60 p-3">
        <div class="text-zinc-500">Status</div>
        <div class="mt-1 text-zinc-200">{status ? (status.configured ? (status.last_error ? 'error' : 'configured') : 'not configured') : '…'}</div>
      </div>
      <div class="rounded-lg bg-zinc-950/60 p-3">
        <div class="text-zinc-500">Events cached</div>
        <div class="mt-1 text-zinc-200">{status?.count ?? '—'}</div>
      </div>
      <div class="rounded-lg bg-zinc-950/60 p-3">
        <div class="text-zinc-500">Last sync</div>
        <div class="mt-1 text-zinc-200">{fmtWhen(status?.synced_at)}</div>
      </div>
      <div class="rounded-lg bg-zinc-950/60 p-3 col-span-2">
        <div class="text-zinc-500">Last error</div>
        <div class="mt-1 text-rose-300 break-all">{status?.last_error || '—'}</div>
      </div>
    </div>
  </div>

  <div class="card mt-6 p-5">
    <h2 class="text-sm font-semibold text-zinc-200">KalTrack (Health widget)</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      The Health widget on the Today page reads today's protein and energy for profile
      <span class="text-zinc-300">{ktUser}</span> from your KalTrack instance. Enter its URL (as reachable
      <em>from the daydeck container</em>, e.g. your TrueNAS IP with the KalTrack port).
      Leave empty to use the <code class="text-zinc-400">KALTRACK_URL</code> environment variable
      {ktEnvUrl ? `(currently ${ktEnvUrl})` : '(not set)'}.
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <input
        class="input flex-1 min-w-56 font-mono text-xs"
        placeholder="http://100.99.134.99:8770"
        bind:value={ktUrl}
      />
      <button class="btn btn-primary" onclick={saveKtUrl} disabled={ktSaving}>
        {ktSaving ? 'Saving…' : 'Save'}
      </button>
      <button class="btn btn-ghost" onclick={testKtUrl} disabled={ktTesting}>
        {ktTesting ? 'Testing…' : 'Test'}
      </button>
    </div>
    {#if ktMsg}
      <p class="mt-2 text-xs {ktMsg.startsWith('Failed') ? 'text-rose-400' : 'text-emerald-400'}">{ktMsg}</p>
    {/if}
  </div>

  <div class="card mt-6 p-5">
    <div class="flex items-center justify-between">
      <h2 class="text-sm font-semibold text-zinc-200">Notifications (iPhone)</h2>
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
      On your iPhone: install the free <span class="text-zinc-300">ntfy</span> app (App Store) →
      <em>add server</em> with <code class="text-zinc-400">http://&lt;your-TrueNAS-Tailscale-IP&gt;:2020</code> →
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

  <div class="card mt-6 p-5">
    <h2 class="text-sm font-semibold text-zinc-200">Cookbook</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      Run the cookbook setup (onboarding) again. This only clears your saved preferences —
      your recipes, likes and cook history are kept.
    </p>
    <div class="mt-3 flex items-center gap-3">
      <button class="btn btn-danger text-xs" onclick={resetCookbook} disabled={cbResetting}>
        {cbResetting ? 'Resetting…' : 'Reset onboarding'}
      </button>
      {#if cbMsg}
        <span class="text-xs {cbMsg.startsWith('Failed') ? 'text-rose-400' : 'text-emerald-400'}">{cbMsg}</span>
      {/if}
    </div>
  </div>
</div>
