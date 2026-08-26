<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { todayIso } from '../lib/util.js';
  import Today from '../pages/Today.svelte';
  import Calendar from '../pages/Calendar.svelte';
  import Tasks from '../pages/Tasks.svelte';
  import Routines from '../pages/Routines.svelte';
  import Shopping from '../pages/Shopping.svelte';
  import Study from '../pages/Study.svelte';
  import Projects from '../pages/Projects.svelte';
  import Notes from '../pages/Notes.svelte';
  import Settings from '../pages/Settings.svelte';

  let { page } = $props();

  const NAV = [
    { id: 'today', label: 'Today', icon: 'today' },
    { id: 'calendar', label: 'Calendar', icon: 'calendar' },
    { id: 'tasks', label: 'Tasks', icon: 'tasks' },
    { id: 'routines', label: 'Routines', icon: 'routines' },
    { id: 'shopping', label: 'Shopping', icon: 'shopping' },
    { id: 'study', label: 'Study', icon: 'study' },
    { id: 'projects', label: 'Projects', icon: 'projects' },
    { id: 'notes', label: 'Notes', icon: 'notes' },
  ];

  let counts = $state({ tasks: 0, shopping: 0, routines: 0 });
  let theme = $state(localStorage.getItem('daydeck-theme') === 'light' ? 'light' : 'dark');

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
      const [tasks, shop, routines] = await Promise.all([
        api.get('/api/tasks'),
        api.get('/api/shopping'),
        api.get(`/api/routines/due?date=${todayIso()}`),
      ]);
      counts = {
        tasks: tasks.length,
        shopping: shop.filter((i) => !i.done).length,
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
</script>

<div class="min-h-screen flex">
  <aside class="hidden md:flex w-56 shrink-0 flex-col border-r border-zinc-800/60 bg-zinc-950/60 p-4 sticky top-0 h-screen">
    <a href="#/today" class="flex items-center gap-2.5 px-2 mb-8">
      <div class="w-9 h-9 rounded-xl bg-indigo-500/20 ring-1 ring-indigo-500/40 grid place-items-center text-indigo-400 font-bold">D</div>
      <span class="font-semibold text-zinc-100 tracking-tight">Daydeck</span>
    </a>

    <nav class="flex flex-col gap-0.5 flex-1">
      {#each NAV as item}
        <a
          href="#/{item.id}"
          class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors {page === item.id
            ? 'bg-zinc-800/70 text-zinc-100'
            : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}"
        >
          <Icon name={item.icon} cls="w-[18px] h-[18px]" />
          <span class="flex-1">{item.label}</span>
          {#if counts[item.id] > 0}
            <span class="text-[11px] rounded-full bg-zinc-800 px-1.5 py-0.5 text-zinc-400">{counts[item.id]}</span>
          {/if}
        </a>
      {/each}
    </nav>

    <div class="flex flex-col gap-0.5 border-t border-zinc-800/60 pt-3 mt-3">
      <button
        type="button"
        onclick={toggleTheme}
        class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
      >
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} cls="w-[18px] h-[18px]" />
        {theme === 'dark' ? 'Light mode' : 'Dark mode'}
      </button>
      <a
        href="#/settings"
        class="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
      >
        <Icon name="gear" cls="w-[18px] h-[18px]" />
        Settings
      </a>
    </div>
  </aside>

  <div class="flex-1 min-w-0 flex flex-col">
    <main class="flex-1 p-4 pb-24 pt-[calc(env(safe-area-inset-top,0px)_+_1rem)] md:p-8 max-w-6xl w-full mx-auto">
      {#key page}
        {#if page === 'today'}
          <Today />
        {:else if page === 'calendar'}
          <Calendar />
        {:else if page === 'tasks'}
          <Tasks />
        {:else if page === 'routines'}
          <Routines />
        {:else if page === 'shopping'}
          <Shopping />
        {:else if page === 'study'}
          <Study />
        {:else if page === 'projects'}
          <Projects />
        {:else if page === 'notes'}
          <Notes />
        {:else if page === 'settings'}
          <Settings />
        {:else}
          <Today />
        {/if}
      {/key}
    </main>

    <nav
      class="md:hidden fixed bottom-0 inset-x-0 z-20 flex items-center gap-1 overflow-x-auto border-t border-zinc-800/60 bg-zinc-950/90 backdrop-blur px-2 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      style="padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 0.5rem)"
    >
      <a href="#/today" class="shrink-0 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium {page === 'today' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}">
        <Icon name="today" cls="w-4 h-4" />Today
      </a>
      {#each NAV.filter((n) => n.id !== 'today') as item}
        <a
          href="#/{item.id}"
          class="shrink-0 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium {page === item.id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}"
        >
          <Icon name={item.icon} cls="w-4 h-4" />{item.label}
        </a>
      {/each}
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
  </div>
</div>
