<script>
  import PrefsFields from './PrefsFields.svelte';
  import { api } from '../../lib/api.js';

  let { prefs, meta, onDone } = $props();

  const STEPS = [
    { id: 'body', title: 'Your goals', sub: 'So we can tune portion targets' },
    { id: 'meals', title: 'Your meals', sub: 'What a typical day looks like' },
    { id: 'restrictions', title: 'Restrictions', sub: 'Allergies and hard no-gos' },
    { id: 'tastes', title: 'Your tastes', sub: 'What makes suggestions great' },
  ];

  let step = $state(0);
  let saving = $state(false);
  let error = $state('');

  async function finish() {
    saving = true;
    error = '';
    try {
      await api.patch('/api/cookbook/prefs', { ...prefs, onboarded: true });
      onDone();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }
</script>

<div class="max-w-xl mx-auto">
  <header class="mb-6 text-center">
    <div class="text-4xl mb-2">📖</div>
    <h1 class="text-xl font-semibold text-zinc-100">Set up your cookbook</h1>
    <p class="mt-1 text-sm text-zinc-500">Two minutes now — better suggestions every day.</p>
  </header>

  <div class="flex items-center justify-center gap-2 mb-6">
    {#each STEPS as s, i (s.id)}
      <div
        class="h-1.5 rounded-full transition-all {i === step ? 'w-8 bg-emerald-500' : i < step ? 'w-4 bg-emerald-500/50' : 'w-4 bg-zinc-800'}"
      ></div>
    {/each}
  </div>

  <div class="card p-5 sm:p-6">
    <h2 class="text-base font-semibold text-zinc-100">{STEPS[step].title}</h2>
    <p class="text-xs text-zinc-500 mb-4">{STEPS[step].sub}</p>

    <PrefsFields {prefs} {meta} section={STEPS[step].id} />

    {#if error}
      <p class="mt-3 text-sm text-rose-400">{error}</p>
    {/if}

    <div class="mt-6 flex items-center justify-between">
      <button
        type="button"
        class="btn"
        disabled={step === 0}
        class:invisible={step === 0}
        onclick={() => (step -= 1)}
      >
        Back
      </button>
      {#if step < STEPS.length - 1}
        <button type="button" class="btn btn-primary" onclick={() => (step += 1)}>Next</button>
      {:else}
        <button type="button" class="btn btn-primary" disabled={saving} onclick={finish}>
          {saving ? 'Saving…' : 'Get my suggestions'}
        </button>
      {/if}
    </div>
  </div>
</div>
