<script>
  import { api } from '../lib/api.js';

  let url = $state('');
  let saved = $state(false);
  let busy = $state(false);
  let err = $state('');
  let status = $state(null);

  async function load() {
    const [s, st] = await Promise.all([api.get('/api/settings'), api.get('/api/calendar/status')]);
    url = s.calendar_url || '';
    status = st;
  }
  load();

  async function save() {
    busy = true;
    err = '';
    try {
      await api.post('/api/settings', { calendar_url: url.trim() || null });
      saved = true;
      setTimeout(() => (saved = false), 2000);
      await load();
    } catch (e) {
      err = e.message;
    } finally {
      busy = false;
    }
  }

  let syncing = $state(false);
  let syncMsg = $state('');
  async function syncNow() {
    syncing = true;
    syncMsg = '';
    try {
      const r = await api.post('/api/calendar/sync');
      syncMsg = `Synced ${r.count} events`;
      await load();
    } catch (e) {
      syncMsg = `Failed: ${e.message}`;
    } finally {
      syncing = false;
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
    <h2 class="text-sm font-semibold text-zinc-200">Google Calendar</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      In Google Calendar: open your calendar → <em>Settings &amp; sharing</em> → <em>Integrate calendar</em> →
      copy the <em>Secret address in iCal format</em> and paste it below. Daydeck polls it automatically
      (default every 5&nbsp;min, set <code class="text-zinc-400">CAL_SYNC_MINUTES</code> to change).
    </p>
    <div class="mt-4 flex gap-2">
      <input
        class="input flex-1 font-mono text-xs"
        placeholder="https://calendar.google.com/calendar/ical/……/private-….ics"
        bind:value={url}
      />
      <button class="btn btn-primary" onclick={save} disabled={busy}>Save</button>
      <button class="btn btn-ghost" onclick={syncNow} disabled={syncing || !status?.configured}>
        {syncing ? 'Syncing…' : 'Sync now'}
      </button>
    </div>
    {#if saved}
      <p class="mt-2 text-xs text-emerald-400">Saved.</p>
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

  <div class="card mt-4 p-5">
    <h2 class="text-sm font-semibold text-zinc-200">Account</h2>
    <p class="mt-1 text-xs text-zinc-500">
      The login PIN was printed in the container logs when it was first generated.
      If you ever lose it, delete the <code class="text-zinc-400">pin_hash</code> row from the
      <code class="text-zinc-400">settings</code> table in the data volume and a new PIN will be generated on next start.
    </p>
  </div>
</div>
