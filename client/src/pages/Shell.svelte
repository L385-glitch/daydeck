<script>
  import { tr } from '../i18n/index.js';
  import { refresh, onRefresh, watchChanges, hasDraft } from '../lib/refresh.js';
  import Icon from '../components/Icon.svelte';
  import SideNav from '../components/SideNav.svelte';
  import { api } from '../lib/api.js';
  import { replayQueue, queueSize } from '../lib/offline.js';
  import { NAV, loadNavOrder, saveNavOrder, navItemsForOrder, applyVisibleOrder } from '../lib/nav.js';
  import { todayIso } from '../lib/util.js';
  import { MODULES } from '../modules/index.js';
  import { isEnabled } from '../modules/state.svelte.js';
  import { announceUpdates } from '../lib/updateNotice.js';
  import LogWorkDialog from '../components/quests/LogWorkDialog.svelte';
  import ShortcutsHelp from '../components/ShortcutsHelp.svelte';
  import QuickAdd from '../components/QuickAdd.svelte';
  import FeedbackDialog from '../components/FeedbackDialog.svelte';
  import { feedback, loadFeedback, openFeedback, feedbackDot, markIntro } from '../lib/feedback.svelte.js';
  import { toast } from '../lib/toast.svelte.js';
  import Tour from '../components/Tour.svelte';
  import TimerPill from '../components/quests/TimerPill.svelte';
  import ReviewNudge from '../components/quests/ReviewNudge.svelte';
  import { tour, tourPending, openQueuedTour } from '../lib/tour.svelte.js';
  import { runPomodoro } from '../lib/pomodoro.svelte.js';
  import { shortcutAllowed, runShortcut, registerShortcut } from '../lib/shortcuts.js';
  import { anyModalOpen } from '../lib/dialog.svelte.js';
  import Today from '../pages/Today.svelte';
  import Settings from '../pages/Settings.svelte';

  let { page } = $props();
  if (isEnabled('quests')) runPomodoro();
  // The short tour after the first-launch screen: once Today is open, so it
  // never lies on top of another page's guide.
  $effect(() => {
    // Right after setup `page` can still say Today while the address is already #/calendar.
    if (page === 'today' && /^(#\/?(today.*)?)?$/.test(window.location.hash)) openQueuedTour();
  });

  let counts = $state({ tasks: 0, routines: 0 });
  let navMode = $state(localStorage.getItem('daydeck-nav') === 'sidebar' ? 'sidebar' : 'bottom');
  // Sidebar (md+): a strip of icons that opens over the page. With a
  // mouse/trackpad it opens while the cursor (or keyboard focus) is on it;
  // touch screens (iPads) can't hover, so a menu button at the top opens it
  // and tapping outside or picking a page closes it. Icons navigate directly.
  const hoverQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  let canHover = $state(hoverQuery.matches);
  $effect(() => {
    const onChange = () => (canHover = hoverQuery.matches);
    hoverQuery.addEventListener('change', onChange);
    return () => hoverQuery.removeEventListener('change', onChange);
  });
  let sideOpen = $state(false);
  let sideTimer;
  let pointerInside = false;
  // Short delays: passing over the strip on the way to the page doesn't open
  // it, and leaving it for a moment doesn't snap it shut.
  function openSide() {
    pointerInside = true;
    clearTimeout(sideTimer);
    sideTimer = setTimeout(() => (sideOpen = true), 90);
  }
  function closeSide(e) {
    pointerInside = false;
    clearTimeout(sideTimer);
    // Dragging a tab to reorder it may wander outside: close after the drop.
    if (e?.buttons) {
      window.addEventListener('pointerup', () => !pointerInside && closeSide(), { once: true });
      return;
    }
    sideTimer = setTimeout(() => (sideOpen = false), 220);
  }
  function sideFocusOut(e) {
    if (!e.currentTarget.contains(e.relatedTarget) && !pointerInside) closeSide();
  }
  $effect(() => () => clearTimeout(sideTimer));
  $effect(() => {
    page; // a page picked by keyboard closes it; under the cursor it stays open
    if (!pointerInside) {
      clearTimeout(sideTimer);
      sideOpen = false;
    }
  });
  const sideExpanded = $derived(sideOpen);
  let drawerOpen = $state(false);
  let navOrder = $state(loadNavOrder());
  // Tabs of switched-off modules are hidden but keep their place in navOrder.
  const navItems = $derived(navItemsForOrder(navOrder).filter((n) => isEnabled(n.id)));

  /** ids = new order of the visible tabs. */
  function reorderNav(ids) {
    navOrder = applyVisibleOrder(navOrder, ids);
    saveNavOrder(navOrder);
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
    const ids = navItems.map((n) => n.id);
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

  async function loadCounts() {
    try {
      const [tasks, routines] = await Promise.all([
        api.get('/api/tasks'),
        api.get(`/api/routines/due?date=${todayIso()}`),
      ]);
      // Badges mean "needs you today": overdue + due today, not every open task.
      const today = todayIso();
      counts = {
        tasks: tasks.filter((t) => t.due && t.due.slice(0, 10) <= today).length,
        routines: routines.filter((r) => !r.done).length,
      };
    } catch {
      /* ignore */
    }
  }

  // "Daydeck updated to X ✓", once, after an update (lib/updateNotice.js).
  announceUpdates();

  loadCounts();
  $effect(() => {
    page;
    loadCounts();
  });
  // Ticking off a task or routine updates the badges right away, not only on
  // the next page change (lib/api.js fires daydeck:changed after writes).
  $effect(() => {
    let t;
    const onChanged = (e) => {
      if (!/^\/api\/(tasks|routines)/.test(e.detail?.path || '')) return;
      clearTimeout(t);
      t = setTimeout(loadCounts, 300);
    };
    window.addEventListener('daydeck:changed', onChanged);
    return () => {
      clearTimeout(t);
      window.removeEventListener('daydeck:changed', onChanged);
    };
  });

  const Current = $derived(page === 'settings' ? { label: tr('Settings') } : navItems.find((n) => n.id === page) || NAV[0]);

  // ---------- keyboard shortcuts (lib/shortcuts.js) ----------
  // 1–9 tabs · , Settings · ? overview · N new item (the page decides; the
  // Calendar page handles its own N) · / search (Notes).
  let helpOpen = $state(false);
  $effect(() => registerShortcut('help', () => (helpOpen = true)));
  // Quick add (⌘K / Ctrl+K, also while typing): a task from any page. The page
  // refreshes when the dialog closes after something was added.
  let quickOpen = $state(false);

  // Feedback to the developer: only shown when this server has a feedback
  // relay. The server fetches new replies/questions every 20 seconds; this
  // re-reads what it has, so a card shows up without reloading the page
  // (Today also asks for a fresh check when it opens).
  // The first time an install opens a version with Feedback, a notice says so
  // (once per install; the blue dot stays on the button until it's opened).
  loadFeedback().then(() => {
    if (!feedback.enabled || feedback.intro !== 'new') return;
    markIntro('shown');
    if (tour.open || tourPending()) return; // a brand-new install is on the welcome tour: just the dot
    toast({
      text: tr('You can give feedback now: report a bug or share an idea, right from Daydeck.'),
      action: { label: tr('Try it'), run: () => openFeedback() },
      timeout: 12000,
    });
  });
  $effect(() => {
    const t = setInterval(() => feedback.enabled && loadFeedback(), 20_000);
    return () => clearInterval(t);
  });
  const onFeedback = $derived(feedback.enabled ? () => ((sideOpen = false), (drawerOpen = false), openFeedback()) : null);
  $effect(() => onRefresh(loadCounts));
  $effect(() => watchChanges()); // from other devices
  function onGlobalKey(e) {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k' && !anyModalOpen()) {
      e.preventDefault();
      quickOpen = true;
      return;
    }
    if (!shortcutAllowed(e)) return;
    let handled = true;
    if (e.key === '?') helpOpen = true;
    else if (e.key === ',') window.location.hash = '#/settings';
    else if (/^[1-9]$/.test(e.key) && navItems[Number(e.key) - 1]) window.location.hash = `#/${navItems[Number(e.key) - 1].id}`;
    else if (e.key.toLowerCase() === 'n' && page !== 'calendar') handled = runShortcut('new');
    else if (e.key === '/') handled = runShortcut('search');
    else handled = false;
    if (handled) e.preventDefault();
  }

  // Page component of the current route: Settings, an enabled module's page,
  // or Today (the shell's own page, also the fallback for unknown routes and
  // switched-off modules).
  const PageComponent = $derived(
    page === 'settings' ? Settings : (isEnabled(page) && MODULES.find((m) => m.id === page)?.page) || Today
  );

  // ---------- connection status + offline write queue ----------
  let online = $state(navigator.onLine);
  let queued = $state(queueSize());
  let syncNote = $state('');
  // A new day rebuilds the page, so a Daydeck left open overnight shows today —
  // but not under someone's fingers: a filled-in form stays until it's done.
  let day = $state(todayIso());
  $effect(() => {
    const check = () => {
      if (todayIso() !== day && !hasDraft()) day = todayIso();
    };
    const t = setInterval(check, 20_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
    };
  });

  async function checkNet() {
    try {
      const res = await fetch('/api/ping', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      online = true;
      if (queueSize() > 0) await replayQueue(); // → onSynced
    } catch {
      online = false;
    }
  }

  // Changes made offline were sent (by checkNet, or before a new write in lib/api.js).
  function onSynced(e) {
    const { synced, refused } = e.detail;
    queued = queueSize();
    if (synced) {
      syncNote = synced === 1 ? tr('Synced 1 change') : tr('Synced {synced} changes', { synced });
      setTimeout(() => (syncNote = ''), 4000);
      refresh(); // fresh server data replaces the cache
    }
    if (refused.length) {
      const names = refused.map((r) => r.body?.title).filter(Boolean);
      const what = names.length ? ` (“${names[0]}”${refused.length > 1 ? ', …' : ''})` : '';
      toast({
        text: `${refused.length === 1 ? tr('An offline change wasn’t saved') : tr('{n} offline changes weren’t saved', { n: refused.length })}${what}: ${refused[0].error === 'not found' ? tr('it was deleted in the meantime') : refused[0].error}`,
        error: true,
        timeout: 60_000,
      });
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
    window.addEventListener('daydeck:synced', onSynced);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('daydeck:queue', queueChanged);
      window.removeEventListener('daydeck:synced', onSynced);
    };
  });
</script>

<!-- "What did you work on?" after a timer on a quest alone is stopped. -->
{#if isEnabled('quests')}<LogWorkDialog />{/if}

<div class="min-h-screen flex">
  {#if canHover}
    <!-- The strip keeps its 4rem in the layout; the panel widens over the page. -->
    <aside
      class="hidden md:block w-16 shrink-0 sticky top-0 h-dvh z-40"
      aria-label={tr('Sections')}
      onmouseenter={openSide}
      onmouseleave={closeSide}
      onfocusin={() => {
        clearTimeout(sideTimer);
        sideOpen = true;
      }}
      onfocusout={sideFocusOut}
    >
      <div
        class="absolute inset-y-0 left-0 flex flex-col overflow-hidden whitespace-nowrap border-r border-zinc-800/60 bg-zinc-950 px-2 py-4 transition-[width,box-shadow] duration-200 ease-out {sideOpen
          ? 'w-56 shadow-2xl shadow-black/60'
          : 'w-16'}"
      >
        <SideNav page={page} counts={counts} order={navItems} onReorder={reorderNav} rail expanded={sideExpanded} onQuickAdd={() => (quickOpen = true)} {onFeedback} feedbackDot={feedbackDot()} />
      </div>
    </aside>
  {:else}
    <!-- Touch (iPad): the same strip; the menu button opens it over the page. -->
    {#if sideOpen}
      <div class="fixed inset-0 z-30 hidden bg-black/40 md:block" role="presentation" onclick={() => (sideOpen = false)}></div>
    {/if}
    <aside class="hidden md:block w-16 shrink-0 sticky top-0 h-dvh z-40" aria-label={tr('Sections')}>
      <div
        class="absolute inset-y-0 left-0 flex flex-col overflow-hidden whitespace-nowrap border-r border-zinc-800/60 bg-zinc-950 px-2 pb-4 transition-[width,box-shadow] duration-200 ease-out {sideOpen
          ? 'w-56 shadow-2xl shadow-black/60'
          : 'w-16'}"
        style="padding-top: calc(env(safe-area-inset-top, 0px) + 0.75rem)"
        role="presentation"
        onkeydown={(e) => e.key === 'Escape' && (sideOpen = false)}
      >
        <button
          type="button"
          class="tap mb-3 flex items-center gap-3 rounded-lg px-[15px] py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
          aria-label={sideOpen ? tr('Close menu') : tr('Open menu')}
          aria-expanded={sideOpen}
          onclick={() => (sideOpen = !sideOpen)}
        >
          <Icon name={sideOpen ? 'panelLeft' : 'menu'} cls="w-[18px] h-[18px] shrink-0" />
          <span class="transition-opacity duration-150 {sideOpen ? 'opacity-100' : 'opacity-0'}">{tr('Close')}</span>
        </button>
        <SideNav page={page} counts={counts} order={navItems} onReorder={reorderNav} rail expanded={sideExpanded} onNavigate={() => (sideOpen = false)} onQuickAdd={() => ((sideOpen = false), (quickOpen = true))} {onFeedback} feedbackDot={feedbackDot()} />
      </div>
    </aside>
  {/if}

  <div class="flex-1 min-w-0 flex flex-col">
    {#if navMode === 'sidebar'}
      <!-- Phone top bar: slim, and it slides away while scrolling down. -->
      <div
        class="md:hidden sticky top-0 z-30 flex items-center gap-2 border-b border-zinc-800/60 bg-zinc-950/90 px-2 pb-1 backdrop-blur transition-transform duration-200 {barHidden ? '-translate-y-full' : ''}"
        style="padding-top: calc(env(safe-area-inset-top, 0px) + 0.25rem)"
      >
        <button
          type="button"
          aria-label={tr('Open menu')}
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
        : 'px-3 pb-[calc(env(safe-area-inset-bottom,0px)_+_5rem)] pt-[calc(env(safe-area-inset-top,0px)_+_2.25rem)] sm:px-4 md:px-5 md:py-5'} md:pt-[calc(env(safe-area-inset-top,0px)_+_1.25rem)] md:pb-[calc(env(safe-area-inset-bottom,0px)_+_1.25rem)]"
    >
      {#key `${page}:${day}`}
        <PageComponent />
      {/key}
    </main>

    {#if navMode === 'bottom'}
      <nav
        class="md:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 border-t border-zinc-800/70 bg-zinc-950/90 backdrop-blur-xl"
        style="padding-bottom: env(safe-area-inset-bottom, 0px)"
        aria-label={tr('Pages')}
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
          data-tour="more"
        >
          <span class="relative">
            <Icon name="grid" cls="w-6 h-6" />
            {#if moreItems.some((i) => counts[i.id] > 0)}
              <span class="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-rose-500"></span>
            {:else if feedbackDot()}
              <span class="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-blue-500" aria-label={tr('New: Feedback')}></span>
            {/if}
          </span>
          {tr('More')}
        </button>
      </nav>

      {#if moreOpen}
        <div class="md:hidden fixed inset-0 z-20" role="presentation" onclick={() => (moreOpen = false)}>
          <div class="absolute inset-0 bg-black/50"></div>
          <div
            class="absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-zinc-800 bg-zinc-900 px-4 pt-2 shadow-2xl"
            style="padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 4.75rem)"
            role="dialog"
            aria-label={tr('More pages')}
            tabindex="-1"
            onclick={(e) => e.stopPropagation()}
            onkeydown={(e) => e.key === 'Escape' && (moreOpen = false)}
          >
            <div class="mx-auto mb-3 h-1 w-9 rounded-full bg-zinc-700"></div>
            {#if editingTabs}
              <div class="mb-2 flex items-center">
                <h2 class="flex-1 text-[15px] font-semibold text-zinc-100">{tr('Edit tabs')}</h2>
                <button type="button" class="rounded-lg px-2 py-1 text-[14px] font-medium text-indigo-300" onclick={() => (editingTabs = false)}>{tr('Done')}</button>
              </div>
              <p class="mb-3 text-xs text-zinc-500">{tr('The first {TAB_COUNT} pages appear in the tab bar.', { TAB_COUNT })}</p>
              <ul class="overflow-hidden rounded-xl bg-zinc-800/50">
                {#each navItems as item, i (item.id)}
                  {#if i === TAB_COUNT}
                    <li class="bg-zinc-950/40 px-3 py-1.5 text-[11px] font-medium text-zinc-500">{tr('In More')}</li>
                  {/if}
                  <li class="flex items-center gap-3 border-b border-zinc-800/70 px-3 py-2 last:border-b-0">
                    <Icon name={item.icon} cls="w-5 h-5 text-zinc-400" />
                    <span class="flex-1 text-[14px] text-zinc-200">{item.label}</span>
                    <button type="button" class="rounded-lg p-1.5 text-zinc-400 disabled:opacity-25" aria-label={tr('Move {label} up', { label: item.label })} disabled={i === 0} onclick={() => moveNav(item.id, -1)}>
                      <Icon name="chevronUp" cls="w-5 h-5" />
                    </button>
                    <button type="button" class="rounded-lg p-1.5 text-zinc-400 disabled:opacity-25" aria-label={tr('Move {label} down', { label: item.label })} disabled={i === navItems.length - 1} onclick={() => moveNav(item.id, 1)}>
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
                  {tr('Settings')}
                </a>
              </div>
              <div class="mt-3 overflow-hidden rounded-xl bg-zinc-800/50">
                <button type="button" class="flex w-full items-center gap-3 border-b border-zinc-800/70 px-3 py-2.5 text-left text-[14px] text-zinc-200" onclick={() => ((moreOpen = false), (quickOpen = true))}>
                  <Icon name="plus" cls="w-5 h-5 text-zinc-400" /><span class="flex-1">{tr('Quick add task')}</span>
                </button>
                {#if feedback.enabled}
                  <button type="button" class="flex w-full items-center gap-3 border-b border-zinc-800/70 px-3 py-2.5 text-left text-[14px] text-zinc-200" onclick={() => ((moreOpen = false), openFeedback())}>
                    <Icon name="message" cls="w-5 h-5 text-zinc-400" /><span class="flex-1">{tr('Send feedback')}</span>
                    {#if feedbackDot()}<span class="h-2 w-2 rounded-full bg-blue-500" aria-label={tr('New')}></span>{/if}
                  </button>
                {/if}
                <button type="button" class="flex w-full items-center gap-3 border-b border-zinc-800/70 px-3 py-2.5 text-left text-[14px] text-zinc-200" onclick={() => (editingTabs = true)}>
                  <Icon name="edit" cls="w-5 h-5 text-zinc-400" /><span class="flex-1">{tr('Edit tabs')}</span><Icon name="chevronRight" cls="w-4 h-4 text-zinc-600" />
                </button>
                <button type="button" class="flex w-full items-center gap-3 px-3 py-2.5 text-left text-[14px] text-zinc-200" onclick={toggleNavMode}>
                  <Icon name="panelLeft" cls="w-5 h-5 text-zinc-400" /><span class="flex-1">{tr('Use side menu instead')}</span>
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
      ? (queued ? tr('Online — syncing now ({queued})', { queued }) : tr('Online — connected to Daydeck'))
      : (queued ? tr('Offline — saved here, syncs when you’re back online ({queued})', { queued }) : tr('Offline — no connection to Daydeck'))}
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
          onQuickAdd={() => ((drawerOpen = false), (quickOpen = true))}
          {onFeedback} feedbackDot={feedbackDot()}
          order={navItems}
          onReorder={reorderNav}
        />
      </aside>
    </div>
  {/if}
</div>

<QuickAdd bind:open={quickOpen} onclosed={refresh} />
<FeedbackDialog />
<svelte:window onkeydown={onGlobalKey} />
<ShortcutsHelp bind:open={helpOpen} {page} pageLabel={Current.label} />
{#if tour.open}<Tour {page} />{/if}
<!-- A running Quests timer, on every page but Quests (its own bar) and Today (the Now card). -->
{#if isEnabled('quests') && page !== 'quests' && page !== 'today'}<TimerPill />{/if}
<!-- Sunday 16:00 "How did your week go?", and the next time Daydeck opens if Review wasn't opened. -->
{#if isEnabled('quests')}<ReviewNudge />{/if}
