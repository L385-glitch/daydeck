<script>
  import { onDayChange } from '../lib/live.js';
  import Icon from '../components/Icon.svelte';
  import SideNav from '../components/SideNav.svelte';
  import { api } from '../lib/api.js';
  import { replayQueue, queueSize } from '../lib/offline.js';
  import { NAV, loadNavOrder, saveNavOrder, navItemsForOrder } from '../lib/nav.js';
  import { attachDragReorder } from '../lib/dnd.js';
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
  let theme = $state(localStorage.getItem('daydeck-theme') === 'light' ? 'light' : 'dark');
  let navMode = $state(localStorage.getItem('daydeck-nav') === 'sidebar' ? 'sidebar' : 'bottom');
  let sidebarMin = $state(localStorage.getItem('daydeck-sidebar-min') === '1');
  let drawerOpen = $state(false);
  let navOrder = $state(loadNavOrder());
  const navItems = $derived(navItemsForOrder(navOrder));
  let bottomNavEl = $state(null);

  function reorderNav(ids) {
    navOrder = ids;
    saveNavOrder(ids);
  }

  // The bottom nav is conditionally rendered, so (re)attach the drag handler
  // whenever it appears/disappears. getIds reads the live navOrder.
  $effect(() => {
    const el = bottomNavEl;
    if (!el) return;
    return attachDragReorder(el, {
      getIds: () => navOrder,
      onReorder: reorderNav,
      axis: 'horizontal',
    });
  });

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

  function toggleTheme() {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('light', theme === 'light');
    try {
      localStorage.setItem('daydeck-theme', theme);
    } catch {
      /* ignore */
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'light' ? '#ffffff' : '#09090b';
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

  const Current = NAV.find((n) => n.id === page) || NAV[0];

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
      theme={theme}
      onThemeToggle={toggleTheme}
      order={navItems}
      onReorder={reorderNav}
      min={sidebarMin}
      onMinToggle={toggleSidebarMin}
    />
  </aside>

  <div class="flex-1 min-w-0 flex flex-col">
    {#if navMode === 'sidebar'}
      <div
        class="md:hidden sticky top-0 z-20 flex items-center gap-3 border-b border-zinc-800/60 bg-zinc-950/90 backdrop-blur px-3 py-2"
        style="padding-top: calc(env(safe-area-inset-top, 0px) + 0.5rem)"
      >
        <button
          type="button"
          aria-label="Open menu"
          onclick={() => (drawerOpen = true)}
          class="rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-800/70"
        >
          <Icon name="menu" cls="w-5 h-5" />
        </button>
        <span class="font-semibold text-zinc-100 tracking-tight">Daydeck</span>
      </div>
    {/if}

    <main
      class="flex-1 max-w-[calc(50%_+_36rem)] w-full mx-auto {navMode === 'sidebar'
        ? 'p-4 md:p-8'
        : 'p-4 pb-24 pt-[calc(env(safe-area-inset-top,0px)_+_3rem)] md:p-8'}"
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
        bind:this={bottomNavEl}
        class="md:hidden fixed bottom-0 inset-x-0 z-20 flex items-center gap-1 overflow-x-auto border-t border-zinc-800/60 bg-zinc-950/90 backdrop-blur px-2 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style="padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 0.5rem)"
      >
        {#each navItems as item (item.id)}
          <a
            data-id={item.id}
            href="#/{item.id}"
            draggable="false"
            class="shrink-0 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium {page === item.id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}"
          >
            <Icon name={item.icon} cls="w-4 h-4" />{item.label}
          </a>
        {/each}
        <button
          type="button"
          aria-label="Use sidebar"
          onclick={toggleNavMode}
          class="shrink-0 flex items-center rounded-lg px-2.5 py-2 text-zinc-400"
        >
          <Icon name="panelLeft" cls="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Toggle theme"
          onclick={toggleTheme}
          class="shrink-0 flex items-center rounded-lg px-2.5 py-2 text-zinc-400"
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} cls="w-4 h-4" />
        </button>
        <a href="#/settings" class="shrink-0 flex items-center rounded-lg px-2.5 py-2 text-zinc-400 {page === 'settings' ? 'bg-zinc-800 text-zinc-100' : ''}">
          <Icon name="gear" cls="w-4 h-4" />
        </a>
      </nav>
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
          theme={theme}
          onThemeToggle={toggleTheme}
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
