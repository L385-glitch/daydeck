<script>
  // Create or edit a quest: title, icon, colour, description, dates, an
  // optional hours-per-week target, and the goal (or area) it serves.
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { QUEST_COLORS } from '../../lib/quests.svelte.js';
  import { direction, loadDirection } from '../../lib/direction.svelte.js';

  let { open = $bindable(false), quest = null, onsaved = () => {} } = $props();

  let form = $state({});
  let error = $state('');
  let saving = $state(false);

  $effect(() => {
    if (!open) return;
    error = '';
    form = {
      title: quest?.title ?? '',
      icon: quest?.icon ?? '',
      color: quest?.color ?? QUEST_COLORS[0],
      description: quest?.description ?? '',
      starts_on: quest?.starts_on ?? '',
      ends_on: quest?.ends_on ?? '',
      weekly_hours: quest?.weekly_hours ?? '',
      // "g:ID" (a goal), "a:ID" (an area without a goal) or "" (nothing)
      serves: quest?.goal_id ? `g:${quest.goal_id}` : quest?.area_id ? `a:${quest.area_id}` : '',
    };
    if (!direction.loaded) loadDirection();
  });

  async function save(e) {
    e?.preventDefault();
    if (!form.title.trim()) {
      error = 'Give the quest a name.';
      return;
    }
    saving = true;
    error = '';
    const [k, sid] = (form.serves || '').split(':');
    const { serves, ...rest } = form;
    const body = {
      ...rest,
      goal_id: k === 'g' ? Number(sid) : null,
      area_id: k === 'a' ? Number(sid) : null,
      starts_on: form.starts_on || null,
      ends_on: form.ends_on || null,
      weekly_hours: form.weekly_hours === '' ? null : Number(form.weekly_hours),
    };
    try {
      if (quest) await api.patch(`/api/quests/${quest.id}`, body);
      else await api.post('/api/quests', body);
      open = false;
      onsaved();
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: `Delete “${quest.title}”?`,
      message: 'Its tasks stay in Tasks (without a quest) and its logged time stays in the log. To keep the quest in your history, end it instead.',
      confirmLabel: 'Delete quest',
      danger: true,
    });
    if (!ok) return;
    await api.del(`/api/quests/${quest.id}`);
    open = false;
    onsaved();
  }
</script>

<Modal bind:open title={quest ? 'Edit quest' : 'New quest'}>
  <form class="flex flex-col gap-3" onsubmit={save}>
    <div class="flex gap-2">
      <input class="input w-14 text-center" maxlength="4" placeholder="🎯" bind:value={form.icon} aria-label="Icon (an emoji)" title="Icon (an emoji)" />
      <!-- svelte-ignore a11y_autofocus -->
      <input class="input flex-1" placeholder="What's the goal?" bind:value={form.title} aria-label="Name" autofocus />
    </div>
    <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
      {#each QUEST_COLORS as c (c)}
        <button
          type="button"
          class="h-7 w-7 rounded-full ring-2 transition-transform {form.color === c ? 'ring-zinc-100 scale-110' : 'ring-transparent hover:scale-105'}"
          style="background: {c}"
          role="radio"
          aria-checked={form.color === c}
          aria-label="Colour {c}"
          onclick={() => (form.color = c)}
        ></button>
      {/each}
    </div>
    <textarea class="input min-h-16 resize-y" placeholder="Why it matters, what done looks like… (optional)" bind:value={form.description} aria-label="Description"></textarea>
    <div class="grid grid-cols-2 gap-2">
      <label class="text-xs text-zinc-500">Starts
        <input class="input mt-1 w-full" type="date" bind:value={form.starts_on} />
      </label>
      <label class="text-xs text-zinc-500">Ends
        <input class="input mt-1 w-full" type="date" bind:value={form.ends_on} />
      </label>
    </div>
    {#if direction.areas.length || direction.goals.length}
      <label class="text-xs text-zinc-500">Serves (Direction)
        <select class="input mt-1 w-full" bind:value={form.serves}>
          <option value="">Nothing yet</option>
          {#each direction.areas as a (a.id)}
            <optgroup label="{a.icon ? `${a.icon} ` : ''}{a.title}">
              {#each direction.goals.filter((g) => g.area_id === a.id && (g.status === 'active' || g.id === quest?.goal_id)) as g (g.id)}<option value="g:{g.id}">{g.title}</option>{/each}
              <option value="a:{a.id}">{a.title} — no particular goal</option>
            </optgroup>
          {/each}
          {#if direction.goals.some((g) => !g.area_id && g.status === 'active')}
            <optgroup label="Goals without an area">
              {#each direction.goals.filter((g) => !g.area_id && (g.status === 'active' || g.id === quest?.goal_id)) as g (g.id)}<option value="g:{g.id}">{g.title}</option>{/each}
            </optgroup>
          {/if}
        </select>
      </label>
    {/if}
    <label class="text-xs text-zinc-500">Hours per week (optional target)
      <input class="input mt-1 w-full" type="number" min="0" max="168" step="0.5" placeholder="e.g. 10" bind:value={form.weekly_hours} />
    </label>
    {#if error}<p class="text-sm text-rose-400">{error}</p>{/if}
    <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
  </form>
  {#snippet footer()}
    {#if quest}
      <button type="button" class="btn btn-danger mr-auto text-sm" onclick={remove}>Delete</button>
    {/if}
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>Cancel</button>
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving}>{saving ? 'Saving…' : quest ? 'Save' : 'Create quest'}</button>
  {/snippet}
</Modal>
