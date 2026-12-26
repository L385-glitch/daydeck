<script>
  // Phone app: Settings → "This phone".
  import { tr } from '../../i18n/index.js';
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

  async function disconnect() {
    const n = queueSize();
    const message = n
      ? tr('{n} changes haven’t been sent to your computer yet and would be lost. To use Daydeck here again, scan a new QR code.', { n })
      : tr('Your data stays on your computer. To use Daydeck here again, scan a new QR code.');
    if (await confirmDialog({ title: tr('Disconnect this phone?'), message, confirmLabel: tr('Disconnect'), danger: true })) leave();
  }
</script>

<SettingsSection id="phone" title={tr('This phone')} icon="phone" summary={s.state === 'ready' ? tr('Connected to {name}', { name }) : tr('No connection to {name}', { name })}>
  <p class="text-xs leading-5 text-zinc-500">
    {tr('Daydeck runs on your computer, and this phone shows it through an encrypted connection. While the computer is off or asleep, you see the last known data. What you change is saved here and sent later.')}
  </p>
  {#if s.state === 'ready' && s.ms !== null}<p class="mt-2 text-xs text-zinc-400">{tr('Typical answer time: {ms} ms', { ms: s.ms })}</p>{/if}
  <button type="button" class="btn btn-ghost mt-3 text-xs ring-1 ring-zinc-700" onclick={disconnect}>{tr('Disconnect this phone')}</button>
</SettingsSection>
