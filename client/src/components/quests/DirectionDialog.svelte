<script>
  // Create or edit an area (title, icon, colour, kind, 5-year vision) or a
  // goal (title, area, target date, notes; mark achieved / dropped).
  // Deleting either keeps what's below it — just unlinked.
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { QUEST_COLORS } from '../../lib/quests.svelte.js';
  import { direction, AREA_KINDS } from '../../lib/direction.svelte.js';

  // kind: 'area' | 'goal'; item: the existing one, or defaults for a new one.
  let { open = $bindable(false), kind = 'area', item = null, onsaved = () => {} } = $props();

  const isNew = $derived(!item?.id);
  let form = $state({});
  let error = $state('');
  let saving = $state(false);

  $effect(() => {
    if (!open) return;
    error = '';
    form =
      kind === 'area'
        ? { title: item?.title ?? '', icon: item?.icon ?? '', color: item?.color ?? QUEST_COLORS[direction.areas.length % QUEST_COLORS.length], kind: item?.kind ?? '', vision: item?.vision ?? '' }
        : { title: item?.title ?? '', area_id: item?.area_id ?? '', target_date: item?.target_date ?? '', description: item?.description ?? '' };
  });

  const path = $derived(kind === 'area' ? '/api/quests/areas' : '/api/quests/goals');

  async function save(e) {
    e?.preventDefault();
    if (!form.title.trim()) return (error = kind === 'area' ? 'Give the area a name.' : 'What is the goal?');
    saving = true;
    error = '';
    const body = kind === 'area' ? { ...form, kind: form.kind || null } : { ...form, area_id: form.area_id || null, target_date: form.target_date || null };
    try {
      if (isNew) await api.post(path, body);
      else await api.patch(`${path}/${item.id}`, body);
      open = false;
      onsaved();
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }

  async function setStatus(status) {
    await api.patch(`/api/quests/goals/${item.id}`, { status });
    open = false;
    onsaved();
  }

  async function remove() {
    const ok = await confirmDialog({
      title: `Delete “${item.title}”?`,
      message:
        kind === 'area'
          ? 'Its goals and quests stay — they just won’t be in an area any more.'
          : 'Its quests stay — they just won’t be under a goal any more. To keep it in your history, mark it achieved or dropped instead.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await api.del(`${path}/${item.id}`);
    open = false;
    onsaved();
  }
</script>

<Modal bind:open title={isNew ? (kind === 'area' ? 'New area' : 'New goal') : kind === 'area' ? 'Edit area' : 'Edit goal'} size="sm">
  <form class="flex flex-col gap-3" onsubmit={save}>
    {#if kind === 'area'}
      <div class="flex gap-2">
        <input class="input w-14 text-center" maxlength="4" placeholder="🌱" bind:value={form.icon} aria-label="Icon (an emoji)" title="Icon (an emoji)" />
        <!-- svelte-ignore a11y_autofocus -->
        <input class="input flex-1" placeholder="e.g. Study, Health, Career" bind:value={form.title} aria-label="Name" autofocus />
      </div>
      <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
        {#each QUEST_COLORS as c (c)}
          <button type="button" class="h-7 w-7 rounded-full ring-2 transition-transform {form.color === c ? 'scale-110 ring-zinc-100' : 'ring-transparent hover:scale-105'}" style="background: {c}" role="radio" aria-checked={form.color === c} aria-label={c} onclick={() => (form.color = c)}></button>
        {/each}
      </div>
      <label class="text-xs text-zinc-500">Where do you want to be here in 5 years?
        <textarea class="input mt-1 min-h-20 w-full resize-y" placeholder="In 5 years I…" bind:value={form.vision}></textarea>
      </label>
      <label class="text-xs text-zinc-500">Kind
        <select class="input mt-1 w-full" bind:value={form.kind}>
          {#each AREA_KINDS as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
        </select>
      </label>
    {:else}
      <!-- svelte-ignore a11y_autofocus -->
      <input class="input" placeholder="e.g. Finish the bachelor with a 5.0" bind:value={form.title} aria-label="Goal" autofocus />
      <div class="grid grid-cols-2 gap-2">
        <label class="text-xs text-zinc-500">Area
          <select class="input mt-1 w-full" bind:value={form.area_id}>
            <option value="">No area</option>
            {#each direction.areas as a (a.id)}<option value={a.id}>{a.icon ? `${a.icon} ` : ''}{a.title}</option>{/each}
          </select>
        </label>
        <label class="text-xs text-zinc-500">By (optional)
          <input class="input mt-1 w-full" type="date" bind:value={form.target_date} />
        </label>
      </div>
      <textarea class="input min-h-16 resize-y" placeholder="What does reaching it look like? (optional)" bind:value={form.description} aria-label="Notes"></textarea>
      {#if !isNew}
        <div class="flex flex-wrap gap-2 text-xs">
          {#if item.status === 'active'}
            <button type="button" class="btn btn-ghost !px-2.5 !py-1 text-emerald-300 ring-1 ring-emerald-500/30" onclick={() => setStatus('achieved')}>✓ Achieved</button>
            <button type="button" class="btn btn-ghost !px-2.5 !py-1 text-zinc-400 ring-1 ring-zinc-700" onclick={() => setStatus('dropped')}>Drop it</button>
          {:else}
            <span class="text-zinc-500">{item.status === 'achieved' ? 'Achieved' : 'Dropped'}</span>
            <button type="button" class="btn btn-ghost !px-2.5 !py-1 ring-1 ring-zinc-700" onclick={() => setStatus('active')}>Make it active again</button>
          {/if}
        </div>
      {/if}
    {/if}
    {#if error}<p class="text-sm text-rose-400">{error}</p>{/if}
    <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
  </form>
  {#snippet footer()}
    {#if !isNew}<button type="button" class="btn btn-danger mr-auto text-sm" onclick={remove}>Delete</button>{/if}
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>Cancel</button>
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
  {/snippet}
</Modal>
