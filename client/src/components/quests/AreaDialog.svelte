<script>
  // Edit an area: its name, what you're aiming for, its place among the areas,
  // and whether quests from courses and exams land here. Areas are made in the
  // quest form (type a new name). Deleting one keeps its quests.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { areas } from '../../lib/areas.svelte.js';

  let { open = $bindable(false), area = null, onsaved = () => {} } = $props();

  let form = $state({ title: '', icon: '', vision: '', study: false });
  let error = $state('');
  let saving = $state(false);
  $effect(() => {
    if (!open || !area) return;
    error = '';
    form = { title: area.title, icon: area.icon || '', vision: area.vision || '', study: area.kind === 'study' };
  });

  const at = $derived(areas.list.findIndex((a) => a.id === area?.id));

  async function save(e) {
    e?.preventDefault();
    if (!form.title.trim()) return (error = tr('Give the area a name.'));
    saving = true;
    error = '';
    try {
      const kind = form.study ? 'study' : area.kind === 'study' ? null : area.kind;
      await api.patch(`/api/quests/areas/${area.id}`, { title: form.title, icon: form.icon, vision: form.vision, kind });
      open = false;
      onsaved();
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }

  async function move(delta) {
    const ids = areas.list.map((a) => a.id);
    [ids[at], ids[at + delta]] = [ids[at + delta], ids[at]];
    try {
      areas.list = (await api.put('/api/quests/areas/order', { ids })).areas;
    } catch (err) {
      error = err.message;
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: tr('Delete the area “{title}”?', { title: area.title }),
      message: tr('Its quests stay. They just aren’t in an area any more.'),
      confirmLabel: tr('Delete area'),
      danger: true,
    });
    if (!ok) return;
    await api.del(`/api/quests/areas/${area.id}`);
    open = false;
    onsaved();
  }
</script>

<Modal bind:open title={tr('Edit area')} size="sm">
  <form class="flex flex-col gap-4" onsubmit={save}>
    <div class="flex gap-2">
      <input class="input flex-1" bind:value={form.title} aria-label={tr('Name')} data-autofocus />
      <input class="input w-14 text-center" maxlength="4" placeholder="🌱" bind:value={form.icon} aria-label={tr('Icon (an emoji, optional)')} title={tr('Icon (an emoji, optional)')} />
    </div>
    <label class="text-xs text-zinc-400">{tr('What are you aiming for? (optional)')}
      <input class="input mt-1 w-full" placeholder={tr('e.g. Finish the bachelor with a 5.0')} bind:value={form.vision} />
    </label>
    <label class="flex cursor-pointer items-start gap-2.5 text-sm text-zinc-300">
      <input type="checkbox" class="mt-0.5 accent-indigo-500" bind:checked={form.study} />
      <span>{tr('For studying')}<span class="block text-xs text-zinc-500">{tr('Quests made from exams and courses land here.')}</span></span>
    </label>
    {#if areas.list.length > 1}
      <div class="flex items-center gap-2 text-sm text-zinc-300">
        <span class="flex-1">{tr('Position {n} of {n2}', { n: at + 1, n2: areas.list.length })}</span>
        <button type="button" class="btn btn-line !px-2.5 text-xs" disabled={at <= 0} onclick={() => move(-1)}><Icon name="chevronUp" cls="w-3.5 h-3.5" /> {tr('Up')}</button>
        <button type="button" class="btn btn-line !px-2.5 text-xs" disabled={at === areas.list.length - 1} onclick={() => move(1)}><Icon name="chevronDown" cls="w-3.5 h-3.5" /> {tr('Down')}</button>
      </div>
    {/if}
    {#if error}<p class="text-sm text-rose-400" role="alert">{error}</p>{/if}
    <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
  </form>
  {#snippet footer()}
    <button type="button" class="btn btn-danger mr-auto text-sm" onclick={remove}>{tr('Delete')}</button>
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>{tr('Cancel')}</button>
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving}>{saving ? tr('Saving…') : tr('Save')}</button>
  {/snippet}
</Modal>
