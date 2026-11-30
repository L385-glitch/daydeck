<script>
  // The Quests section (ROADMAP.md, Phase 4): one sidebar entry, its tabs across
  // the top. The tab lives in the URL (#/quests/<tab>), so links, the back
  // button and a reload keep it.
  import Icon from '../components/Icon.svelte';
  import TimerBar from '../components/quests/TimerBar.svelte';
  import { QUEST_TABS } from '../modules/quests/tabs.js';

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
  const Current = $derived(QUEST_TABS.find((t) => t.id === tab)?.component);
</script>

<div>
  <header class="mb-4 flex flex-wrap items-end justify-between gap-3">
    <h1 class="text-xl font-semibold text-zinc-100">Quests</h1>
  </header>

  <nav class="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="Quests tabs">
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

  <!-- The running timer, on every tab but Focus (which is the big version). -->
  {#if tab !== 'focus'}<TimerBar />{/if}

  {#key tab}
    <Current />
  {/key}
</div>
