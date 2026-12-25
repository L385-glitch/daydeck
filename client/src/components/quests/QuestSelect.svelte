<script>
  // Pick a task's quest (or none). Lists active quests, plus the current one
  // even if it has ended, so an edit never silently drops it.
  import { tr } from '../../i18n/index.js';
  import { quests } from '../../lib/quests.svelte.js';

  // none: offer "No quest".
  let { value = $bindable(null), cls = '', label = tr('Quest'), none = true } = $props();
  const options = $derived(quests.list.filter((q) => q.status === 'active' || q.id === Number(value)));
</script>

<select
  class="input {cls}"
  aria-label={label}
  value={value ?? ''}
  onchange={(e) => (value = e.currentTarget.value ? Number(e.currentTarget.value) : null)}
>
  {#if none}<option value="">{tr('No quest')}</option>{/if}
  {#each options as q (q.id)}
    <option value={q.id}>{q.icon ? `${q.icon} ` : ''}{q.title}{q.status !== 'active' ? ` ${tr('(ended)')}` : ''}</option>
  {/each}
</select>
