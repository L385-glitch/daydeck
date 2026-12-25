<script>
  // Home: the quests you can focus on and nothing else, each with a Focus button
  // (those with "Track time" off are only ticked off). Focusing on one leaves only that quest on the page (FocusView) until you stop.
  import { tr } from '../../i18n/index.js';
  import { onRefresh } from '../../lib/refresh.js';
  import Icon from '../Icon.svelte';
  import FocusView from './FocusView.svelte';
  import { quests, loadQuests, focusable, focusOn, timer, watchTimer } from '../../lib/quests.svelte.js';
  import { onBreak } from '../../lib/pomodoro.svelte.js';

  $effect(() => watchTimer());
  loadQuests();
  $effect(() => onRefresh(loadQuests));

  const list = $derived(focusable());
  const focusing = $derived(!!timer.running || onBreak());
</script>

<div class="mx-auto max-w-2xl">
  {#if focusing}
    <FocusView />
  {:else if list.length}
    <h2 class="mb-3 text-2xl font-semibold tracking-tight text-zinc-50">{tr('What are you working on?')}</h2>
    <ul class="divide-y divide-zinc-800/80">
      {#each list as q (q.id)}
        <li class="flex min-h-16 items-center gap-3.5 py-2 pl-1">
          <span class="h-[11px] w-[11px] shrink-0 rounded-full" style="background: {q.color}"></span>
          <span class="min-w-0 flex-1 text-[17px] leading-snug text-zinc-100 [overflow-wrap:anywhere]">{q.icon ? `${q.icon} ` : ''}{q.title}</span>
          <button type="button" class="btn shrink-0 bg-indigo-500/15 text-indigo-100 ring-1 ring-indigo-500/40 hover:bg-indigo-500/25" aria-label={tr('Focus on {title}', { title: q.title })} onclick={() => focusOn(q)}><Icon name="play" cls="w-3.5 h-3.5" /> {tr('Focus##button')}</button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="text-sm text-zinc-400">{quests.list.some((q) => q.status === 'active') ? tr('To focus on a quest here, switch on “Track time” in it.') : tr('No active quests')}</p>
    <a href="#/quests/quests" class="btn btn-primary mt-3 inline-flex text-sm">{tr('Go to your quests')}</a>
  {/if}
</div>
