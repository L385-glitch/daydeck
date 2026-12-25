<script>
  // On Today, above the widgets: the developer's new replies and questions
  // (lib/feedback.svelte.js). A question can be answered right here; a reply
  // opens the dialog. "Not now" / "OK" hides a card (Settings → Feedback
  // keeps everything). Nothing renders while there's nothing new.
  import { tr } from '../i18n/index.js';
  import Icon from './Icon.svelte';
  import { toast } from '../lib/toast.svelte.js';
  import { feedback, loadFeedback, sendFeedback, dismissFeedback, openFeedback, ownerName, OwnerName } from '../lib/feedback.svelte.js';

  loadFeedback({ check: true });

  let answers = $state({}); // question id → draft
  let sending = $state(null);

  async function answer(q) {
    const text = (answers[q.id] || '').trim();
    if (!text || sending) return;
    sending = q.id;
    try {
      const { delivered } = await sendFeedback({ kind: 'answer', text, reply_to: q.remote_id, include_diag: true });
      delete answers[q.id];
      toast(delivered ? tr('Sent to {owner} — thank you!', { owner: ownerName() }) : tr('Saved — it goes out as soon as Daydeck is online again.'));
    } catch (e) {
      toast({ text: tr('Couldn’t send it: {message}', { message: e.message }), error: true });
    } finally {
      sending = null;
    }
  }

  function hide(item) {
    dismissFeedback(item).catch(() => {});
  }
</script>

{#if feedback.enabled && feedback.inbox.length}
  <div class="mb-4 flex flex-col gap-3">
    {#each feedback.inbox as item (item.id)}
      <section class="card p-4 ring-indigo-500/40!" aria-label={item.kind === 'question' ? tr('Question from {owner}', { owner: ownerName() }) : tr('Reply from {owner}', { owner: ownerName() })}>
        <div class="flex items-start gap-3">
          <span class="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-indigo-500/15 text-indigo-300">
            <Icon name={item.kind === 'question' ? 'help' : 'message'} cls="w-4 h-4" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 class="text-[13px] font-semibold text-zinc-200">
              {OwnerName()} {item.kind === 'question' ? tr('asks') : tr('replied')}
            </h2>
            {#if item.quote}
              <p class="mt-1 truncate border-l-2 border-zinc-700 pl-2 text-xs text-zinc-500" title={item.quote}>{item.quote}</p>
            {/if}
            <p class="mt-1 whitespace-pre-wrap text-sm leading-5 text-zinc-300">{item.text}</p>

            {#if item.kind === 'question'}
              <form class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end" onsubmit={(e) => (e.preventDefault(), answer(item))}>
                <textarea
                  class="input min-h-10 flex-1 resize-y text-sm leading-5"
                  rows="2"
                  placeholder={tr('Your answer…')}
                  aria-label={tr('Your answer')}
                  maxlength="3000"
                  bind:value={answers[item.id]}
                  onkeydown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && (e.preventDefault(), answer(item))}
                ></textarea>
                <div class="flex justify-end gap-2">
                  <button type="button" class="btn btn-ghost text-xs" onclick={() => hide(item)}>{tr('Not now')}</button>
                  <button type="submit" class="btn btn-primary text-xs" disabled={!(answers[item.id] || '').trim() || sending === item.id}>
                    <Icon name="send" cls="w-3.5 h-3.5" />{sending === item.id ? tr('Sending…') : tr('Send')}
                  </button>
                </div>
              </form>
            {:else}
              <div class="mt-3 flex justify-end gap-2">
                <button type="button" class="btn btn-ghost text-xs" onclick={() => hide(item)}>OK</button>
                <button type="button" class="btn btn-ghost text-xs ring-zinc-700!" onclick={() => openFeedback({ replyTo: item })}>
                  <Icon name="message" cls="w-3.5 h-3.5" />{tr('Reply')}
                </button>
              </div>
            {/if}
          </div>
        </div>
      </section>
    {/each}
  </div>
{/if}
