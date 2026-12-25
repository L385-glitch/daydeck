<script>
  // The Quests section (ROADMAP.md, Phase 4): one sidebar entry, its tabs across
  // the top. The tab lives in the URL (#/quests/<tab>), so links, the back
  // button and a reload keep it. While there are no quests yet, QuestStart asks
  // for the first one instead. "?" (right of the tabs) opens the guide.
  import { tr } from '../i18n/index.js';
  import Icon from '../components/Icon.svelte';
  import Modal from '../components/Modal.svelte';
  import QuestStart from '../components/quests/QuestStart.svelte';
  import NowCard from '../components/NowCard.svelte';
  import QuestsGuide from '../components/quests/QuestsGuide.svelte';
  import EntryDialog from '../components/quests/EntryDialog.svelte';
  import { api } from '../lib/api.js';
  import { refresh } from '../lib/refresh.js';
  import { QUEST_TABS, MOVED_TABS } from '../modules/quests/tabs.js';
  import { quests, loadQuests, timer, watchTimer, calm } from '../lib/quests.svelte.js';

  const readTab = () => {
    let id = (window.location.hash || '').replace(/^#\//, '').split('?')[0].split('/')[1] || '';
    if (MOVED_TABS[id]) {
      // A link to a task's or a quest's Focus: open the task, or the quest.
      const q = new URLSearchParams(window.location.hash.split('?')[1] || '');
      if (id === 'focus' && q.get('task')) {
        window.location.replace(`#/tasks?id=${q.get('task')}`);
        return QUEST_TABS[0].id;
      }
      const quest = id === 'focus' && q.get('quest');
      const to = quest ? `quests?id=${quest}` : MOVED_TABS[id];
      history.replaceState(null, '', `#/quests/${to}`);
      id = to.split('?')[0];
    }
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
  $effect(() => watchTimer());
  const dim = $derived(!!timer.running && calm.on);
  const Current = $derived(QUEST_TABS.find((t) => t.id === tab)?.component);

  // "Log time", on every tab: the last half hour, to be adjusted.
  let logOpen = $state(false);
  let logEntry = $state(null);
  let tasks = $state([]);
  function logTime() {
    const end = new Date();
    logEntry = { started_at: new Date(end.getTime() - 30 * 60000).toISOString(), ended_at: end.toISOString() };
    logOpen = true;
    api
      .get('/api/tasks')
      .then((t) => (tasks = t.filter((x) => x.kind !== 'exam')))
      .catch(() => {}); // offline: a title is enough
  }

  if (!quests.known) loadQuests();
  // No quest yet: the first visit asks for one instead of showing empty tabs.
  const start = $derived(quests.known && !quests.list.length);
  let guideOpen = $state(false);
</script>

<div>
  <header class="mb-4 flex flex-wrap items-end justify-between gap-3">
    <h1 class="text-xl font-semibold text-zinc-100">{tr('Quests')}</h1>
  </header>

{#if start}
  <QuestStart />
{:else if quests.loaded}
  <div class="calm-area mb-5 flex items-center gap-2" class:calm={dim}>
  <nav bind:this={tabBar} class="-mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1 pb-1" aria-label={tr('Quests tabs')}>
    {#each QUEST_TABS as t (t.id)}
      {@const on = t.id === tab}
      <a
        href="#/quests/{t.id}"
        class="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors {on
          ? 'bg-zinc-800 text-zinc-100 ring-1 ring-zinc-700'
          : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}"
        aria-current={on ? 'page' : undefined}
      >
        <Icon name={t.icon} cls="hidden h-4 w-4 sm:block" />
        {t.label}
      </a>
    {/each}
  </nav>
    <button type="button" class="btn btn-ghost mb-1 shrink-0 !p-2 text-zinc-400" title={tr('How Quests works')} aria-label={tr('How Quests works')} onclick={() => (guideOpen = true)}><Icon name="help" cls="w-4 h-4" /></button>
    <button type="button" class="btn btn-line mb-1 shrink-0 !py-1.5 text-[13px]" title={tr('Forgot the timer? Add the time here')} onclick={logTime}>{tr('Log time##button')}</button>
  </div>

  <!-- The running timer; everything else fades while it runs ("Dim the rest"). -->
  <NowCard />

  <div class="calm-area" class:calm={dim}>
    {#key tab}
      <Current />
    {/key}
  </div>
{/if}
</div>

<EntryDialog bind:open={logOpen} entry={logEntry} {tasks} onsaved={refresh} />
<Modal open={guideOpen} onclose={() => (guideOpen = false)} title={tr('How Quests works')} size="lg">
  <QuestsGuide onDone={() => (guideOpen = false)} />
</Modal>
