<script>
  import { loc, tr } from '../i18n/index.js';
  import { confirmDialog, promptDialog } from '../lib/dialog.svelte.js';
  import { api } from '../lib/api.js';
  import { clearOfflineData } from '../lib/offline.js';
  import Icon from '../components/Icon.svelte';
  import LanguagePicker from '../components/LanguagePicker.svelte';
  import { MODULES } from '../modules/index.js';
  import { isEnabled, saveModules } from '../modules/state.svelte.js';
  import WeatherLocation from '../components/WeatherLocation.svelte';
  import DesktopCard from '../components/DesktopCard.svelte';
  import PhoneCard from '../components/PhoneCard.svelte';
  import ThisPhoneCard from '../components/phone/ThisPhoneCard.svelte';
  import { PHONE } from '../lib/net.js';
  import SettingsSection from '../components/SettingsSection.svelte';
  import HowItWorks from '../components/HowItWorks.svelte';
  import Modal from '../components/Modal.svelte';
  import { runShortcut } from '../lib/shortcuts.js';
  import { startTourOnToday } from '../lib/tour.svelte.js';
  import { desktopInfo, isServerDisplay } from '../lib/desktopState.svelte.js';
  import { feedback, loadFeedback, openFeedback, ownerName, OwnerName } from '../lib/feedback.svelte.js';

  // Desktop app in "Server display" mode: the settings that belong to the
  // server (ntfy, backup/restore) are hidden here — they are managed
  // in the server's web page. Sections and weather stay: they change what this
  // window shows (and are shared with the server's other devices).
  const serverDisplay = $derived(isServerDisplay());
  // The desktop app with its own data: reminders are notifications of this
  // computer (DesktopCard), ntfy belongs to a server. Whoever set it up here
  // anyway keeps seeing it.
  const standalone = $derived(version?.channel === 'desktop');
  let introOpen = $state(false);

  let ntLoaded = $state(false);
  let ntConfigured = $state(false);

  // One-line status of each collapsed card.
  let weatherPlace = $state('');
  api.get('/api/weather/location').then((r) => (weatherPlace = r?.location?.place || '')).catch(() => {});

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
    if (!(await confirmDialog({ title: tr('Replace all data?'), message: tr('Everything in Daydeck is replaced with "{name}".\n\nYour current data is kept as an undo copy next to the database (app.db.before-import-…). Daydeck restarts afterwards.', { name: file.name }), confirmLabel: tr('Replace and restart'), danger: true }))) return;
    importing = true;
    dataMsg = { text: tr('Uploading…') };
    try {
      const res = await fetch('/api/backup', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || tr('HTTP {status}', { status: res.status }));
      dataMsg = { text: tr('Imported — restarting Daydeck…') };
      await waitForRestart();
      clearOfflineData(); // cached answers and queued writes belong to the old data
      window.location.reload();
    } catch (err) {
      dataMsg = { text: tr('Import failed: {message}', { message: err.message }), error: true };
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
    throw new Error(tr('Daydeck did not come back after the restart — check that its container restarts automatically.'));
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
    } catch (e) {
      modMsg = tr('Failed: {message}', { message: e.message });
    } finally {
      modSaving = '';
    }
  }

  let ntEnabled = $state(false);
  let ntUrl = $state('');
  let ntTopic = $state('');
  let ntFrom = $state('08:00');
  let ntDefaultUrl = $state('http://ntfy:2020');
  let ntSaving = $state(false);
  let ntTesting = $state(false);
  let ntMsg = $state('');
  let ntBad = $state(false); // ntMsg is an error
  let ntLastSent = $state(null);
  let ntLastError = $state(null);

  async function loadNt() {
    const nt = await api.get('/api/notifications');
    ntEnabled = nt.enabled;
    ntUrl = nt.url || nt.env_url || nt.default_url || '';
    ntTopic = nt.topic || '';
    ntFrom = nt.from || ntFrom;
    ntDefaultUrl = nt.default_url;
    ntLastSent = nt.last_sent;
    ntLastError = nt.last_error;
    ntConfigured = !!(nt.enabled || nt.topic || nt.env_topic);
    ntLoaded = true;
    if (!ntTopic) ntTopic = suggestTopic();
  }
  loadNt().catch(() => {});

  function suggestTopic() {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    return 'daydeck-' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  const storeNt = () => api.patch('/api/notifications', { enabled: ntEnabled, url: ntUrl.trim(), topic: ntTopic.trim(), ...(ntFrom ? { from: ntFrom } : {}) });
  async function saveNt() {
    ntSaving = true;
    ntBad = false;
    ntMsg = '';
    try {
      await storeNt();
      ntMsg = tr('Saved.');
      const nt = await api.get('/api/notifications');
      ntLastSent = nt.last_sent;
      ntLastError = nt.last_error;
    } catch (e) {
      ntBad = true;
      ntMsg = tr('Failed: {message}', { message: e.message });
    } finally {
      ntSaving = false;
    }
  }

  // Saves first, so the test uses what's in the fields. It's sent even when
  // reminders are switched off, and says so then.
  async function testNt() {
    ntTesting = true;
    ntBad = false;
    ntMsg = '';
    try {
      await storeNt();
      await api.post('/api/notifications/test');
      ntMsg = ntEnabled ? tr('Test notification sent — check your phone.') : tr('Test notification sent. Reminders themselves are still off: tick “Enabled” and save.');
    } catch (e) {
      ntBad = true;
      ntMsg = tr('Failed: {message}', { message: e.message });
    } finally {
      ntTesting = false;
    }
  }

  // ---------- feedback to the developer (hidden without a feedback relay) ----------
  loadFeedback();
  const FB_LABEL = { bug: tr('Bug'), idea: tr('Idea'), other: tr('Message'), answer: tr('Answer'), reply: tr('Reply'), question: tr('Question') };
  const fbSummary = $derived.by(() => {
    const pending = feedback.history.filter((m) => m.direction === 'out' && m.status === 'pending').length;
    if (pending) return tr('{pending} waiting to be sent', { pending });
    if (feedback.inbox.length) return tr('{n} new from {owner} — on Today', { n: feedback.inbox.length, owner: ownerName() });
    return tr('Report a bug or suggest an idea — {owner} can answer', { owner: ownerName() });
  });

  function fmtWhen(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return `${d.toLocaleDateString(loc, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })}`;
  }
</script>

<div>
  <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
    <div>
      <h1 class="text-xl font-semibold text-zinc-100">{tr('Settings')}</h1>
      <p class="mt-1 text-sm text-zinc-500">
        {tr('Calendars are managed on the Calendar page —')}
        <a href="#/calendar?accounts=1" class="text-zinc-300 underline decoration-zinc-600 hover:text-zinc-100">{tr('Calendar accounts')}</a>.
      </p>
    </div>
    <div class="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
      <button type="button" class="btn btn-ghost text-xs ring-1 ring-zinc-700 max-md:!hidden" onclick={() => runShortcut('help')} title={tr('Or press ?')}>
        <kbd class="rounded bg-zinc-800 px-1 font-mono text-[10px] text-zinc-300">?</kbd> {tr('Shortcuts')}
      </button>
      <button type="button" class="btn btn-ghost text-xs ring-1 ring-zinc-700" onclick={() => (introOpen = true)}>
        <Icon name="sparkles" cls="w-4 h-4 text-indigo-400" /> {tr('How Daydeck works')}
      </button>
      <button
        type="button"
        class="btn btn-ghost text-xs ring-1 ring-zinc-700"
        onclick={startTourOnToday}
      >
        <Icon name="target" cls="w-4 h-4 text-indigo-400" /> {tr('Quick tour')}
      </button>
    </div>
  </div>

  <Modal bind:open={introOpen} title={tr('How Daydeck works')} size="lg">
    <HowItWorks onDone={() => (introOpen = false)} doneLabel={tr('Done')} />
  </Modal>

  <div class="mt-6">
  <div class="card p-5">
    <h2 class="text-sm font-semibold text-zinc-200">{tr('Sections')}</h2>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      {tr('Choose which parts of Daydeck you use. A switched-off section disappears from the tabs and the Today page, but nothing is deleted: switch it back on and everything is still there.')}
    </p>
    <p class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
      <span class="text-zinc-500">{tr('Always on:')}</span>
      {#each MODULES.filter((m) => m.core) as m (m.id)}
        <span class="inline-flex items-center gap-1"><Icon name={m.nav.icon} cls="w-3.5 h-3.5 text-zinc-500" />{m.nav.label}</span>
      {/each}
    </p>
    <div class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {#each MODULES.filter((m) => !m.core) as m (m.id)}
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
            <span class="block text-[11px] leading-4 text-zinc-500">{m.core ? tr('Always on') : m.description}</span>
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

  </div>

  <div class="card mt-6 flex flex-wrap items-center justify-between gap-3 p-4">
    <div class="min-w-0 flex-1 basis-56">
      <h2 class="text-sm font-semibold text-zinc-200">{tr('Language')}</h2>
      <p class="mt-0.5 text-xs leading-5 text-zinc-500">{tr('Dates and times follow it too. What you typed yourself stays as it is.')}</p>
    </div>
    <LanguagePicker />
  </div>

  <!-- Everything else: collapsed until opened (Settings stays short). -->
  <div class="mt-6 flex flex-col gap-3">
  <DesktopCard />
  {#if PHONE}<ThisPhoneCard />{:else}<PhoneCard />{/if}

  <SettingsSection id="weather" title={tr('Weather')} icon="cloudSun" summary={weatherPlace ? tr('Forecast for {weatherPlace}', { weatherPlace }) : tr('No place set — no forecast on Today and in the calendar')}>
    <p class="text-xs text-zinc-500 leading-5">
      {tr('The Today schedule and the calendar show a daily forecast for this place (from')}
      <a href="https://open-meteo.com" target="_blank" rel="noopener" class="text-zinc-300 underline decoration-zinc-600 hover:text-zinc-100">Open-Meteo</a>{tr(', no account needed).')}
    </p>
    <div class="mt-3"><WeatherLocation /></div>
  </SettingsSection>

  {#if feedback.enabled}
  <SettingsSection id="feedback" title={tr('Feedback')} icon="message" summary={fbSummary}>
    <p class="text-xs text-zinc-500 leading-5">
      {tr('Found a bug, missing something, or just want to say something? It goes straight to {owner} (via Telegram). {owner2}\'s answers and the occasional question show up on your Today page.', { owner: ownerName(), owner2: OwnerName() })}
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <button type="button" class="btn btn-primary text-xs" onclick={() => openFeedback({ kind: 'bug' })}><Icon name="bug" cls="w-3.5 h-3.5" />{tr('Report a bug')}</button>
      <button type="button" class="btn btn-ghost text-xs ring-zinc-700!" onclick={() => openFeedback({ kind: 'idea' })}><Icon name="lightbulb" cls="w-3.5 h-3.5" />{tr('Suggest an idea')}</button>
      <button type="button" class="btn btn-ghost text-xs ring-zinc-700!" onclick={() => openFeedback({ kind: 'other' })}><Icon name="message" cls="w-3.5 h-3.5" />{tr('Something else')}</button>
    </div>
    {#if feedback.history.length}
      <h3 class="mt-5 text-xs font-semibold text-zinc-400">{tr('Messages')}</h3>
      <ul class="mt-2 flex flex-col gap-2">
        {#each feedback.history as m (m.id)}
          {@const mine = m.direction === 'out'}
          <li class="rounded-lg px-3 py-2 text-[13px] leading-5 ring-1 {mine ? 'ring-zinc-800' : 'bg-indigo-500/5 ring-indigo-500/25'}">
            <div class="flex items-center gap-2 text-[11px] text-zinc-500">
              <span class="font-medium {mine ? 'text-zinc-400' : 'text-indigo-300'}">{mine ? tr('You · {FB_LABEL}', { FB_LABEL: FB_LABEL[m.kind] }) : `${OwnerName()} · ${FB_LABEL[m.kind]}`}</span>
              <span>{fmtWhen(m.created_at)}</span>
              {#if mine && m.status === 'pending'}<span class="text-amber-300" title={m.error || ''}>{tr('waiting to be sent')}</span>{/if}
              {#if mine && m.status === 'failed'}<span class="text-rose-400" title={m.error || ''}>{tr('not sent: {error}', { error: m.error })}</span>{/if}
              {#if !mine && (m.read_at || m.answered_at) && m.kind === 'reply'}
                <button type="button" class="ml-auto text-zinc-400 hover:text-zinc-200" onclick={() => openFeedback({ replyTo: m })}>{tr('Reply')}</button>
              {/if}
              {#if !mine && m.kind === 'question' && !m.answered_at && m.status !== 'closed'}
                <button type="button" class="ml-auto text-zinc-400 hover:text-zinc-200" onclick={() => openFeedback({ replyTo: m })}>{tr('Answer')}</button>
              {/if}
            </div>
            {#if m.quote}<p class="mt-0.5 truncate border-l-2 border-zinc-700 pl-2 text-xs text-zinc-500">{m.quote}</p>{/if}
            <p class="mt-0.5 whitespace-pre-wrap text-zinc-300">{m.text}</p>
          </li>
        {/each}
      </ul>
    {/if}
  </SettingsSection>
  {/if}

  {#if serverDisplay}
  <SettingsSection id="server" title={tr('Server settings')} icon="server" summary={tr('Notifications and backups are set on the server')}>
    <p class="text-xs text-zinc-500 leading-5">
      {tr('This window shows your Daydeck server')} <span class="text-zinc-300">{desktopInfo.state?.backend?.origin}</span>.
      {tr('Phone notifications and backups belong to the server: open that address in your browser to change them. Reminders on this computer are under This computer.')}
    </p>
  </SettingsSection>
  {:else}
  {#if !PHONE}
  {#if version && (!standalone || ntConfigured)}
  <SettingsSection
    id="notifications"
    title={tr('Notifications (phone)')}
    icon="bell"
    summary={!ntLoaded ? '' : ntConfigured ? (ntEnabled ? tr('On · topic {ntTopic}', { ntTopic }) : tr('Set up, switched off')) : tr('Not set up — push reminders via ntfy')}
  >
    <div class="flex items-center justify-between">
      <p class="text-[13px] text-zinc-300">{tr('Send reminders to your phone')}</p>
      <label class="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer select-none">
        <input type="checkbox" class="accent-indigo-500" bind:checked={ntEnabled} />
        {tr('Enabled')}
      </label>
    </div>
    <p class="mt-1 text-xs text-zinc-500 leading-5">
      {tr('Daydeck sends a push notification for every task and study deadline that is')}
      <em>{tr('due today')}</em>, <em>{tr('due within the next hour')}</em> {tr('or')} <em>{tr('overdue')}</em> {tr('— once per item, so you are not spammed. It does this via')}
      <a href="https://ntfy.sh" target="_blank" rel="noopener" class="text-zinc-300 underline decoration-zinc-600 hover:text-zinc-100">ntfy</a>{tr(', a small server that runs next to Daydeck.')}
      {tr('Exams and deadlines are also announced at 18:00 the evening before, and the end of a Pomodoro round or break right away. To-dos from a calendar account, like iPhone reminders, are left out: your phone announces those itself.')}
    </p>
    <p class="mt-2 text-xs text-zinc-500 leading-5">
      {tr('On your phone: install the free')} <span class="text-zinc-300">ntfy</span> {tr('app (App Store / Google Play) →')}
      <em>{tr('add server')}</em> {tr('with')} <code class="text-zinc-400">{tr('http://<your-server-address>:2020')}</code> {tr('→ subscribe to the topic below.')}
    </p>
    <div class="mt-3 flex flex-wrap gap-2">
      <input class="input flex-1 min-w-44 font-mono text-xs" placeholder={ntDefaultUrl} bind:value={ntUrl} aria-label={tr('ntfy server')} />
      <input class="input w-44 font-mono text-xs" placeholder={tr('topic')} bind:value={ntTopic} aria-label={tr('ntfy topic')} />
      <button class="btn btn-primary" onclick={saveNt} disabled={ntSaving}>{ntSaving ? tr('Saving…') : tr('Save')}</button>
      <button class="btn btn-ghost" onclick={testNt} disabled={ntTesting}>{ntTesting ? tr('Sending…') : tr('Send test')}</button>
    </div>
    {#if !standalone}
    <label class="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
      {tr('Tasks due today are announced from')}
      <input class="input !px-2 !py-1.5 text-xs" type="time" bind:value={ntFrom} required aria-label={tr('Announce today\'s tasks from')} />
      <span class="text-zinc-500">{tr('Tasks with a time come an hour before.')}</span>
    </label>
    {/if}
    {#if ntMsg}
      <p class="mt-2 text-xs {ntBad ? 'text-rose-400' : 'text-emerald-400'}">{ntMsg}</p>
    {/if}
    <div class="mt-3 grid grid-cols-2 gap-3 text-xs">
      <div class="rounded-lg bg-zinc-950/60 p-3">
        <div class="text-zinc-500">{tr('Last notification sent')}</div>
        <div class="mt-1 text-zinc-200">{fmtWhen(ntLastSent)}</div>
      </div>
      <div class="rounded-lg bg-zinc-950/60 p-3">
        <div class="text-zinc-500">{tr('Last error')}</div>
        <div class="mt-1 text-rose-300 break-all">{ntLastError || '—'}</div>
      </div>
    </div>
  </SettingsSection>
  {/if}

  <SettingsSection id="data" title={tr('Data')} icon="archive" summary={tr('Download a backup, or restore one')}>
    <p class="text-xs text-zinc-500 leading-5">
      {tr('Download a backup of everything (tasks, calendars, study, notes, quests, settings) as one file, or restore one — e.g. to move from this computer to your server. Restoring replaces all current data; the current data is kept as an undo copy next to the database.')}
    </p>
    <p class="mt-2 text-xs text-amber-300/90 leading-5">
      {tr('Keep the file private: it isn’t encrypted and contains your calendar password, your private calendar links and your notes.')}
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <a class="btn btn-primary text-xs" href="/api/backup" download>{tr('Download backup')}</a>
      <label class="btn btn-ghost text-xs ring-1 ring-zinc-700 {importing ? 'opacity-40 pointer-events-none' : ''}">
        {tr('Restore from file…')}
        <input type="file" accept=".db,application/vnd.sqlite3,application/octet-stream" class="hidden" onchange={importBackup} disabled={importing} />
      </label>
    </div>
    {#if dataMsg}<p class="mt-2 text-xs {dataMsg.error ? 'text-rose-400' : 'text-emerald-400'}" role="status">{dataMsg.text}</p>{/if}
  </SettingsSection>
  {/if}
  {/if}
  </div>

  {#if version}
    <p class="mt-8 text-center text-[11px] text-zinc-600" title={version.commit ? tr('commit {commit}', { commit: version.commit }) : ''}>
      {tr('Daydeck {label}', { label: version.label })}
    </p>
  {/if}
</div>
