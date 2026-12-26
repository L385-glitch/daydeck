<script>
  import { onMount } from 'svelte';
  import Shell from './pages/Shell.svelte';
  import Welcome from './pages/Welcome.svelte';
  import MenuPanel from './pages/MenuPanel.svelte';
  import DialogHost from './components/DialogHost.svelte';
  import ToastHost from './components/ToastHost.svelte';
  import { moduleState, loadModules } from './modules/state.svelte.js';
  import { lang } from './i18n/index.js';
  import { desktop } from './lib/desktop.js';
  import { hasDraft, onRefresh } from './lib/refresh.js';

  // "#/calendar?date=2026-11-16&view=day" → "calendar"
  const readHash = () => (window.location.hash || '#/today').replace(/^#\//, '').split(/[/?]/)[0] || 'today';
  let page = $state(readHash());
  const onChange = () => (page = readHash());

  onMount(() => {
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  });

  // Which sections are on. With a cached answer the app renders right away;
  // on the very first visit it waits for the (fast, local) server reply.
  loadModules();
  // Sections or the language were changed on another device. A new language
  // rebuilds the page, so that waits while a form is half filled in.
  $effect(() => onRefresh(() => loadModules({ language: !hasDraft() })));
  desktop?.setLanguage?.(lang); // the desktop app's menus and dialogs follow
  const ready = $derived(moduleState.loaded || moduleState.list !== null);
</script>

{#if ready}
  {#if page === 'panel'}
    <!-- the desktop app's menu-bar panel: no sidebar, just today's tasks -->
    <MenuPanel />
  {:else if moduleState.setupDone}
    <Shell page={page} />
  {:else}
    <Welcome />
  {/if}
{/if}

<DialogHost />
<ToastHost />
