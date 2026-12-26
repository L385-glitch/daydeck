<script>
  // Phone app: Settings → "This phone".
  import { loc, tr } from '../../i18n/index.js';
  import SettingsSection from '../SettingsSection.svelte';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { queueSize } from '../../lib/offline.js';
  import { leave, phoneStatus } from '../../lib/phone/link.js';

  let s = $state(phoneStatus());
  $effect(() => {
    const update = () => (s = phoneStatus());
    window.addEventListener('daydeck:phone', update);
    const t = setInterval(update, 3000);
    return () => {
      window.removeEventListener('daydeck:phone', update);
      clearInterval(t);
    };
  });
  const name = $derived(s.computer || tr('your computer'));
  const local = $derived(s.mode === 'local');
  const waiting = $derived(s.waiting + queued);
  let queued = $state(queueSize());
  $effect(() => {
    const update = () => (queued = queueSize());
    window.addEventListener('daydeck:queue', update);
    return () => window.removeEventListener('daydeck:queue', update);
  });
  const synced = $derived.by(() => {
    if (!s.synced_at) return '';
    const d = new Date(s.synced_at);
    const today = d.toDateString() === new Date().toDateString();
    return today ? d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(loc, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  });

  async function disconnect() {
    const n = waiting;
    const message = n
      ? tr('{n} changes haven’t been sent to your computer yet and would be lost. To use Daydeck here again, scan a new QR code.', { n })
      : tr('Your data stays on your computer. To use Daydeck here again, scan a new QR code.');
    if (await confirmDialog({ title: tr('Disconnect this phone?'), message, confirmLabel: tr('Disconnect'), danger: true })) leave();
  }
</script>

<SettingsSection id="phone" title={tr('This phone')} icon="phone" summary={s.state === 'ready' ? tr('Connected to {name}', { name }) : tr('No connection to {name}', { name })}>
  <p class="text-xs leading-5 text-zinc-500">
    {local
      ? tr('This phone has all your data itself and works without a connection. Changes go to your computer and back, encrypted. If the computer is off, they wait in a mailbox that only your devices can read. Calendars are fetched by the computer.')
      : tr('Daydeck runs on your computer, and this phone shows it through an encrypted connection. While the computer is off or asleep, you see the last known data. What you change is saved here and sent later.')}
  </p>
  {#if s.problem === 'phone'}
    <p class="mt-2 text-xs leading-5 text-amber-300">{tr('Update the Daydeck app on this phone: your computer has a newer version that doesn’t work together with this one. Your changes stay here until then.')}</p>
  {:else if s.problem === 'computer'}
    <p class="mt-2 text-xs leading-5 text-amber-300">{tr('Update Daydeck on your computer, so this phone can have the data itself.')}</p>
  {:else if s.problem === 'storage'}
    <p class="mt-2 text-xs leading-5 text-amber-300">{tr('The data can’t be stored on this device, so Daydeck only works here while the computer is on. Maybe Daydeck is open twice.')}</p>
  {:else if s.problem === 'error'}
    <p class="mt-2 text-xs leading-5 text-rose-400">{tr('Something went wrong while syncing. Your changes are still here. Please close and open the app; if it stays like this, tell the developer.')}</p>
  {/if}
  {#if local}
    <p class="mt-2 text-xs text-zinc-300">
      {synced ? tr('Last synced: {time}', { time: synced }) : tr('Not synced yet')} · {waiting && s.mailed && !queued ? tr('Changes in the mailbox for your computer: {n}', { n: waiting }) : waiting ? tr('Changes waiting: {n}', { n: waiting }) : tr('nothing waiting')}
    </p>
  {/if}
  {#if s.state === 'ready' && s.ms !== null}<p class="mt-2 text-xs text-zinc-400">{tr('Typical answer time: {ms} ms', { ms: s.ms })}</p>{/if}
  <button type="button" class="btn btn-ghost mt-3 text-xs ring-1 ring-zinc-700" onclick={disconnect}>{tr('Disconnect this phone')}</button>
</SettingsSection>
