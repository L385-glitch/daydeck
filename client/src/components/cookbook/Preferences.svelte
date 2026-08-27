<script>
  import Icon from '../Icon.svelte';
  import PrefsFields from './PrefsFields.svelte';
  import { api } from '../../lib/api.js';

  let { prefs, meta, targets, onClose, onSaved, onReset } = $props();

  let draft = $state(JSON.parse(JSON.stringify(prefs)));
  let saving = $state(false);
  let error = $state('');

  function confirmReset() {
    if (
      confirm(
        'Start over? Your saved preferences will be cleared and the setup wizard will appear again. Your recipes and likes are kept.',
      )
    ) {
      onReset();
    }
  }

  async function save() {
    saving = true;
    error = '';
    try {
      const res = await api.patch('/api/cookbook/prefs', draft);
      onSaved(res.prefs, res.targets);
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }
</script>

<div class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm overflow-y-auto" onclick={onClose}>
  <div
    class="card w-full max-w-2xl mx-auto my-8 p-5 sm:p-6"
    role="dialog"
    aria-label="Cookbook preferences"
    onclick={(e) => e.stopPropagation()}
  >
    <div class="flex items-center justify-between mb-4">
      <h2 class="text-base font-semibold text-zinc-100">Cookbook preferences</h2>
      <button class="btn px-2 -my-1" aria-label="Close" onclick={onClose}>
        <Icon name="x" cls="w-4 h-4" />
      </button>
    </div>

    {#if targets?.kcal}
      <p class="mb-4 text-xs text-zinc-500 -mt-2">
        Current targets: <span class="text-zinc-300">{targets.kcal} kcal</span> ·
        <span class="text-zinc-300">{targets.protein} g protein</span>
        <span class="text-zinc-600"> ({targets.source})</span>
      </p>
    {/if}

    <PrefsFields prefs={draft} {meta} />

    {#if error}
      <p class="mt-3 text-sm text-rose-400">{error}</p>
    {/if}

    <div class="mt-6 flex items-center justify-between gap-2">
      <button class="btn btn-danger text-xs" onclick={confirmReset}>Start over</button>
      <div class="flex gap-2">
        <button class="btn" onclick={onClose}>Cancel</button>
        <button class="btn btn-primary" disabled={saving} onclick={save}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  </div>
</div>
