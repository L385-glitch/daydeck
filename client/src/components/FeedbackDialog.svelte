<script>
  // Send feedback to the developer (lib/feedback.svelte.js): a bug, an idea
  // or anything else — or an answer to their reply / question (opened from
  // the cards on Today). Mounted once in the Shell.
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import { toast } from '../lib/toast.svelte.js';
  import { feedback, feedbackUi, sendFeedback, clientDiag, ownerName, OwnerName } from '../lib/feedback.svelte.js';

  const KINDS = [
    { id: 'bug', label: 'Bug', icon: 'bug', hint: 'What happened, and what did you expect? Steps to make it happen again help a lot.' },
    { id: 'idea', label: 'Idea', icon: 'lightbulb', hint: 'What would you like Daydeck to do, and what would it help you with?' },
    { id: 'other', label: 'Other', icon: 'message', hint: 'A question, praise, anything.' },
  ];

  let kind = $state('bug');
  let text = $state('');
  let name = $state('');
  let includeDiag = $state(true);
  let showDiag = $state(false);
  let sending = $state(false);
  let error = $state('');

  const replyTo = $derived(feedbackUi.replyTo);
  const answering = $derived(!!replyTo);
  const title = $derived(
    !replyTo ? 'Send feedback' : replyTo.kind === 'question' ? `Answer ${ownerName()}` : `Reply to ${ownerName()}`
  );
  const hint = $derived(answering ? '' : KINDS.find((k) => k.id === kind)?.hint || '');
  const diagLines = $derived(
    Object.entries({ ...feedback.diag, ...(feedbackUi.open ? clientDiag() : {}) }).map(([k, v]) => `${k.replace('_', ' ')}: ${v}`)
  );

  let wasOpen = false;
  $effect(() => {
    if (feedbackUi.open && !wasOpen) {
      kind = feedbackUi.kind;
      text = '';
      name = feedback.name || '';
      includeDiag = !answering; // answers rarely need it
      showDiag = false;
      error = '';
    }
    wasOpen = feedbackUi.open;
  });

  async function submit(e) {
    e.preventDefault();
    if (!text.trim() || sending) return;
    sending = true;
    error = '';
    try {
      const body = { kind, text: text.trim(), include_diag: includeDiag };
      if (!answering) body.name = name.trim();
      else body.reply_to = replyTo.remote_id;
      const { delivered } = await sendFeedback(body);
      feedbackUi.open = false;
      toast(delivered ? `Sent to ${ownerName()} — thank you!` : 'Saved — it goes out as soon as Daydeck is online again.');
    } catch (err) {
      error = `Couldn’t send it: ${err.message}`;
    } finally {
      sending = false;
    }
  }

  function onKey(e) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e);
  }
</script>

<Modal bind:open={feedbackUi.open} {title}>
  <form onsubmit={submit}>
    {#if answering}
      <div class="mb-3 rounded-lg bg-zinc-950/60 px-3 py-2.5 text-[13px] leading-5 text-zinc-300 ring-1 ring-zinc-800">
        <div class="mb-1 text-[11px] font-medium text-indigo-300">{OwnerName()} {replyTo.kind === 'question' ? 'asks' : 'wrote'}</div>
        <p class="whitespace-pre-wrap">{replyTo.text}</p>
      </div>
    {:else}
      <div class="mb-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Kind">
        {#each KINDS as k (k.id)}
          <button
            type="button"
            role="radio"
            aria-checked={kind === k.id}
            class="flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 transition-colors {kind === k.id
              ? 'bg-indigo-500/15 text-zinc-100 ring-indigo-500/50'
              : 'text-zinc-400 ring-zinc-800 hover:text-zinc-200 hover:ring-zinc-700'}"
            onclick={() => (kind = k.id)}
          >
            <Icon name={k.icon} cls="w-4 h-4 {kind === k.id ? 'text-indigo-300' : 'text-zinc-500'}" />{k.label}
          </button>
        {/each}
      </div>
    {/if}

    <textarea
      class="input min-h-32 w-full resize-y text-sm leading-5"
      placeholder={answering ? 'Your answer…' : hint}
      bind:value={text}
      onkeydown={onKey}
      aria-label={answering ? 'Your answer' : 'Your feedback'}
      maxlength="3000"
    ></textarea>

    {#if !answering}
      <label class="mt-3 block text-xs text-zinc-500">
        Your name <span class="text-zinc-600">(so {ownerName()} knows who wrote — optional)</span>
        <input class="input mt-1 w-full text-sm" bind:value={name} maxlength="60" placeholder="e.g. Anna" autocomplete="given-name" />
      </label>
    {/if}

    <div class="mt-3 text-xs text-zinc-400">
      <div class="flex items-center gap-2">
        <label class="flex cursor-pointer select-none items-center gap-2">
          <input type="checkbox" class="accent-indigo-500" bind:checked={includeDiag} />
          Include app info
        </label>
        <button type="button" class="text-zinc-500 underline decoration-zinc-700 hover:text-zinc-300" onclick={() => (showDiag = !showDiag)} aria-expanded={showDiag}>
          {showDiag ? 'hide' : 'what’s that?'}
        </button>
      </div>
      {#if showDiag}
        <pre class="mt-2 whitespace-pre-wrap rounded-lg bg-zinc-950/60 px-3 py-2 font-mono text-[11px] leading-4 text-zinc-400 ring-1 ring-zinc-800">{diagLines.join('\n')}</pre>
        <p class="mt-1 text-[11px] text-zinc-600">Only this is sent along — none of your tasks, notes or calendars.</p>
      {/if}
    </div>

    {#if error}<p class="mt-3 text-xs text-rose-400" role="alert">{error}</p>{/if}

    <p class="mt-4 text-[11px] leading-4 text-zinc-600">
      Goes to {ownerName()} via Telegram{answering ? '' : `. Answers show up on your Today page`}.
    </p>
    <div class="mt-3 flex items-center justify-end gap-2">
      <button type="button" class="btn btn-ghost text-sm" onclick={() => (feedbackUi.open = false)}>Cancel</button>
      <button type="submit" class="btn btn-primary text-sm" disabled={!text.trim() || sending}>
        <Icon name="send" cls="w-3.5 h-3.5" />{sending ? 'Sending…' : 'Send'}
      </button>
    </div>
  </form>
</Modal>
