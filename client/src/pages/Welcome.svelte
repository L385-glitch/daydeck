<script>
  // First-launch screen, shown once on new installs only (existing installs
  // are marked as set up by the server):
  //   1. pick the optional sections (saved right away),
  //   2. optional extras: city for the weather, add a calendar.
  import Icon from '../components/Icon.svelte';
  import WeatherLocation from '../components/WeatherLocation.svelte';
  import { CORE_MODULES, OPTIONAL_MODULES } from '../modules/index.js';
  import { isEnabled, saveModules } from '../modules/state.svelte.js';

  let picked = $state(new Set(OPTIONAL_MODULES.filter((m) => isEnabled(m.id)).map((m) => m.id)));
  let saving = $state(false);
  let error = $state('');
  let step = $state(1);

  function toggle(id) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    picked = next;
  }

  const chosenIds = () => [...CORE_MODULES.map((m) => m.id), ...picked];

  async function next() {
    saving = true;
    error = '';
    try {
      await saveModules(chosenIds());
      step = 2;
    } catch (e) {
      error = `Couldn't save: ${e.message}`;
    } finally {
      saving = false;
    }
  }

  // Marks setup as done; the app (Shell) takes over. `hash` = where to land.
  async function finish(hash = '#/today') {
    saving = true;
    error = '';
    try {
      if (window.location.hash !== hash) history.replaceState(null, '', hash);
      await saveModules(chosenIds(), { setupDone: true });
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) {
      error = `Couldn't save: ${e.message}`;
      saving = false;
    }
  }
</script>

<div class="min-h-screen flex items-center justify-center px-4 py-10" style="padding-top: max(2.5rem, env(safe-area-inset-top, 0px))">
  <div class="w-full max-w-xl">
    <div class="flex items-center gap-3">
      <img src="/logo.svg" alt="" class="w-10 h-10" />
      <h1 class="text-2xl font-semibold text-zinc-100">Welcome to Daydeck</h1>
    </div>
    {#if step === 1}
    <p class="mt-3 text-sm text-zinc-400 leading-6">
      Pick the sections you want. You can change this any time in Settings, and switching a section off never
      deletes anything.
    </p>

    <div class="card mt-6 p-4">
      <h2 class="text-xs font-semibold uppercase tracking-wide text-zinc-500">Always included</h2>
      <div class="mt-2 flex flex-wrap gap-2">
        {#each CORE_MODULES as m (m.id)}
          <span class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-zinc-300 ring-1 ring-zinc-800">
            <Icon name={m.nav.icon} cls="w-4 h-4 text-indigo-400" />
            {m.nav.label}
          </span>
        {/each}
      </div>

      <h2 class="mt-5 text-xs font-semibold uppercase tracking-wide text-zinc-500">Optional</h2>
      <div class="mt-2 grid gap-2">
        {#each OPTIONAL_MODULES as m (m.id)}
          {@const on = picked.has(m.id)}
          <button
            type="button"
            class="flex items-start gap-3 rounded-lg px-3 py-3 text-left ring-1 transition-colors cursor-pointer {on
              ? 'bg-indigo-500/10 ring-indigo-500/40'
              : 'ring-zinc-800 hover:ring-zinc-700'}"
            aria-pressed={on}
            onclick={() => toggle(m.id)}
          >
            <Icon name={m.nav.icon} cls="mt-0.5 w-5 h-5 shrink-0 {on ? 'text-indigo-400' : 'text-zinc-500'}" />
            <span class="flex-1">
              <span class="block text-sm text-zinc-200">{m.nav.label}</span>
              <span class="block text-xs text-zinc-500">{m.description}</span>
            </span>
            <Icon name={on ? 'check' : 'plus'} cls="mt-0.5 w-5 h-5 shrink-0 {on ? 'text-emerald-400' : 'text-zinc-500'}" />
          </button>
        {/each}
      </div>
    </div>

    <div class="mt-6 flex justify-end">
      <button type="button" class="btn btn-primary px-5" onclick={next} disabled={saving}>
        {saving ? 'Saving…' : 'Continue'}
      </button>
    </div>
    {:else}
    <p class="mt-3 text-sm text-zinc-400 leading-6">
      Two optional extras — both can be done later in Settings and on the Calendar page.
    </p>

    <div class="card mt-6 p-4">
      <h2 class="flex items-center gap-2 text-sm font-semibold text-zinc-200">
        <Icon name="sun" cls="w-4 h-4 text-amber-400" /> Set your city for the weather
      </h2>
      <p class="mt-1 text-xs text-zinc-500">A daily forecast on the Today page and in the calendar.</p>
      <div class="mt-3"><WeatherLocation /></div>
    </div>

    <div class="card mt-4 p-4 flex items-center justify-between gap-3">
      <div>
        <h2 class="flex items-center gap-2 text-sm font-semibold text-zinc-200">
          <Icon name="calendar" cls="w-4 h-4 text-indigo-400" /> Add your calendar
        </h2>
        <p class="mt-1 text-xs text-zinc-500">Subscribe to calendar feeds (e.g. Google, iCloud) or connect a CalDAV account.</p>
      </div>
      <button type="button" class="btn btn-ghost shrink-0 ring-1 ring-zinc-700 text-xs" onclick={() => finish('#/calendar?accounts=1')} disabled={saving}>
        Add calendar
      </button>
    </div>

    <div class="mt-6 flex items-center justify-between">
      <button type="button" class="btn btn-ghost text-xs" onclick={() => (step = 1)} disabled={saving}>← Back</button>
      <button type="button" class="btn btn-primary px-5" onclick={() => finish()} disabled={saving}>
        {saving ? 'Saving…' : 'Get started'}
      </button>
    </div>
    {/if}

    {#if error}
      <p class="mt-3 text-sm text-rose-400">{error}</p>
    {/if}
  </div>
</div>
