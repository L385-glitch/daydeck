<script>
  // Renders lib/toast.svelte.js notices, bottom center (above the phone tab
  // bar). Also catches writes that failed where the page didn't handle the
  // error, so a failed save is never silent.
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import { toasts, toast, dismiss } from '../lib/toast.svelte.js';
  import { noteError } from '../lib/feedback.svelte.js';

  $effect(() => {
    const onReject = (e) => {
      const err = e.reason;
      if (!err || !err.apiWrite) return;
      e.preventDefault();
      noteError(err.message); // sent along with feedback as app info
      toast({
        text: err.message === 'Offline' ? tr('No connection — that change wasn’t saved') : tr('Couldn’t save: {message}', { message: err.message }),
        error: true,
      });
    };
    window.addEventListener('unhandledrejection', onReject);
    return () => window.removeEventListener('unhandledrejection', onReject);
  });

  function act(t) {
    t.action.run();
    dismiss(t.id);
  }
</script>

{#if toasts.list.length}
  <div
    class="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)_+_5.25rem)] z-[70] flex flex-col items-center gap-2 px-3 md:bottom-6"
    aria-live="polite"
  >
    {#each toasts.list as t (t.id)}
      <div
        class="pointer-events-auto flex max-w-[min(32rem,100%)] items-center gap-3 rounded-xl bg-zinc-800/95 py-2 pl-4 pr-2 text-[13px] text-zinc-100 shadow-xl ring-1 backdrop-blur {t.error
          ? 'ring-rose-500/40'
          : 'ring-zinc-700'}"
        role={t.error ? 'alert' : 'status'}
      >
        {#if t.error}<Icon name="alert" cls="w-4 h-4 shrink-0 text-rose-400" />{/if}
        <span class="line-clamp-4 min-w-0 flex-1 break-words leading-snug">{t.text}</span>
        {#if t.action}
          <button type="button" class="tap shrink-0 rounded-lg px-2.5 py-1 font-semibold text-indigo-300 hover:bg-zinc-700/70 hover:text-indigo-200" onclick={() => act(t)}>
            {t.action.label}
          </button>
        {/if}
        <button type="button" class="tap shrink-0 rounded-lg p-1 text-zinc-500 hover:bg-zinc-700/70 hover:text-zinc-300" aria-label={tr('Dismiss')} onclick={() => dismiss(t.id)}>
          <Icon name="x" cls="w-3.5 h-3.5" />
        </button>
      </div>
    {/each}
  </div>
{/if}
