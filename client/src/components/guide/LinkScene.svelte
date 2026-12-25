<script>
  // Pictures for "copy a calendar link and paste it into Daydeck", used by the
  // calendar guide and the FHNW timetable guide. Simplified on purpose: only
  // the thing to press is shown, in words the real page uses.
  //   scene.kind  'menu'    a list, one entry is chosen     { items, hit }
  //               'buttons' a row of buttons, one is pressed { items, hit, title }
  //               'switch'  a switch turns on                { title }
  //               'copy'    a link gets copied               { title, button, done, value }
  //               'paste'   the link is pasted into Daydeck  { button, done }
  //               'login'   address, username, app password  { done }
  //   site        name in the window's title bar; accent = its colour
  import { tr } from '../../i18n/index.js';
  import Icon from '../Icon.svelte';

  let { scene, site = '', accent = '#e4e4e7' } = $props();
  const daydeck = $derived(scene.kind === 'paste' || scene.kind === 'login');
</script>

{#if daydeck}
  <div class="rounded-lg bg-zinc-900 p-3 ring-1 ring-zinc-700">
    <div class="mb-2 text-[11px] font-semibold text-zinc-400">Daydeck</div>
    {#if scene.kind === 'paste'}
      <div class="rounded-md bg-zinc-950 px-2.5 py-2 font-mono text-[11px] text-zinc-200 ring-1 ring-indigo-500/60"><span class="g-type" style="--d: 500ms">https://…/calendar.ics</span></div>
      <div class="mt-2.5 flex items-center justify-between gap-2">
        <span class="g-in flex items-center gap-1 text-[11px] text-emerald-300" style="--d: 2300ms"><Icon name="check" cls="w-3.5 h-3.5" />{scene.done}</span>
        <span class="g-press shrink-0 rounded-md bg-indigo-500 px-2.5 py-1 text-[11px] font-medium text-white" style="--d: 1600ms">{scene.button}</span>
      </div>
    {:else}
      <div class="space-y-1.5">
        {#each ['cloud.example.com', tr('your username'), '••••••••••'] as v, i (i)}
          <div class="rounded-md bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-200 ring-1 ring-zinc-700"><span class="g-type" style="--d: {300 + i * 600}ms">{v}</span></div>
        {/each}
      </div>
      <div class="mt-2 flex items-center justify-between gap-2">
        <span class="g-in flex items-center gap-1 text-[11px] text-emerald-300" style="--d: 3100ms"><Icon name="check" cls="w-3.5 h-3.5" />{scene.done}</span>
        <span class="g-press shrink-0 rounded-md bg-indigo-500 px-2.5 py-1 text-[11px] font-medium text-white" style="--d: 2400ms">{tr('Connect')}</span>
      </div>
    {/if}
  </div>
{:else}
  <!-- another website or app: a light window, so it's clearly not Daydeck -->
  <div class="overflow-hidden rounded-lg bg-[#fafafa] text-[#27272a] shadow-lg">
    <div class="px-3 py-1.5 text-[11px] font-semibold" style="background: {accent}">{site}</div>
    <div class="p-3">
      {#if scene.kind === 'menu'}
        <div class="space-y-1">
          {#each scene.items as m, i (m)}
            <div class="rounded-md px-2 py-1 text-[12px] {i === scene.hit ? 'hit g-press font-semibold' : 'text-[#71717a]'}" style="--d: 900ms">{m}</div>
          {/each}
        </div>
      {:else if scene.kind === 'buttons'}
        {#if scene.title}<div class="mb-2.5 text-[12px] font-semibold">{scene.title}</div>{/if}
        <div class="flex flex-wrap gap-1.5 pb-1">
          {#each scene.items as b, i (b)}
            <span class="rounded-md px-2 py-1 text-[11px] {i === scene.hit ? 'hit g-press font-semibold' : 'bg-[#e4e4e7] text-[#71717a]'}" style="--d: 900ms">{b}</span>
          {/each}
        </div>
      {:else if scene.kind === 'switch'}
        <div class="flex items-center justify-between py-1.5 text-[13px] font-medium">
          {scene.title}
          <span class="g-on relative h-5 w-[34px] rounded-full bg-[#22c55e]" style="--d: 900ms"><span class="g-knob absolute right-0.5 top-0.5 h-4 w-4 rounded-full bg-white" style="--d: 900ms"></span></span>
        </div>
      {:else}
        <div class="text-[12px] font-semibold">{scene.title}</div>
        <div class="mt-2 flex items-center gap-1.5">
          <span class="min-w-0 flex-1 truncate rounded-md bg-[#e4e4e7] px-2 py-1 font-mono text-[11px] text-[#52525b]">{scene.value || 'https://…/calendar.ics'}</span>
          <span class="hit g-press shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold" style="--d: 900ms">{scene.button}</span>
        </div>
        <div class="g-in mt-2 flex items-center gap-1 text-[11px] font-medium text-[#15803d]" style="--d: 1500ms"><Icon name="check" cls="w-3.5 h-3.5" />{scene.done}</div>
      {/if}
    </div>
  </div>
{/if}

<style>
  /* the thing to press */
  .hit {
    background: #4f46e5;
    color: #fff;
  }
</style>
