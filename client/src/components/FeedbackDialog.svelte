<script>
  // Send feedback to the developer (lib/feedback.svelte.js): a bug, an idea
  // or anything else — or an answer to their reply / question (opened from
  // the cards on Today). Mounted once in the Shell.
  import { tr } from '../i18n/index.js';
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import { toast } from '../lib/toast.svelte.js';
  import { feedback, feedbackUi, sendFeedback, clientDiag, ownerName, OwnerName } from '../lib/feedback.svelte.js';

  const KINDS = [
    { id: 'bug', label: tr('Bug'), icon: 'bug', hint: tr('What happened, and what did you expect? Steps to make it happen again help a lot.') },
    { id: 'idea', label: tr('Idea'), icon: 'lightbulb', hint: tr('What would you like Daydeck to do, and what would it help you with?') },
    { id: 'other', label: tr('Other'), icon: 'message', hint: tr('A question, praise, anything.') },
  ];

  let kind = $state('bug');
  let text = $state('');
  let name = $state('');
  let showDiag = $state(false);
  let sending = $state(false);
  let error = $state('');

  const replyTo = $derived(feedbackUi.replyTo);
  const answering = $derived(!!replyTo);
  const title = $derived(
    !replyTo ? tr('Send feedback') : replyTo.kind === 'question' ? tr('Answer {owner}', { owner: ownerName() }) : tr('Reply to {owner}', { owner: ownerName() })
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
      const body = { kind, text: text.trim(), include_diag: true }; // app info always goes along
      if (!answering) body.name = name.trim();
      else body.reply_to = replyTo.remote_id;
      const { delivered } = await sendFeedback(body);
      feedbackUi.open = false;
      toast(delivered ? tr('Sent to {owner} — thank you!', { owner: ownerName() }) : tr('Saved — it goes out as soon as Daydeck is online again.'));
    } catch (err) {
      error = tr('Couldn’t send it: {message}', { message: err.message });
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
        <div class="mb-1 text-[11px] font-medium text-indigo-300">{OwnerName()} {replyTo.kind === 'question' ? tr('asks') : tr('wrote')}</div>
        <p class="whitespace-pre-wrap">{replyTo.text}</p>
      </div>
    {:else}
      <div class="mb-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label={tr('Kind')}>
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
      placeholder={answering ? tr('Your answer…') : hint}
      bind:value={text}
      onkeydown={onKey}
      aria-label={answering ? tr('Your answer') : tr('Your feedback')}
      maxlength="3000"
    ></textarea>

    {#if !answering}
      <label class="mt-3 block text-xs text-zinc-500">
        {tr('Your name')} <span class="text-zinc-600">{tr('(so {owner} knows who wrote — optional)', { owner: ownerName() })}</span>
        <input class="input mt-1 w-full text-sm" bind:value={name} maxlength="60" placeholder={tr('e.g. Anna')} autocomplete="given-name" />
      </label>
    {/if}

    <div class="mt-3 text-xs text-zinc-400">
      <div class="flex items-center gap-2 text-zinc-500">
        {tr('App info (version, platform, sections) is sent along.')}
        <button type="button" class="underline decoration-zinc-700 hover:text-zinc-300" onclick={() => (showDiag = !showDiag)} aria-expanded={showDiag}>
          {showDiag ? tr('hide') : tr('show')}
        </button>
      </div>
      {#if showDiag}
        <pre class="mt-2 whitespace-pre-wrap rounded-lg bg-zinc-950/60 px-3 py-2 font-mono text-[11px] leading-4 text-zinc-400 ring-1 ring-zinc-800">{diagLines.join('\n')}</pre>
        <p class="mt-1 text-[11px] text-zinc-600">{tr('Only this — none of your tasks, notes or calendars.')}</p>
      {/if}
    </div>

    {#if error}<p class="mt-3 text-xs text-rose-400" role="alert">{error}</p>{/if}

    <p class="mt-4 text-[11px] leading-4 text-zinc-600">
      {answering ? tr('Goes to {owner} via Telegram.', { owner: ownerName() }) : tr('Goes to {owner} via Telegram. Answers show up on your Today page.', { owner: ownerName() })}
    </p>
    <div class="mt-3 flex items-center justify-end gap-2">
      <button type="button" class="btn btn-ghost text-sm" onclick={() => (feedbackUi.open = false)}>{tr('Cancel')}</button>
      <button type="submit" class="btn btn-primary text-sm" disabled={!text.trim() || sending}>
        <Icon name="send" cls="w-3.5 h-3.5" />{sending ? tr('Sending…') : tr('Send')}
      </button>
    </div>
  </form>
</Modal>
