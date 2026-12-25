<script>
  // "How did your week go?" — the Sunday review nudge inside the app
  // (lib/reviewNudge.svelte.js). Checked when Daydeck opens, when it comes
  // back to the front and every 10 minutes, so Sunday 16:00 also shows while
  // the app is open. Hidden on the Review tab itself (opening it settles it).
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import { reviewNudge, checkReviewNudge, ignoreReviewNudge } from '../../lib/reviewNudge.svelte.js';

  const isReview = () => /^#\/quests\/review\b/.test(window.location.hash || '');
  let onReview = $state(isReview());

  checkReviewNudge();
  $effect(() => {
    const onVis = () => !document.hidden && checkReviewNudge();
    const onHash = () => (onReview = isReview());
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('hashchange', onHash);
    const t = setInterval(() => !document.hidden && checkReviewNudge(), 10 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('hashchange', onHash);
      clearInterval(t);
    };
  });

  function go() {
    window.location.hash = '#/quests/review'; // the Review tab marks it as opened
  }
</script>

{#if reviewNudge.pending && !onReview}
  <div
    class="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)_+_5.25rem)] z-[65] mx-auto max-w-sm rounded-2xl bg-zinc-900/95 p-4 shadow-2xl ring-1 ring-zinc-700/80 backdrop-blur md:inset-x-auto md:bottom-auto md:right-5 md:top-5 md:w-80"
    role="dialog"
    aria-labelledby="review-nudge-title"
  >
    <div class="flex items-start gap-3">
      <span class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-indigo-500/15 text-indigo-300"><Icon name="checklist" cls="w-5 h-5" /></span>
      <div class="min-w-0 flex-1">
        <p id="review-nudge-title" class="text-sm font-semibold text-zinc-100">{tr('How did your week go?')}</p>
        <p class="mt-0.5 text-[13px] leading-snug text-zinc-400">{tr('Take five minutes in Review to look back, then adjust your quests and tasks for the week ahead.')}</p>
      </div>
    </div>
    <div class="mt-3 flex justify-end gap-2">
      <button type="button" class="btn btn-ghost text-sm text-zinc-400" onclick={ignoreReviewNudge}>{tr('Ignore')}</button>
      <button type="button" class="btn btn-primary text-sm" onclick={go}>{tr('Take me there')}</button>
    </div>
  </div>
{/if}
