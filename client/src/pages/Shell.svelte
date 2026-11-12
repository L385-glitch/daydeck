<script>
  import { onDayChange } from '../lib/live.js';
  import Icon from '../components/Icon.svelte';
  import SideNav from '../components/SideNav.svelte';
  import { api } from '../lib/api.js';
  import { replayQueue, queueSize } from '../lib/offline.js';
  import { NAV, loadNavOrder, saveNavOrder, navItemsForOrder } from '../lib/nav.js';
  import { todayIso } from '../lib/util.js';
  import Today from '../pages/Today.svelte';
  import Calendar from '../pages/Calendar.svelte';
  import Tasks from '../pages/Tasks.svelte';
  import Routines from '../pages/Routines.svelte';
  import Work from '../pages/Work.svelte';
  import Study from '../pages/Study.svelte';
  import Health from '../pages/Health.svelte';
  import Notes from '../pages/Notes.svelte';
  import Settings from '../pages/Settings.svelte';

  let { page } = $props();

  let counts = $state({ tasks: 0, routines: 0 });
  let navMode = $state(localStorage.getItem('daydeck-nav') === 'sidebar' ? 'sidebar' : 'bottom');
  let sidebarMin = $state(localStorage.getItem('daydeck-sidebar-min') === '1');
  let drawerOpen = $state(false);
  let navOrder = $state(loadNavOrder());
  const navItems = $derived(navItemsForOrder(navOrder));

  function reorderNav(ids) {
    navOrder = ids;
    saveNavOrder(ids);
  }

  // Phone tab bar (iOS style): the first TAB_COUNT pages of the user's order
  // get a tab, the rest live in the "More" sheet, where the order can be edited.
  const TAB_COUNT = 4;
  const tabItems = $derived(navItems.slice(0, TAB_COUNT));
  const moreItems = $derived(navItems.slice(TAB_COUNT));
  const onMorePage = $derived(page === 'settings' || moreItems.some((i) => i.id === page));
  let moreOpen = $state(false);
  let editingTabs = $state(false);
  $effect(() => {
    page; // navigating closes the sheet
    moreOpen = false;
  });
  $effect(() => {
    if (!moreOpen) editingTabs = false;
  });

  // Slide the phone top bar away while scrolling down, back when scrolling up.
  let barHidden = $state(false);
  $effect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y < 48) barHidden = false;
      else if (y > lastY + 6) barHidden = true;
      else if (y < lastY - 6) barHidden = false;
      if (Math.abs(y - lastY) > 6 || y < 48) lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  });
  $effect(() => {
    page;
    barHidden = false;
  });

  function moveNav(id, delta) {
    const ids = [...navOrder];
    const i = ids.indexOf(id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reorderNav(ids);
  }

  function toggleNavMode() {
    navMode = navMode === 'bottom' ? 'sidebar' : 'bottom';
    drawerOpen = false;
    try {
      localStorage.setItem('daydeck-nav', navMode);
    } catch {
      /* ignore */
    }
  }

  function toggleSidebarMin() {
    sidebarMin = !sidebarMin;
    try {
      localStorage.setItem('daydeck-sidebar-min', sidebarMin ? '1' : '0');
    } catch {
      /* ignore */
    }
  }

  async function loadCounts() {
    try {
      const [tasks, routines] = await Promise.all([
        api.get('/api/tasks'),
        api.get(`/api/routines/due?date=${todayIso()}`),
      ]);
      counts = {
        tasks: tasks.length,
        routines: routines.filter((r) => !r.done).length,
      };
    } catch {
      /* ignore */
    }
  }

  loadCounts();
  $effect(() => {
    page;
    loadCounts();
  });

  const Current = $derived(page === 'settings' ? { label: 'Settings' } : NAV.find((n) => n.id === page) || NAV[0]);

  // ---------- connection status + offline write queue ----------
  let online = $state(navigator.onLine);
  let queued = $state(queueSize());
  let syncNote = $state('');
  let syncSeq = $state(0); // bump to remount the current page after a sync
  // A new day remounts the page, so a Daydeck left open overnight shows today.
  let day = $state(todayIso());
  $effect(() => onDayChange((d) => (day = d)));

  async function checkNet() {
    try {
      const res = await fetch('/api/ping', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      online = true;
      if (queueSize() > 0) {
        const { synced } = await replayQueue();
        queued = queueSize();
        if (synced) {
          syncNote = `Synced ${synced} change${synced === 1 ? '' : 's'}`;
          setTimeout(() => (syncNote = ''), 4000);
          syncSeq++; // remount page so fresh server data replaces the cache
          loadCounts();
        }
      }
    } catch {
      online = false;
    }
  }

  $effect(() => {
    checkNet();
    const t = setInterval(checkNet, 45_000);
    const goOnline = () => checkNet();
    const goOffline = () => {
      online = false;
      queued = queueSize();
    };
    const queueChanged = () => (queued = queueSize());
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('daydeck:queue', queueChanged);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('daydeck:queue', queueChanged);
    };
  });
</script>

<div class="min-h-screen flex">
  <aside
    class="hidden md:flex {sidebarMin ? 'w-16 p-2' : 'w-56 p-4'} shrink-0 flex-col border-r border-zinc-800/60 bg-zinc-950/60 sticky top-0 h-screen transition-[width] duration-150"
  >
    <SideNav
      page={page}
      counts={counts}
      order={navItems}
      onReorder={reorderNav}
      min={sidebarMin}
      onMinToggle={toggleSidebarMin}
    />
  </aside>

  <div class="flex-1 min-w-0 flex flex-col">
    {#if navMode === 'sidebar'}
      <!-- Phone top bar: slim, and it slides away while scrolling down. -->
      <div
        class="md:hidden sticky top-0 z-30 flex items-center gap-2 border-b border-zinc-800/60 bg-zinc-950/90 px-2 pb-1 backdrop-blur transition-transform duration-200 {barHidden ? '-translate-y-full' : ''}"
        style="padding-top: calc(env(safe-area-inset-top, 0px) + 0.25rem)"
      >
        <button
          type="button"
          aria-label="Open menu"
          onclick={() => (drawerOpen = true)}
          class="rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-800/70"
        >
          <Icon name="menu" cls="w-5 h-5" />
        </button>
        <span class="text-[15px] font-semibold tracking-tight text-zinc-100">{Current.label}</span>
      </div>
    {/if}
    <!-- Keeps scrolled content out from under the phone's status bar. -->
    <div class="md:hidden pointer-events-none fixed inset-x-0 top-0 z-30 bg-zinc-950" style="height: env(safe-area-inset-top, 0px)"></div>

    <!-- Pages use the whole window, with slim margins on desktop. -->
    <main
      class="flex-1 w-full min-w-0 {navMode === 'sidebar'
        ? 'px-3 pb-6 pt-3 sm:px-4 md:px-5 md:py-5'
        : 'px-3 pb-[calc(env(safe-area-inset-bottom,0px)_+_5rem)] pt-[calc(env(safe-area-inset-top,0px)_+_2.25rem)] sm:px-4 md:px-5 md:py-5'}"
    >
      {#key `${page}:${syncSeq}:${day}`}
        {#if page === 'today'}
          <Today />
        {:else if page === 'calendar'}
          <Calendar />
        {:else if page === 'tasks'}
          <Tasks />
        {:else if page === 'routines'}
          <Routines />
        {:else if page === 'work'}
          <Work />
        {:else if page === 'study'}
          <Study />
        {:else if page === 'health'}
          <Health />
        {:else if page === 'notes'}
          <Notes />
        {:else if page === 'settings'}
          <Settings />
        {:else}
          <Today />
        {/if}
      {/key}
    </main>

    {#if navMode === 'bottom'}
      <nav
        class="md:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 border-t border-zinc-800/70 bg-zinc-950/90 backdrop-blur-xl"
        style="padding-bottom: env(safe-area-inset-bottom, 0px)"
        aria-label="Pages"
      >
        {#each tabItems as item (item.id)}
          {@const on = page === item.id && !moreOpen}
          <a
            href="#/{item.id}"
            class="relative flex flex-col items-center gap-0.5 pb-1.5 pt-2 text-[10.5px] font-medium {on ? 'text-indigo-300' : 'text-zinc-500'}"
            aria-current={on ? 'page' : undefined}
          >
            <span class="relative">
              <Icon name={item.icon} cls="w-6 h-6" />
              {#if counts[item.id] > 0}
                <span class="absolute -right-2.5 -top-1 min-w-[16px] rounded-full bg-rose-500 px-1 text-center text-[10px] font-semibold leading-4 text-white">{counts[item.id]}</span>
              {/if}
            </span>
            {item.label}
          </a>
        {/each}
        <button
          type="button"
          class="relative flex flex-col items-center gap-0.5 pb-1.5 pt-2 text-[10.5px] font-medium {moreOpen || onMorePage ? 'text-indigo-300' : 'text-zinc-500'}"
          aria-expanded={moreOpen}
          onclick={() => (moreOpen = !moreOpen)}
        >
          <span class="relative">
            <Icon name="grid" cls="w-6 h-6" />
            {#if moreItems.some((i) => counts[i.id] > 0)}
              <span class="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-rose-500"></span>
            {/if}
          </span>
          More
        </button>
      </nav>

      {#if moreOpen}
        <div class="md:hidden fixed inset-0 z-20" role="presentation" onclick={() => (moreOpen = false)}>
          <div class="absolute inset-0 bg-black/50"></div>
          <div
            class="absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-zinc-800 bg-zinc-900 px-4 pt-2 shadow-2xl"
            style="padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 4.75rem)"
            role="dialog"
            aria-label="More pages"
            tabindex="-1"
            onclick={(e) => e.stopPropagation()}
            onkeydown={(e) => e.key === 'Escape' && (moreOpen = false)}
          >
            <div class="mx-auto mb-3 h-1 w-9 rounded-full bg-zinc-700"></div>
            {#if editingTabs}
              <div class="mb-2 flex items-center">
                <h2 class="flex-1 text-[15px] font-semibold text-zinc-100">Edit tabs</h2>
                <button type="button" class="rounded-lg px-2 py-1 text-[14px] font-medium text-indigo-300" onclick={() => (editingTabs = false)}>Done</button>
              </div>
              <p class="mb-3 text-xs text-zinc-500">The first {TAB_COUNT} pages appear in the tab bar.</p>
              <ul class="overflow-hidden rounded-xl bg-zinc-800/50">
                {#each navItems as item, i (item.id)}
                  {#if i === TAB_COUNT}
                    <li class="bg-zinc-950/40 px-3 py-1.5 text-[11px] font-medium text-zinc-500">In More</li>
                  {/if}
                  <li class="flex items-center gap-3 border-b border-zinc-800/70 px-3 py-2 last:border-b-0">
                    <Icon name={item.icon} cls="w-5 h-5 text-zinc-400" />
                    <span class="flex-1 text-[14px] text-zinc-200">{item.label}</span>
                    <button type="button" class="rounded-lg p-1.5 text-zinc-400 disabled:opacity-25" aria-label="Move {item.label} up" disabled={i === 0} onclick={() => moveNav(item.id, -1)}>
                      <Icon name="chevronUp" cls="w-5 h-5" />
                    </button>
                    <button type="button" class="rounded-lg p-1.5 text-zinc-400 disabled:opacity-25" aria-label="Move {item.label} down" disabled={i === navItems.length - 1} onclick={() => moveNav(item.id, 1)}>
                      <Icon name="chevronDown" cls="w-5 h-5" />
                    </button>
                  </li>
                {/each}
              </ul>
            {:else}
              <div class="grid grid-cols-3 gap-2">
                {#each moreItems as item (item.id)}
                  <a
                    href="#/{item.id}"
                    class="relative flex flex-col items-center gap-1.5 rounded-xl px-2 py-3 text-[12.5px] font-medium {page === item.id ? 'bg-indigo-500/15 text-indigo-200' : 'bg-zinc-800/50 text-zinc-300'}"
                  >
                    <Icon name={item.icon} cls="w-6 h-6" />
                    {item.label}
                    {#if counts[item.id] > 0}
                      <span class="absolute right-2 top-2 min-w-[18px] rounded-full bg-rose-500 px-1 text-center text-[10.5px] font-semibold leading-[18px] text-white">{counts[item.id]}</span>
                    {/if}
                  </a>
                {/each}
                <a
                  href="#/settings"
                  class="flex flex-col items-center gap-1.5 rounded-xl px-2 py-3 text-[12.5px] font-medium {page === 'settings' ? 'bg-indigo-500/15 text-indigo-200' : 'bg-zinc-800/50 text-zinc-300'}"
                >
                  <Icon name="gear" cls="w-6 h-6" />
                  Settings
                </a>
              </div>
              <div class="mt-3 overflow-hidden rounded-xl bg-zinc-800/50">
                <button type="button" class="flex w-full items-center gap-3 border-b border-zinc-800/70 px-3 py-2.5 text-left text-[14px] text-zinc-200" onclick={() => (editingTabs = true)}>
                  <Icon name="edit" cls="w-5 h-5 text-zinc-400" /><span class="flex-1">Edit tabs</span><Icon name="chevronRight" cls="w-4 h-4 text-zinc-600" />
                </button>
                <button type="button" class="flex w-full items-center gap-3 px-3 py-2.5 text-left text-[14px] text-zinc-200" onclick={toggleNavMode}>
                  <Icon name="panelLeft" cls="w-5 h-5 text-zinc-400" /><span class="flex-1">Use side menu instead</span>
                </button>
              </div>
            {/if}
          </div>
        </div>
      {/if}
    {/if}
  </div>

  <!-- connection status dot (top-right) -->
  <div
    class="fixed z-50 flex items-center gap-1.5 select-none"
    style="top: calc(env(safe-area-inset-top, 0px) + 0.65rem); right: 0.85rem;"
    title={online
      ? (queued ? `Online — ${queued} queued change${queued === 1 ? '' : 's'} syncing now` : 'Online — connected to Daydeck')
      : (queued ? `Offline — ${queued} change${queued === 1 ? '' : 's'} queued, will sync on reconnect` : 'Offline — no connection to Daydeck')}
  >
    {#if syncNote}
      <span class="rounded-full bg-zinc-900/85 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-zinc-700/60 backdrop-blur">{syncNote}</span>
    {:else if queued > 0}
      <span class="rounded-full bg-zinc-900/85 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-amber-300 ring-1 ring-zinc-700/60 backdrop-blur">{queued}</span>
    {/if}
    <span class="h-2.5 w-2.5 rounded-full {online ? 'bg-emerald-400' : 'bg-zinc-500'}" style="box-shadow: 0 0 6px {online ? 'rgba(52,211,153,.5)' : 'rgba(0,0,0,.45)'}"></span>
  </div>

  {#if navMode === 'sidebar' && drawerOpen}
    <div class="md:hidden fixed inset-0 z-40">
      <div class="absolute inset-0 bg-black/60" onclick={() => (drawerOpen = false)}></div>
      <aside
        class="absolute inset-y-0 left-0 w-72 max-w-[85vw] flex flex-col overflow-y-auto border-r border-zinc-800/60 bg-zinc-950 p-4"
        style="padding-top: calc(env(safe-area-inset-top, 0px) + 1rem); padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 1rem)"
      >
        <SideNav
          page={page}
          counts={counts}
          navMode={navMode}
          onNavModeToggle={toggleNavMode}
          onNavigate={() => (drawerOpen = false)}
          order={navItems}
          onReorder={reorderNav}
        />
      </aside>
    </div>
  {/if}
</div>
