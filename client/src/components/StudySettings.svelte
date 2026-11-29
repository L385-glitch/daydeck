<script>
  // Study settings: how the program counts. Program name, total credits, term
  // system, grading scale, credit unit and default credits per course; plus
  // re-applying the template the program came from.
  import Icon from './Icon.svelte';
  import { api } from '../lib/api.js';

  let { open = $bindable(false), onsaved = () => {}, level = null, onChangeSetup = () => {} } = $props();

  const LEVEL_NAMES = { track: 'Just tracking courses', degree: 'Degree set up', plan: 'Study plan imported' };

  // Download the program (+ its plan courses) as a JSON file to share.
  async function exportFile() {
    msg = null;
    try {
      const res = await fetch('/api/study/program/export');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'study-program.daydeck.json';
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      msg = { text: `Export failed: ${e.message}`, error: true };
    }
  }

  let data = $state(null); // GET /api/study/program
  let form = $state({ program: '', ectsRequired: 180, terms: 'hs-fs', grading: 'ch', creditUnit: 'ECTS', defaultCredits: 3 });
  let saving = $state(false);
  let msg = $state(null); // { text, error }

  $effect(() => {
    if (open) load();
  });

  async function load() {
    msg = null;
    try {
      data = await api.get('/api/study/program');
      const p = data.program;
      const s = data.scheme;
      form = {
        program: p.program || '',
        ectsRequired: p.ectsRequired ?? 180,
        terms: s.terms.id,
        grading: s.grading.id,
        creditUnit: s.creditUnit,
        defaultCredits: s.defaultCredits,
      };
    } catch (e) {
      msg = { text: e.message, error: true };
    }
  }

  async function save() {
    saving = true;
    msg = null;
    try {
      await api.patch('/api/study/program', {
        program: form.program,
        ectsRequired: Number(form.ectsRequired),
        terms: form.terms,
        grading: form.grading,
        creditUnit: form.creditUnit,
        defaultCredits: Number(form.defaultCredits),
      });
      msg = { text: 'Saved.' };
      onsaved();
    } catch (e) {
      msg = { text: e.message, error: true };
    } finally {
      saving = false;
    }
  }

  const template = $derived(data?.templates?.find((t) => t.id === data?.program?.template) || null);

  async function reapply() {
    if (!template) return;
    if (!confirm(`Re-apply "${template.title}"? Missing plan courses are added and plan colors, offers and credits are reset to the template. Your own courses, grades and planner stay.`)) return;
    saving = true;
    msg = null;
    try {
      const r = await api.post('/api/study/program/apply-template', { template: template.id });
      msg = { text: `Template applied: ${r.added} course(s) added, ${r.fixed} updated.` };
      await load();
      onsaved();
    } catch (e) {
      msg = { text: e.message, error: true };
    } finally {
      saving = false;
    }
  }
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-label="Study settings"
    tabindex="-1"
    onclick={(e) => e.target === e.currentTarget && (open = false)}
    onkeydown={(e) => e.key === 'Escape' && (open = false)}
  >
    <div class="max-h-[92vh] w-full space-y-4 overflow-y-auto rounded-t-2xl bg-zinc-900 p-5 shadow-2xl ring-1 ring-zinc-800 sm:max-w-md sm:rounded-2xl">
      <div class="flex items-center justify-between">
        <h2 class="text-[15px] font-semibold text-zinc-100">Study settings</h2>
        <button class="btn btn-ghost -mr-2 !p-1.5" onclick={() => (open = false)} aria-label="Close"><Icon name="x" cls="w-4 h-4" /></button>
      </div>

      {#if data}
        <form class="space-y-3" onsubmit={(e) => { e.preventDefault(); save(); }}>
          <label class="block space-y-1 text-[12px] text-zinc-400">
            Program
            <input class="input w-full" bind:value={form.program} required maxlength="120" />
          </label>
          <div class="grid grid-cols-2 gap-3">
            <label class="block space-y-1 text-[12px] text-zinc-400">
              Total credits
              <input class="input w-full" type="number" min="1" max="1000" bind:value={form.ectsRequired} required />
            </label>
            <label class="block space-y-1 text-[12px] text-zinc-400">
              Default credits per course
              <input class="input w-full" type="number" min="0.5" max="60" step="0.5" bind:value={form.defaultCredits} required />
            </label>
          </div>
          <label class="block space-y-1 text-[12px] text-zinc-400">
            Credit unit
            <input class="input w-full" bind:value={form.creditUnit} placeholder="ECTS, CP, credits" required maxlength="20" />
          </label>
          <label class="block space-y-1 text-[12px] text-zinc-400">
            Terms
            <select class="input w-full" bind:value={form.terms}>
              {#each data.termSystems as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
            </select>
          </label>
          <label class="block space-y-1 text-[12px] text-zinc-400">
            Grading scale
            <select class="input w-full" bind:value={form.grading}>
              {#each data.gradingScales as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
            </select>
          </label>
          <p class="text-[11px] leading-4 text-zinc-500">
            The term system decides which term a date belongs to (e.g. when courses are imported from your calendar).
            Existing term labels and grades are kept as they are.
          </p>
          <button class="btn btn-primary !py-1.5 text-xs" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </form>

        <section class="space-y-2 border-t border-zinc-800 pt-4">
          <h3 class="text-[13px] font-semibold text-zinc-200">Setup</h3>
          <p class="text-xs text-zinc-500">{LEVEL_NAMES[level] || 'Not set up'}. Changing it never deletes courses, grades or plans.</p>
          <div class="flex flex-wrap gap-2">
            <button class="btn btn-ghost !py-1.5 text-xs ring-1 ring-zinc-700" onclick={onChangeSetup}>Change setup</button>
            <button class="btn btn-ghost !py-1.5 text-xs ring-1 ring-zinc-700" onclick={exportFile}>Export program file</button>
          </div>
        </section>

        {#if template}
          <section class="space-y-2 border-t border-zinc-800 pt-4">
            <h3 class="text-[13px] font-semibold text-zinc-200">Template</h3>
            <p class="text-xs text-zinc-500">This program was set up from <span class="text-zinc-300">{template.title}</span>.</p>
            <button class="btn btn-ghost !py-1.5 text-xs ring-1 ring-zinc-700" onclick={reapply} disabled={saving}>Re-apply template</button>
          </section>
        {/if}
      {:else if !msg}
        <p class="text-sm text-zinc-500">Loading…</p>
      {/if}

      {#if msg}<p class="text-xs {msg.error ? 'text-rose-400' : 'text-emerald-400'}" role="status">{msg.text}</p>{/if}
    </div>
  </div>
{/if}
