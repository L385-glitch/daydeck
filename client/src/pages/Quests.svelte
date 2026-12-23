<script>
  // The Quests section (ROADMAP.md, Phase 4): one sidebar entry, its tabs across
  // the top. The tab lives in the URL (#/quests/<tab>), so links, the back
  // button and a reload keep it. "How Quests works" (right of the tabs)
  // replays the guide; it also opens by itself once, while there
  // are no areas, goals or quests yet (before the first entry is created).
  import Icon from '../components/Icon.svelte';
  import Modal from '../components/Modal.svelte';
  import TimerBar from '../components/quests/TimerBar.svelte';
  import QuestsGuide from '../components/quests/QuestsGuide.svelte';
  import { QUEST_TABS } from '../modules/quests/tabs.js';
  import { quests, loadQuests } from '../lib/quests.svelte.js';
  import { direction, loadDirection } from '../lib/direction.svelte.js';

  const readTab = () => {
    const id = (window.location.hash || '').replace(/^#\//, '').split('?')[0].split('/')[1] || '';
    return QUEST_TABS.some((t) => t.id === id) ? id : QUEST_TABS[0].id;
  };
  let tab = $state(readTab());
  $effect(() => {
    const onHash = () => (tab = readTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });
  // Phones: the tabs scroll sideways, so bring the open one into view.
  let tabBar = $state(null);
  $effect(() => {
    const on = tabBar?.querySelector(`[href="#/quests/${tab}"]`);
    if (on) tabBar.scrollLeft = on.offsetLeft - tabBar.offsetLeft - (tabBar.clientWidth - on.offsetWidth) / 2;
  });
  const Current = $derived(QUEST_TABS.find((t) => t.id === tab)?.component);

  const SEEN_KEY = 'daydeck.quests.layersBriefingSeen';
  let briefingOpen = $state(false);
  function closeBriefing() {
    briefingOpen = false;
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* ignore */
    }
  }
  (async () => {
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN_KEY) === '1';
    } catch {
      /* ignore */
    }
    if (seen) return;
    await Promise.all([loadQuests(), loadDirection()]);
    if (!quests.list.length && !direction.areas.length && !direction.goals.length) briefingOpen = true;
  })();
</script>

<div>
  <header class="mb-4 flex flex-wrap items-end justify-between gap-3">
    <h1 class="text-xl font-semibold text-zinc-100">Quests</h1>
  </header>

  <div class="mb-5 flex items-center gap-2">
  <nav bind:this={tabBar} class="-mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1 pb-1" aria-label="Quests tabs">
    {#each QUEST_TABS as t (t.id)}
      {@const on = t.id === tab}
      <a
        href="#/quests/{t.id}"
        class="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors {on
          ? 'bg-zinc-800 text-zinc-100 ring-1 ring-zinc-700'
          : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}"
        aria-current={on ? 'page' : undefined}
      >
        <Icon name={t.icon} cls="w-4 h-4" />
        {t.label}
      </a>
    {/each}
  </nav>
    <button
      type="button"
      class="btn btn-ghost mb-1 shrink-0 !px-2.5 !py-1.5 text-[13px] text-zinc-400 ring-1 ring-zinc-800 hover:text-zinc-100"
      title="How Quests works"
      aria-label="How Quests works"
      onclick={() => (briefingOpen = true)}
    >
      <Icon name="help" cls="w-4 h-4 text-indigo-400" /><span class="hidden lg:inline">How Quests works</span>
    </button>
  </div>

  <!-- The running timer, on every tab but Focus (which is the big version). -->
  {#if tab !== 'focus'}<TimerBar />{/if}

  {#key tab}
    <Current />
  {/key}
</div>

<Modal open={briefingOpen} onclose={closeBriefing} title="How Quests works" size="lg">
  <QuestsGuide onDone={closeBriefing} />
</Modal>
