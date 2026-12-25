<script>
  // Create or edit a quest: what you're working towards, until when, and
  // whether time is tracked on it (its tasks get a ▶, its card shows hours). A
  // new quest starts with the setting of the last one in its area. "More
  // options": the area (pick one or type a new name) and the colour. Quests
  // from before v1.30 can have an icon and a description; those stay editable
  // when they're set.
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';
  import Modal from '../Modal.svelte';
  import { api } from '../../lib/api.js';
  import { confirmDialog } from '../../lib/dialog.svelte.js';
  import { quests, QUEST_COLORS, tracksTime } from '../../lib/quests.svelte.js';
  import { areas, loadAreas, areaOfQuest } from '../../lib/areas.svelte.js';

  let { open = $bindable(false), quest = null, onsaved = () => {} } = $props();

  let form = $state({ title: '', ends_on: '', color: QUEST_COLORS[0], area_id: null, newArea: '', icon: '', description: '', track: true });
  let trackTouched = false;
  let more = $state(false);
  let error = $state('');
  let saving = $state(false);
  let wasOpen = false;

  $effect(() => {
    if (open && !wasOpen) {
      error = '';
      more = false;
      trackTouched = !!quest;
      form = {
        title: quest?.title ?? '',
        ends_on: quest?.ends_on ?? '',
        // A new quest gets the next colour that isn't in use.
        color: quest?.color ?? QUEST_COLORS.find((c) => !quests.list.some((q) => q.status === 'active' && q.color === c)) ?? QUEST_COLORS[quests.list.length % QUEST_COLORS.length],
        area_id: quest?.in_area_id ?? quest?.area_id ?? null,
        newArea: '',
        icon: quest?.icon ?? '',
        description: quest?.description ?? '',
        track: quest ? tracksTime(quest) : true,
      };
      if (!areas.loaded) loadAreas();
    }
    wasOpen = open;
  });

  const COLOR_NAMES = [tr('Indigo'), tr('Green'), tr('Amber'), tr('Red'), tr('Blue'), tr('Purple'), tr('Pink'), tr('Lime'), tr('Orange'), tr('Teal')];
  // What's set under "More options", shown while it's folded.
  const set = $derived(form.newArea.trim() || areas.list.find((a) => a.id === form.area_id)?.title || '');

  function pickArea(id) {
    form.area_id = id;
    form.newArea = '';
    if (trackTouched || !id) return;
    const last = quests.list.filter((q) => areaOfQuest(q)?.id === id).sort((a, b) => b.id - a.id)[0];
    if (last) form.track = tracksTime(last);
  }

  async function save(e) {
    e?.preventDefault();
    if (!form.title.trim()) return (error = tr('What are you working towards?'));
    saving = true;
    error = '';
    try {
      let area = form.area_id;
      const name = form.newArea.trim();
      if (name) {
        const same = areas.list.find((a) => a.title.toLowerCase() === name.toLowerCase());
        area = same?.id ?? (await api.post('/api/quests/areas', { title: name, color: form.color })).id;
      }
      const body = { title: form.title, ends_on: form.ends_on || null, color: form.color, track_time: form.track };
      // Unchanged areas aren't sent: a course quest that's in Study by itself stays that way.
      if (!quest || area !== (quest.in_area_id ?? quest.area_id ?? null)) body.area_id = area ?? null;
      if (quest?.icon) body.icon = form.icon;
      if (quest?.description) body.description = form.description;
      // An end before the (old) start date: the start gives way.
      if (quest?.starts_on && body.ends_on && body.ends_on < quest.starts_on) body.starts_on = null;
      const saved = quest ? await api.patch(`/api/quests/${quest.id}`, body) : await api.post('/api/quests', body);
      open = false;
      onsaved(saved);
    } catch (err) {
      error = err.message;
    } finally {
      saving = false;
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: tr('Delete “{title}”?', { title: quest.title }),
      message: tr('Its tasks stay in Tasks (without a quest) and its logged time stays in the log. To keep the quest in your history, complete it instead.'),
      confirmLabel: tr('Delete quest'),
      danger: true,
    });
    if (!ok) return;
    await api.del(`/api/quests/${quest.id}`);
    open = false;
    onsaved(null);
  }
  const pill = 'rounded-lg px-3 py-1.5 text-[13px] ring-1 transition-colors';
</script>

<Modal bind:open title={quest ? tr('Edit quest') : tr('New quest')}>
  <form class="flex flex-col gap-4" onsubmit={save}>
    <label class="text-xs text-zinc-400">{tr('What are you working towards?')}
      <input class="input mt-1 w-full !text-[15px]" placeholder={tr('e.g. Hand in the thesis draft')} bind:value={form.title} maxlength="120" data-autofocus />
    </label>
    <label class="max-w-52 text-xs text-zinc-400">{tr('Done by (optional)')}
      <input class="input mt-1 w-full" type="date" bind:value={form.ends_on} />
    </label>
    <button type="button" role="switch" aria-checked={form.track} class="flex items-center gap-4 rounded-xl bg-zinc-950/60 px-3.5 py-3 text-left ring-1 ring-zinc-800 hover:ring-zinc-700" onclick={() => ((form.track = !form.track), (trackTouched = true))}>
      <span class="min-w-0 flex-1">
        <span class="block text-sm text-zinc-100">{tr('Track time')}</span>
        <span class="block text-xs text-zinc-400">{form.track ? tr('A clock runs while you focus, and the card shows your hours.') : tr('Tasks just get ticked off. The card shows how many are done.')}</span>
      </span>
      <span class="flex h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors {form.track ? 'justify-end bg-indigo-500' : 'bg-zinc-600'}"><span class="h-5 w-5 rounded-full bg-white"></span></span>
    </button>
    <div>
      <button type="button" class="btn btn-ghost -ml-2.5 !px-2.5 !py-1.5 text-[13px] text-zinc-400" aria-expanded={more} onclick={() => (more = !more)}>
        <Icon name="chevronRight" cls="w-3.5 h-3.5 transition-transform {more ? 'rotate-90' : ''}" />{more ? tr('Fewer options') : tr('More options')}
      </button>
      {#if !more && set}<span class="ml-1 text-[13px] text-zinc-500">{set}</span>{/if}
    </div>
    {#if more}
      <div>
        <p class="text-xs text-zinc-400">{tr('Area, to group quests (optional)')}</p>
        {#if areas.list.length}
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            {#each areas.list as a (a.id)}
              {@const on = form.area_id === a.id && !form.newArea.trim()}
              <button type="button" class="{pill} {on ? 'bg-indigo-500/20 text-indigo-100 ring-indigo-500/50' : 'text-zinc-300 ring-zinc-700 hover:bg-zinc-800'}" aria-pressed={on} onclick={() => pickArea(on ? null : a.id)}>{a.icon ? `${a.icon} ` : ''}{a.title}</button>
            {/each}
          </div>
        {/if}
        <input class="input mt-1.5 w-full" placeholder={areas.list.length ? tr('Or type a new area') : tr('e.g. Study, Work, Health')} bind:value={form.newArea} maxlength="80" aria-label={tr('New area')} />
      </div>
      <div>
        <p class="text-xs text-zinc-400">{tr('Colour')}</p>
        <div class="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label={tr('Colour')}>
          {#each QUEST_COLORS as c, i (c)}
            <button
              type="button"
              class="h-7 w-7 rounded-full ring-2 transition-transform {form.color === c ? 'ring-zinc-100 scale-110' : 'ring-transparent hover:scale-105'}"
              style="background: {c}"
              role="radio"
              aria-checked={form.color === c}
              aria-label={COLOR_NAMES[i]}
              onclick={() => (form.color = c)}
            ></button>
          {/each}
        </div>
      </div>
      {#if quest?.icon || quest?.description}
        <div class="flex gap-2">
          {#if quest.icon}<input class="input w-14 self-start text-center" maxlength="4" bind:value={form.icon} aria-label={tr('Icon (an emoji)')} title={tr('Icon (an emoji)')} />{/if}
          {#if quest.description}<textarea class="input min-h-16 flex-1 resize-y" bind:value={form.description} aria-label={tr('Description')}></textarea>{/if}
        </div>
      {/if}
    {/if}
    {#if error}<p class="text-sm text-rose-400" role="alert">{error}</p>{/if}
    <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
  </form>
  {#snippet footer()}
    {#if quest}
      <button type="button" class="btn btn-danger mr-auto text-sm" onclick={remove}>{tr('Delete')}</button>
    {/if}
    <button type="button" class="btn btn-ghost text-sm" onclick={() => (open = false)}>{tr('Cancel')}</button>
    <button type="button" class="btn btn-primary text-sm" onclick={save} disabled={saving || !form.title.trim()}>{saving ? tr('Saving…') : quest ? tr('Save') : tr('Create quest')}</button>
  {/snippet}
</Modal>
