<script>
  // A task with a day but no time, as a box in the Plan grid's top row:
  // done toggle and title (tap it to edit the task), then a quest picker, the
  // focus timer and a ⋯ menu with Delete. While the timer runs on the task, a
  // light travels around the box's border (.dd-running-ring in index.css).
  // Built to fit the narrow 3-day columns on phones; every control is a real
  // button with a .tap area, nothing is hover-only.
  import Icon from '../Icon.svelte';
  import { quests, questById } from '../../lib/quests.svelte.js';
  import { taskTitle } from '../../lib/util.js';

  let {
    task,
    running = false, // the focus timer runs on this task
    onOpen, // () => void — edit the task
    onToggle, // () => void — done / not done
    onQuest, // (questId | null) => void
    onPlay, // () => void — start the timer (or stop it when running)
    onDelete, // () => void
    deleteLabel = 'Delete', // e.g. "Remove from plan"
  } = $props();

  const DEFAULT_COLOR = '#6366f1';
  const quest = $derived(questById(task.quest_id));
  const color = $derived(quest?.color || DEFAULT_COLOR);
  const title = $derived(taskTitle(task));
  const done = $derived(!!task.done);
  // Active quests, plus the current one even if it has ended (like QuestSelect).
  const options = $derived(quests.list.filter((q) => q.status === 'active' || q.id === Number(task.quest_id)));

  // ---------- the two small menus (quest, ⋯) ----------
  // Drawn `fixed` so the grid card's overflow doesn't cut them off; placed
  // under the button, flipped above it near the bottom of the screen.
  let menu = $state(null); // { kind: 'quest' | 'more', trigger: HTMLElement }
  let menuEl = $state(null);

  function openMenu(e, kind) {
    e.stopPropagation();
    menu = menu?.kind === kind ? null : { kind, trigger: e.currentTarget };
  }
  function closeMenu(refocus = true) {
    const t = menu?.trigger;
    menu = null;
    if (refocus) t?.focus({ preventScroll: true });
  }
  $effect(() => {
    if (!menu || !menuEl) return;
    const r = menu.trigger.getBoundingClientRect();
    const m = menuEl.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - m.width, window.innerWidth - m.width - 8));
    const below = r.bottom + 4;
    const top = below + m.height > window.innerHeight - 8 ? Math.max(8, r.top - m.height - 4) : below;
    menuEl.style.left = `${left}px`;
    menuEl.style.top = `${top}px`;
    menuEl.querySelector('[role^="menuitem"]')?.focus({ preventScroll: true });
    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        closeMenu();
      } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        const items = [...menuEl.querySelectorAll('[role^="menuitem"]')];
        const i = items.indexOf(document.activeElement);
        items[(i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    const onScroll = () => closeMenu(false); // the box moved away under the menu
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  });

  function pickQuest(id) {
    closeMenu();
    if ((id ?? null) !== (task.quest_id ?? null)) onQuest?.(id);
  }
  function remove() {
    closeMenu(false);
    onDelete?.();
  }

  // Touch screens: 24px buttons, so the .tap areas of neighbours (44px) don't
  // reach each other's centre and a tap on ▶ can't land on ⋯.
  const ctl = 'tap grid h-5 w-5 pointer-coarse:h-6 pointer-coarse:w-6 shrink-0 cursor-pointer place-items-center rounded text-zinc-400 hover:bg-zinc-700/60 hover:text-zinc-100';
</script>

<div
  class="relative rounded-md px-1 pb-0.5 pt-1 text-[10.5px] leading-tight {running ? 'dd-running-ring' : ''} {done ? 'opacity-60' : ''}"
  style="--dd-ring: {color}; background: {color}{done ? '14' : '24'};{running ? '' : ` box-shadow: inset 0 0 0 1px ${color}40;`}"
  data-day-task={task.id}
  data-running={running ? 'true' : undefined}
>
  <div class="flex items-start gap-1">
    <button
      type="button"
      class="tap mt-px grid h-3.5 w-3.5 shrink-0 cursor-pointer place-items-center rounded-full ring-1 transition-colors {done ? 'bg-emerald-500/20 text-emerald-400 ring-emerald-500/60' : 'ring-zinc-500 hover:ring-indigo-400'}"
      aria-label={done ? `Mark “${title}” not done` : `Mark “${title}” done`}
      aria-pressed={done}
      onclick={(e) => (e.stopPropagation(), onToggle?.())}
    >
      {#if done}<Icon name="check" cls="w-2.5 h-2.5" />{/if}
    </button>
    <button
      type="button"
      class="tap block min-w-0 flex-1 cursor-pointer text-left {done ? 'text-zinc-500 line-through' : 'text-zinc-100'}"
      title={title}
      onclick={(e) => (e.stopPropagation(), onOpen?.())}
    >
      <span class="line-clamp-2 [overflow-wrap:anywhere]">{title}</span>
    </button>
  </div>

  <div class="mt-0.5 flex items-center justify-end gap-0.5 pointer-coarse:gap-1">
    <button
      type="button"
      class="{ctl} mr-auto"
      aria-label={quest ? `Quest: ${quest.title}. Change quest` : 'Assign to a quest'}
      title={quest ? `Quest: ${quest.title}` : 'Assign to a quest'}
      aria-haspopup="menu"
      aria-expanded={menu?.kind === 'quest'}
      onclick={(e) => openMenu(e, 'quest')}
    >
      {#if quest}
        <span class="h-2.5 w-2.5 rounded-full" style="background: {quest.color}"></span>
      {:else}
        <span class="h-2.5 w-2.5 rounded-full border border-dashed border-zinc-500"></span>
      {/if}
    </button>
    {#if !done}
      <button
        type="button"
        class="{ctl} {running ? '!text-rose-300 bg-rose-500/15' : '!text-indigo-300'}"
        aria-label={running ? `Stop timer on “${title}”` : `Start timer on “${title}”`}
        title={running ? 'Stop timer' : 'Start timer'}
        onclick={(e) => (e.stopPropagation(), onPlay?.())}
      >
        <Icon name={running ? 'stop' : 'play'} cls="w-3 h-3" />
      </button>
    {/if}
    <button
      type="button"
      class={ctl}
      aria-label="More for “{title}”"
      title="More"
      aria-haspopup="menu"
      aria-expanded={menu?.kind === 'more'}
      onclick={(e) => openMenu(e, 'more')}
    >
      <Icon name="more" cls="w-3.5 h-3.5" />
    </button>
  </div>
</div>

{#if menu}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="fixed inset-0 z-40" role="presentation" onclick={() => closeMenu(false)}></div>
  <div
    bind:this={menuEl}
    class="fixed z-50 max-h-[60vh] w-48 overflow-y-auto rounded-xl bg-zinc-800 p-1 text-[13px] shadow-2xl ring-1 ring-zinc-700"
    style="left: -9999px; top: 0"
    role="menu"
    aria-label={menu.kind === 'quest' ? 'Quest' : `More for “${title}”`}
  >
    {#if menu.kind === 'quest'}
      <button type="button" role="menuitemradio" aria-checked={!quest} class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-zinc-200 hover:bg-zinc-700/70" onclick={() => pickQuest(null)}>
        <span class="h-2.5 w-2.5 shrink-0 rounded-full border border-dashed border-zinc-500"></span>
        <span class="flex-1">No quest</span>
        {#if !quest}<Icon name="check" cls="w-3.5 h-3.5 text-indigo-300" />{/if}
      </button>
      {#each options as q (q.id)}
        <button type="button" role="menuitemradio" aria-checked={quest?.id === q.id} class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-zinc-200 hover:bg-zinc-700/70" onclick={() => pickQuest(q.id)}>
          <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: {q.color}"></span>
          <span class="min-w-0 flex-1 truncate">{q.icon ? `${q.icon} ` : ''}{q.title}{q.status !== 'active' ? ' (ended)' : ''}</span>
          {#if quest?.id === q.id}<Icon name="check" cls="w-3.5 h-3.5 text-indigo-300" />{/if}
        </button>
      {/each}
      {#if !options.length}<p class="px-2.5 py-2 text-xs text-zinc-500">No active quests yet — add one in the Quests tab.</p>{/if}
    {:else}
      <button type="button" role="menuitem" class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-zinc-200 hover:bg-zinc-700/70" onclick={() => (closeMenu(false), onOpen?.())}>
        <Icon name="edit" cls="w-3.5 h-3.5 text-zinc-400" /> Edit…
      </button>
      <button type="button" role="menuitem" class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-rose-300 hover:bg-rose-500/10" onclick={remove}>
        <Icon name="trash" cls="w-3.5 h-3.5" /> {deleteLabel}
      </button>
    {/if}
  </div>
{/if}
