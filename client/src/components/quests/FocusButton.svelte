<script>
  // ▶ on a quest: focus on it (opens the focus view), or ■ while it's the one
  // being focused on. Nothing for a quest whose time isn't tracked: there's
  // only ticking off. Quest cards, Tasks page, Today, menu bar.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import { focusOn, stopTimer, timer, tracksTime } from '../../lib/quests.svelte.js';
  import { toast } from '../../lib/toast.svelte.js';
  let { quest, big = false, cls = '' } = $props();
  const running = $derived(!!timer.running && timer.running.quest_id === quest.id);
  const label = $derived(running ? tr('Stop focusing on {title}', { title: quest.title }) : tr('Focus on {title}', { title: quest.title }));
  async function press() {
    try {
      if (running) await stopTimer();
      else await focusOn(quest);
    } catch (e) {
      toast({ text: e.message, error: true });
    }
  }
</script>

{#if running || tracksTime(quest)}<button
  type="button"
  class="tap grid shrink-0 place-items-center rounded-full {big ? 'h-10 w-10' : 'h-8 w-8'} {running ? 'bg-rose-500/15 text-rose-300' : big ? 'bg-indigo-500/15 text-indigo-200 ring-1 ring-indigo-500/40 hover:bg-indigo-500/30' : 'text-zinc-400 hover:bg-zinc-800 hover:text-indigo-300'} {cls}"
  aria-label={label}
  title={label}
  onclick={press}
><Icon name={running ? 'stop' : 'play'} cls={big ? 'w-4 h-4' : 'w-3.5 h-3.5'} /></button>{/if}
