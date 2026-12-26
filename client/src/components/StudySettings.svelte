<script>
  import { tr } from '../i18n/index.js';
  import { confirmDialog, promptDialog } from '../lib/dialog.svelte.js';
  // Study settings: how the program counts. Program name, total credits, term
  // system, grading scale, credit unit and default credits per course; plus
  // re-applying the template the program came from.
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import { api } from '../lib/api.js';
  import { send } from '../lib/net.js';

  let { open = $bindable(false), onsaved = () => {}, level = null, onChangeSetup = () => {} } = $props();

  const LEVEL_NAMES = { track: tr('Just tracking courses'), degree: tr('Degree set up'), plan: tr('Study plan imported') };

  // Download the program (+ its plan courses) as a JSON file to share.
  async function exportFile() {
    msg = null;
    try {
      const res = await send('/api/study/program/export');
      if (!res.ok) throw new Error(tr('HTTP {status}', { status: res.status }));
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'study-program.daydeck.json';
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      msg = { text: tr('Export failed: {message}', { message: e.message }), error: true };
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
      msg = { text: tr('Saved.') };
      onsaved();
    } catch (e) {
      msg = { text: e.message, error: true };
    } finally {
      saving = false;
    }
  }

  async function bringBack(name) {
    msg = null;
    try {
      const r = await api.post('/api/study/courses/bring-back', { name });
      if (r?.deletedCourses) data.deletedCourses = r.deletedCourses;
      msg = { text: tr('“{name}” is back in your courses.', { name }) };
      onsaved();
    } catch (e) {
      msg = { text: e.message, error: true };
    }
  }

  const template = $derived(data?.templates?.find((t) => t.id === data?.program?.template) || null);

  async function reapply() {
    if (!template) return;
    if (!(await confirmDialog({ title: tr('Re-apply the template?'), message: tr('"{title}": missing plan courses are added; plan course names, groups, colors, offers and credits are reset to the template. Nothing is deleted: your own courses, grades and planner stay.', { title: template.title }), confirmLabel: 'Re-apply' }))) return;
    saving = true;
    msg = null;
    try {
      const r = await api.post('/api/study/program/apply-template', { template: template.id });
      msg = { text: tr('Template applied. Courses added: {added}, updated: {fixed}.', { added: r.added, fixed: r.fixed }) };
      await load();
      onsaved();
    } catch (e) {
      msg = { text: e.message, error: true };
    } finally {
      saving = false;
    }
  }
</script>

<Modal bind:open title={tr('Study settings')}>
    <div class="space-y-4">

      {#if data}
        <form class="space-y-3" onsubmit={(e) => { e.preventDefault(); save(); }}>
          <label class="block space-y-1 text-[12px] text-zinc-400">
            {tr('Program')}
            <input class="input w-full" bind:value={form.program} required maxlength="120" />
          </label>
          <div class="grid grid-cols-2 gap-3">
            <label class="block space-y-1 text-[12px] text-zinc-400">
              {tr('Total credits')}
              <input class="input w-full" type="number" min="1" max="1000" bind:value={form.ectsRequired} required />
            </label>
            <label class="block space-y-1 text-[12px] text-zinc-400">
              {tr('Default credits per course')}
              <input class="input w-full" type="number" min="0.5" max="60" step="0.5" bind:value={form.defaultCredits} required />
            </label>
          </div>
          <label class="block space-y-1 text-[12px] text-zinc-400">
            {tr('Credit unit')}
            <input class="input w-full" bind:value={form.creditUnit} placeholder={tr('ECTS, CP, credits')} required maxlength="20" />
          </label>
          <label class="block space-y-1 text-[12px] text-zinc-400">
            {tr('Terms')}
            <select class="input w-full" bind:value={form.terms}>
              {#each data.termSystems as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
            </select>
          </label>
          <label class="block space-y-1 text-[12px] text-zinc-400">
            {tr('Grading scale')}
            <select class="input w-full" bind:value={form.grading}>
              {#each data.gradingScales as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
            </select>
          </label>
          <p class="text-[11px] leading-4 text-zinc-500">
            {tr('The term system decides which term a date belongs to (e.g. when courses are imported from your calendar). Existing term labels and grades are kept as they are.')}
          </p>
          <button class="btn btn-primary !py-1.5 text-xs" disabled={saving}>{saving ? tr('Saving…') : tr('Save')}</button>
        </form>

        <section class="space-y-2 border-t border-zinc-800 pt-4">
          <h3 class="text-[13px] font-semibold text-zinc-200">{tr('Setup')}</h3>
          <p class="text-xs text-zinc-500">{LEVEL_NAMES[level] || tr('Not set up')}. {tr('Changing it never deletes courses, grades or plans.')}</p>
          <div class="flex flex-wrap gap-2">
            <button class="btn btn-ghost !py-1.5 text-xs ring-1 ring-zinc-700" onclick={onChangeSetup}>{tr('Change setup')}</button>
            <button class="btn btn-ghost !py-1.5 text-xs ring-1 ring-zinc-700" onclick={exportFile}>{tr('Export program file')}</button>
          </div>
        </section>

        {#if data.deletedCourses?.length}
          <section class="space-y-2 border-t border-zinc-800 pt-4">
            <h3 class="text-[13px] font-semibold text-zinc-200">{tr('Deleted courses')}</h3>
            <p class="text-xs text-zinc-500">{tr('Still in your timetable, but not imported because you deleted them.')}</p>
            <ul class="space-y-1">
              {#each data.deletedCourses as name (name)}
                <li class="flex items-center gap-2 text-[13px] text-zinc-300">
                  <span class="min-w-0 flex-1 truncate">{name}</span>
                  <button class="btn btn-ghost shrink-0 !py-1 text-xs ring-1 ring-zinc-700" onclick={() => bringBack(name)} aria-label={tr('Bring back {name}', { name })}>{tr('Bring back')}</button>
                </li>
              {/each}
            </ul>
          </section>
        {/if}

        {#if template}
          <section class="space-y-2 border-t border-zinc-800 pt-4">
            <h3 class="text-[13px] font-semibold text-zinc-200">{tr('Template')}</h3>
            <p class="text-xs text-zinc-500">{tr('This program was set up from')} <span class="text-zinc-300">{template.title}</span>.</p>
            <button class="btn btn-ghost !py-1.5 text-xs ring-1 ring-zinc-700" onclick={reapply} disabled={saving}>{tr('Re-apply template')}</button>
          </section>
        {/if}
      {:else if !msg}
        <p class="text-sm text-zinc-500">{tr('Loading…')}</p>
      {/if}

      {#if msg}<p class="text-xs {msg.error ? 'text-rose-400' : 'text-emerald-400'}" role="status">{msg.text}</p>{/if}
    </div>
</Modal>
