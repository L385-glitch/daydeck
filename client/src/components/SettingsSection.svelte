<script>
  // A collapsible Settings card: a header row (icon, title, one-line status)
  // that opens the details. Closed by default; which ones are open is
  // remembered on this device.
  import Icon from './Icon.svelte';

  let { id, title, icon = 'gear', summary = '', children } = $props();

  const KEY = 'daydeck-settings-open';
  const readOpen = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]');
    } catch {
      return [];
    }
  };
  const wasOpen = () => readOpen().includes(id);
  let open = $state(wasOpen());

  function toggle() {
    open = !open;
    try {
      const set = new Set(readOpen());
      open ? set.add(id) : set.delete(id);
      localStorage.setItem(KEY, JSON.stringify([...set]));
    } catch {
      /* ignore */
    }
  }
</script>

<section class="card overflow-hidden">
  <button
    type="button"
    class="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-zinc-800/30"
    aria-expanded={open}
    aria-controls="settings-{id}"
    onclick={toggle}
  >
    <Icon name={icon} cls="w-4 h-4 shrink-0 text-zinc-400" />
    <span class="min-w-0 flex-1">
      <span class="block text-sm font-semibold text-zinc-200">{title}</span>
      {#if summary}<span class="block truncate text-xs text-zinc-500">{summary}</span>{/if}
    </span>
    <Icon name="chevronDown" cls="w-4 h-4 shrink-0 text-zinc-500 transition-transform {open ? 'rotate-180' : ''}" />
  </button>
  {#if open}
    <div id="settings-{id}" class="border-t border-zinc-800/70 px-5 pb-5 pt-4">
      {@render children?.()}
    </div>
  {/if}
</section>
