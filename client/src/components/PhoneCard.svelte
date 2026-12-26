<script>
  // Settings → Phone, on the computer: connect a phone with a QR code. Test
  // version: only shown when the server says it's switched on (DAYDECK_PHONE=1).
  import { loc, tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import SettingsSection from './SettingsSection.svelte';
  import { api } from '../lib/api.js';
  import { confirmDialog } from '../lib/dialog.svelte.js';
  import { toast } from '../lib/toast.svelte.js';

  let info = $state(null);
  let open = $state(false);
  let error = $state('');
  let copied = $state(false);
  let known = []; // the phones before the window was opened

  const load = () => api.get('/api/phone').then((r) => (info = r)).catch(() => {});
  load();
  $effect(() => {
    if (!info?.enabled) return;
    const t = setInterval(async () => {
      await load();
      const added = open && info.phones.find((p) => p.connected && !known.includes(p.id));
      if (added && !info.pairing) {
        open = false;
        toast({ text: tr('{name} is connected.', { name: added.name }) });
      } else if (open && !info.pairing && !error) error = tr('The code has expired.');
    }, open ? 1000 : 5000);
    return () => clearInterval(t);
  });

  async function start() {
    error = '';
    copied = false;
    known = info.phones.map((p) => p.id);
    open = true;
    try {
      info = await api.post('/api/phone/pairing');
    } catch (e) {
      error = e.message;
    }
  }
  function close() {
    open = false;
    if (info.pairing) api.del('/api/phone/pairing').then((r) => (info = r)).catch(() => {});
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(info.pairing.url);
      copied = true;
    } catch (e) {
      error = e.message;
    }
  }
  async function remove(p) {
    if (!(await confirmDialog({ title: tr('Remove {name}?', { name: p.name }), message: tr('It can’t open your Daydeck any more. Changes that are still waiting on the phone are lost.'), confirmLabel: tr('Remove'), danger: true }))) return;
    info = await api.del(`/api/phone/phones/${p.id}`).catch(() => info);
  }

  /** Draws the QR code; the library is only loaded here. */
  function qr(canvas, text) {
    const draw = async (value) => {
      const { default: qrcode } = await import('qrcode-generator');
      const q = qrcode(0, 'M');
      q.addData(value);
      q.make();
      const n = q.getModuleCount();
      canvas.width = canvas.height = (n + 8) * 8;
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.fillStyle = '#000';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * 8, (y + 4) * 8, 8, 8);
    };
    draw(text);
    return { update: draw };
  }

  const when = (iso) => new Date(iso).toLocaleString(loc, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const summary = $derived(
    !info?.phones?.length ? tr('No phone connected') : info.phones.some((p) => p.connected) ? tr('{names} connected', { names: info.phones.filter((p) => p.connected).map((p) => p.name).join(', ') }) : tr('Not connected right now')
  );
</script>

{#if info?.enabled}
  <SettingsSection id="phone" title={tr('Phone (test)')} icon="phone" {summary}>
    <p class="text-xs leading-5 text-zinc-500">
      {tr('Use Daydeck on your phone. It gets a copy of all your data and works by itself. The two exchange their changes encrypted. If one of them is off, they wait in a mailbox that only your devices can read. Passwords and private calendar links stay on this computer.')}
    </p>
    <p class="mt-2 text-xs leading-5 text-amber-300/90">{tr('This is a test version. Nobody has reviewed the encryption yet, so only use example data.')}</p>
    {#if info.phones.length}
      <ul class="mt-3 flex flex-col gap-2">
        {#each info.phones as p (p.id)}
          <li class="flex items-center gap-3 rounded-lg px-3 py-2 ring-1 ring-zinc-800">
            <span class="h-2 w-2 shrink-0 rounded-full {p.connected ? 'bg-emerald-400' : 'bg-zinc-600'}"></span>
            <span class="min-w-0 flex-1">
              <span class="block text-[13px] text-zinc-200">{p.name}</span>
              <span class="block text-[11px] text-zinc-500">{p.sync_problem === 'phone' ? tr('The app on the phone needs an update') : p.sync_problem === 'computer' ? tr('Daydeck on this computer needs an update') : p.sync_problem === 'error' ? tr('Something went wrong while syncing') : p.connected && p.syncing ? (p.waiting ? tr('Syncing… {n} left', { n: p.waiting }) : tr('Connected, everything is synced')) : p.connected ? tr('Connected') : p.waiting && p.mailed ? tr('Changes in the mailbox for the phone: {n}', { n: p.waiting }) : p.last_seen ? tr('Last seen {when}', { when: when(p.last_seen) }) : tr('Not connected right now')}</span>
            </span>
            <button type="button" class="btn btn-ghost !py-1 text-xs" onclick={() => remove(p)}>{tr('Remove')}</button>
          </li>
        {/each}
      </ul>
    {/if}
    <button type="button" class="btn btn-primary mt-3 text-xs" onclick={start}><Icon name="phone" cls="w-3.5 h-3.5" />{tr('Connect phone')}</button>
  </SettingsSection>

  <Modal bind:open title={tr('Connect phone')} size="sm" onclose={close}>
    {#if error}
      <p class="text-sm text-rose-400" role="alert">{error}</p>
      <button type="button" class="btn btn-primary mt-3 text-xs" onclick={start}>{tr('New code')}</button>
    {:else if info.pairing}
      <p class="text-[13px] leading-5 text-zinc-300">{tr('Scan this in the Daydeck app on your phone, or with the phone’s camera.')}</p>
      <div class="mt-3" role="img" aria-label={tr('QR code to connect your phone')}><canvas use:qr={info.pairing.url} class="mx-auto h-60 w-60 rounded-lg transition-opacity {info.pairing.relay === 'connecting' ? 'opacity-15' : ''}"></canvas></div>
      <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-zinc-500" role="status">{info.pairing.relay === 'connecting' ? tr('No connection to the relay yet…') : tr('Waiting for your phone…')}</p>
        <button type="button" class="btn btn-ghost !py-1 text-xs ring-1 ring-zinc-700" onclick={copy}>{copied ? tr('Copied') : tr('Copy link')}</button>
      </div>
      <p class="mt-3 text-xs leading-5 text-zinc-500">{tr('The code works for 10 minutes and for one phone. Whoever has it can open your Daydeck until then, so don’t share it.')}</p>
    {/if}
  </Modal>
{/if}
