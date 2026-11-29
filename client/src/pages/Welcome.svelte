<script>
  // First-launch screen: pick the optional sections. Shown once, on new
  // installs only (existing installs are marked as set up by the server).
  import Icon from '../components/Icon.svelte';
  import { CORE_MODULES, OPTIONAL_MODULES } from '../modules/index.js';
  import { isEnabled, saveModules } from '../modules/state.svelte.js';

  let picked = $state(new Set(OPTIONAL_MODULES.filter((m) => isEnabled(m.id)).map((m) => m.id)));
  let saving = $state(false);
  let error = $state('');

  function toggle(id) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    picked = next;
  }

  async function start() {
    saving = true;
    error = '';
    try {
      await saveModules([...CORE_MODULES.map((m) => m.id), ...picked], { setupDone: true });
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

    {#if error}
      <p class="mt-3 text-sm text-rose-400">{error}</p>
    {/if}
    <div class="mt-6 flex justify-end">
      <button type="button" class="btn btn-primary px-5" onclick={start} disabled={saving}>
        {saving ? 'Saving…' : 'Get started'}
      </button>
    </div>
  </div>
</div>
