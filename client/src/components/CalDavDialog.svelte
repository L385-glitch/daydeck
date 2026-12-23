<script>
  import { confirmDialog, promptDialog } from '../lib/dialog.svelte.js';
  import Icon from '../components/Icon.svelte';
  import Modal from './Modal.svelte';
  import { api } from '../lib/api.js';
  import CalendarList from './cal/CalendarList.svelte';

  // Calendar accounts: the calendars you have, and two ways to add one — paste
  // a link (ICS feed, view only) or connect an account (CalDAV: openCloud +
  // Radicale with an app token, Nextcloud, or any CalDAV server).
  //   start   { start: 'feed' | 'account', name } opens that form right away
  //   onhelp  opens the "How to add a calendar" guide
  let { open = $bindable(false), onsaved = () => {}, start = null, onhelp = null } = $props();

  let addingFeed = $state(false);
  let accountOpen = $state(false);

  let status = $state(null);
  let form = $state({ url: '', user: '', token: '', insecure: false });
  let saving = $state(false);
  let error = $state('');
  let info = $state('');
  // Another server or user: the calendars of the old login are replaced.
  const otherAccount = $derived(!!status?.configured && (form.url.trim().replace(/\/+$/, '') !== status.url || form.user.trim() !== status.user));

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
      addingFeed = start?.start === 'feed';
      accountOpen = start?.start === 'account';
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
      info = `Connected. ${res.found} calendar${res.found === 1 ? '' : 's'} found.`;
      accountOpen = false;
      await load();
      await onsaved();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  async function disconnect() {
    if (!(await confirmDialog({ title: 'Disconnect CalDAV account?', message: 'Synced calendars are removed from Daydeck. Your calendar app keeps its data.', confirmLabel: 'Disconnect', danger: true }))) return;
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

<Modal bind:open title="Calendar accounts" size="lg">
  <div class="space-y-4">
    <CalendarList onchange={onsaved} bind:adding={addingFeed} feedName={start?.name || ''} version={status?.calendars} {onhelp} />

    {#if !addingFeed && !accountOpen}
      <div class="grid gap-2 sm:grid-cols-2">
        <button type="button" class="flex items-start gap-3 rounded-xl px-3.5 py-3 text-left ring-1 ring-zinc-700 transition-colors hover:bg-zinc-800/60 hover:ring-indigo-500/60" onclick={() => (addingFeed = true)}>
          <Icon name="link" cls="mt-0.5 w-5 h-5 shrink-0 text-indigo-300" />
          <span>
            <span class="block text-sm font-medium text-zinc-100">Add a calendar link</span>
            <span class="mt-0.5 block text-xs leading-[1.1rem] text-zinc-400">Google, Outlook, iCloud, university. You can see events, not change them.</span>
          </span>
        </button>
        {#if !status?.configured}
          <button type="button" class="flex items-start gap-3 rounded-xl px-3.5 py-3 text-left ring-1 ring-zinc-700 transition-colors hover:bg-zinc-800/60 hover:ring-indigo-500/60" onclick={() => (accountOpen = true)}>
            <Icon name="cloud" cls="mt-0.5 w-5 h-5 shrink-0 text-indigo-300" />
            <span>
              <span class="block text-sm font-medium text-zinc-100">Connect an account</span>
              <span class="mt-0.5 block text-xs leading-[1.1rem] text-zinc-400">Nextcloud, openCloud or another CalDAV server. You can also change events.</span>
            </span>
          </button>
        {/if}
      </div>
    {/if}

    {#if status?.configured && !accountOpen}
      <div class="rounded-xl bg-zinc-800/40 px-3.5 py-3 ring-1 ring-zinc-800">
        <p class="flex items-start gap-2 text-[13px] text-zinc-300">
          <Icon name="cloud" cls="mt-0.5 w-4 h-4 shrink-0 text-indigo-300" />
          <span class="min-w-0 break-words">Connected as <span class="text-zinc-100">{status.user}</span> <span class="text-zinc-400">({status.url}), {status.calendars} calendar{status.calendars === 1 ? '' : 's'}</span></span>
        </p>
        <div class="mt-2 flex flex-wrap gap-1">
          <button type="button" class="btn btn-ghost !px-2.5 !py-1.5 text-xs" onclick={connect} disabled={saving}>{saving ? 'Looking…' : 'Look for new calendars'}</button>
          <button type="button" class="btn btn-ghost !px-2.5 !py-1.5 text-xs" onclick={() => (accountOpen = true)} disabled={saving}>Change login</button>
          <button type="button" class="btn btn-ghost ml-auto !px-2.5 !py-1.5 text-xs text-red-400 hover:text-red-300" onclick={disconnect} disabled={saving}>Disconnect</button>
        </div>
      </div>
    {/if}

    {#if accountOpen}
      <form class="space-y-3 rounded-xl bg-zinc-800/40 p-3.5 ring-1 ring-zinc-700" onsubmit={(e) => { e.preventDefault(); connect(); }}>
        <label class="block space-y-1 text-xs font-medium text-zinc-300">
          Server address
          <input class="input w-full" placeholder="https://cloud.example.com" bind:value={form.url} required />
        </label>
        <label class="block space-y-1 text-xs font-medium text-zinc-300">
          Username
          <input class="input w-full" autocomplete="username" bind:value={form.user} required />
        </label>
        <label class="block space-y-1 text-xs font-medium text-zinc-300">
          App password{status?.configured && !otherAccount ? ' (leave empty to keep the current one)' : ''}
          <input class="input w-full" type="password" autocomplete="current-password" bind:value={form.token} placeholder={status?.token_set ? '••••••••' : ''} />
          <span class="block text-xs font-normal leading-[1.1rem] text-zinc-400">Create one in your account settings: “App Tokens” in openCloud, “Security” in Nextcloud. Your normal password won’t work.</span>
        </label>
        <details class="text-xs text-zinc-400" open={!!status?.insecure}>
          <summary class="cursor-pointer hover:text-zinc-200">Advanced</summary>
          <label class="mt-2 flex items-start gap-2">
            <input type="checkbox" class="mt-0.5 accent-indigo-500" bind:checked={form.insecure} />
            <span>Allow a self-signed certificate. Only for your own server at home, because the connection is less secure.</span>
          </label>
          <p class="mt-2">Calendars not found? Enter the full CalDAV address instead of the server address.</p>
        </details>
        {#if otherAccount}<p class="text-xs text-amber-300">Calendars that aren’t in this account are removed from Daydeck. They stay on their server.</p>{/if}
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-ghost text-[13px]" onclick={() => (accountOpen = false)} disabled={saving}>Cancel</button>
          <button class="btn btn-primary text-[13px]" type="submit" disabled={saving}>{saving ? 'Connecting…' : status?.configured ? 'Save' : 'Connect'}</button>
        </div>
      </form>
    {/if}
    {#if error}<p class="text-xs text-red-400" role="alert">{error}</p>{/if}
    {#if info}<p class="text-xs text-emerald-400" role="status">{info}</p>{/if}
  </div>
</Modal>
