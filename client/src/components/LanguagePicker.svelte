<script>
  // English / Deutsch, in Settings and on the first-launch screen. Saved on the
  // server (all devices and the notifications follow); the page then reloads.
  import { LANGUAGES, lang } from '../i18n/index.js';
  import { saveLanguage } from '../modules/state.svelte.js';
  import { toast } from '../lib/toast.svelte.js';

  let saving = $state(false);
  async function pick(id) {
    if (saving || id === lang) return;
    saving = true;
    try {
      await saveLanguage(id);
    } catch (e) {
      toast({ text: e.message, error: true });
    } finally {
      saving = false;
    }
  }
</script>

<div class="inline-flex rounded-lg bg-zinc-900 p-0.5 ring-1 ring-zinc-800" role="group" aria-label="Language / Sprache">
  {#each LANGUAGES as l (l.id)}
    <button type="button" lang={l.id} aria-pressed={lang === l.id} disabled={saving} class="rounded-md px-3 py-1.5 text-[13px] {lang === l.id ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'}" onclick={() => pick(l.id)}>{l.label}</button>
  {/each}
</div>
