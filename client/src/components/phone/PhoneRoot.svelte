<script>
  // The phone app: Daydeck once the phone has its copy of the data (or asks the
  // computer for everything), and until then how far that is.
  import { tr } from '../../i18n/index.js';
  import App from '../../App.svelte';
  import Icon from '../Icon.svelte';
  import { leave, phoneStatus } from '../../lib/phone/link.js';

  let s = $state(phoneStatus());
  let slow = $state(false); // nothing happens for a while: probably the computer is off
  $effect(() => {
    const update = () => (s = phoneStatus());
    window.addEventListener('daydeck:phone', update);
    update();
    return () => window.removeEventListener('daydeck:phone', update);
  });
  const ready = $derived(s.mode === 'local' || s.mode === 'remote');
  const loading = $derived(s.mode === 'copy' && s.progress > 0);
  $effect(() => {
    if (ready || loading) return;
    slow = false;
    const t = setTimeout(() => (slow = true), 8000);
    return () => clearTimeout(t);
  });
  const percent = $derived(Math.round(s.progress * 100));
</script>

{#if ready}
  <App />
{:else}
  <main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
    <img src="/logo.svg" alt="" class="h-14 w-14" />
    {#if s.mode === 'copy'}
      <h1 class="mt-5 text-2xl font-semibold text-zinc-100">{tr('Getting your data')}</h1>
      <p class="mt-3 text-[15px] leading-6 text-zinc-400">{tr('Your phone loads everything from {name} once. After that it works by itself, also without a connection.', { name: s.computer || tr('your computer') })}</p>
      {#if s.problem === 'error'}
        <p class="mt-6 text-sm leading-5 text-rose-400" role="alert">{tr('That didn’t work. Nothing is lost: your data is on the computer.')}</p>
        <button type="button" class="btn btn-primary mt-4 justify-center py-2.5" onclick={() => window.location.reload()}>{tr('Try again')}</button>
      {:else if loading}
        <div class="mt-6 h-2 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent} aria-label={tr('Getting your data')}>
          <div class="h-full rounded-full bg-indigo-500 transition-[width] duration-200" style="width: {percent}%"></div>
        </div>
        <p class="mt-2 text-sm tabular-nums text-zinc-500">{percent} %</p>
      {:else}
        <p class="mt-6 flex items-center gap-2 text-[15px] text-zinc-300" role="status"><Icon name="refresh" cls="w-4 h-4 animate-spin text-indigo-400" />{tr('Connecting to your computer…')}</p>
        {#if slow}
          <p class="mt-3 text-sm leading-5 text-zinc-400">{tr('Is the computer on, with Daydeck open? This goes on by itself as soon as it answers.')}</p>
          <button type="button" class="btn btn-ghost mt-4 justify-center py-2.5 ring-1 ring-zinc-700" onclick={leave}>{tr('Connect to another computer')}</button>
        {/if}
      {/if}
    {:else}
      <p class="mt-5 text-[15px] text-zinc-500" role="status">{tr('Opening…')}</p>
    {/if}
  </main>
{/if}
