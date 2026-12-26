<script>
  // The phone app before it knows a computer: scan the QR code, open its link
  // (the phone's own camera app does that for the web version) or paste it.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import ScanCode from './ScanCode.svelte';
  import { pair, pairing, readCode } from '../../lib/phone/link.js';

  let text = $state('');
  let busy = $state(false);
  let error = $state('');
  const camera = !!navigator.mediaDevices?.getUserMedia;
  let scanning = $state(false);

  async function start(code) {
    if (!code) {
      error = tr('That’s not the whole link. Copy it again on your computer, or scan the QR code.');
      return;
    }
    busy = true;
    error = '';
    try {
      await pair(code);
      openApp();
    } catch (e) {
      if (e.message === 'relay') error = tr('This phone has no connection to the internet right now, or it’s very slow. Check the Wi-Fi and try again.');
      else error = tr('Your computer didn’t answer. Is the window with the QR code still open there? The code works for 10 minutes and only once.');
      busy = false;
    }
  }

  /** Without the code in the address. */
  function openApp() {
    window.history.replaceState(null, '', '/');
    window.location.reload();
  }

  // Opened with a code. A phone that's connected already (maybe just the old
  // link again) asks first, because its saved data is replaced.
  const old = pairing();
  let ask = $state(!!old);
  if (!old && window.location.hash.startsWith('#k=')) start(readCode(window.location.href));
</script>

<main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
  <img src="/logo.svg" alt="" class="h-14 w-14" />
  <h1 class="mt-5 text-2xl font-semibold text-zinc-100">{tr('Connect this phone')}</h1>
  {#if busy}
    <p class="mt-3 flex items-center gap-2 text-[15px] text-zinc-300" role="status">
      <Icon name="refresh" cls="w-4 h-4 animate-spin text-indigo-400" />{tr('Connecting to your computer…')}
    </p>
  {:else if scanning}
    <ScanCode accept={readCode} onfound={(code) => ((scanning = false), start(code))} oncancel={() => (scanning = false)} />
  {:else if ask}
    <p class="mt-3 text-[15px] leading-6 text-zinc-400">{tr('This phone is already connected to {name}. If you connect it again, changes that are still waiting here are lost.', { name: old.computer || tr('your computer') })}</p>
    <div class="mt-5 flex flex-col gap-3">
      <button type="button" class="btn btn-primary justify-center py-2.5" onclick={openApp}>{tr('Keep the connection')}</button>
      <button type="button" class="btn btn-ghost justify-center py-2.5 ring-1 ring-zinc-700" onclick={() => ((ask = false), start(readCode(window.location.href)))}>{tr('Connect again with the new code')}</button>
    </div>
  {:else}
    <p class="mt-3 text-[15px] leading-6 text-zinc-400">{tr('Your phone gets a copy of your data from your computer. In Daydeck on your computer, open Settings → Phone → Connect phone.')}</p>
    <p class="mt-3 text-[15px] leading-6 text-zinc-400">{tr('Then scan the QR code, or copy the link there and paste it here.')}</p>
    {#if error}<p class="mt-4 text-sm leading-5 text-rose-400" role="alert">{error}</p>{/if}
    {#if camera}
      <button type="button" class="btn btn-primary mt-5 justify-center py-3 text-[15px]" onclick={() => ((error = ''), (scanning = true))}>{tr('Scan QR code')}</button>
    {/if}
    <form class="mt-5 flex flex-col gap-3" onsubmit={(e) => (e.preventDefault(), start(readCode(text)))}>
      <input class="input w-full" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder={tr('Link from your computer')} aria-label={tr('Link from your computer')} bind:value={text} />
      <button class="btn justify-center py-2.5 {camera ? 'btn-ghost ring-1 ring-zinc-700' : 'btn-primary'}" disabled={!text.trim()}>{tr('Connect')}</button>
    </form>
  {/if}
</main>
