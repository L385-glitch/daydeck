<script>
  // Renders confirmDialog() / promptDialog() (lib/dialog.svelte.js). Mounted
  // once in App.svelte, above everything else.
  import Modal from './Modal.svelte';
  import { dialog } from '../lib/dialog.svelte.js';

  let value = $state('');
  $effect(() => {
    if (dialog.current?.kind === 'prompt') value = dialog.current.value;
  });

  const cancel = () => dialog.current?.resolve(dialog.current.kind === 'prompt' ? null : false);
  const ok = () => dialog.current?.resolve(dialog.current.kind === 'prompt' ? value : true);
</script>

{#if dialog.current}
  {@const d = dialog.current}
  <div class="relative z-[60]">
    <Modal open={true} title={d.title} size="sm" onclose={cancel}>
      {#if d.message}
        <p class="whitespace-pre-line text-sm leading-6 text-zinc-400">{d.message}</p>
      {/if}
      {#if d.kind === 'prompt'}
        <form class="mt-3" onsubmit={(e) => { e.preventDefault(); ok(); }}>
          <input class="input w-full" bind:value placeholder={d.placeholder} aria-label={d.title} />
        </form>
      {/if}
      {#snippet footer()}
        <button type="button" class="btn btn-ghost text-sm" onclick={cancel}>{d.cancelLabel}</button>
        <button
          type="button"
          class="btn text-sm {d.danger ? 'bg-rose-500 text-white hover:bg-rose-400' : 'btn-primary'}"
          onclick={ok}
        >{d.confirmLabel}</button>
      {/snippet}
    </Modal>
  </div>
{/if}
