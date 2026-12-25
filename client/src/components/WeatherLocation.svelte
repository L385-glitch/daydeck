<script>
  // City picker for the weather forecast (Settings → Weather and the
  // first-launch screen). Searches places via the server (Open-Meteo
  // geocoding) and saves the chosen one; a saved city wins over the
  // WEATHER_LAT / WEATHER_LON environment variables.
  import { tr } from '../i18n/index.js';
  import { api } from '../lib/api.js';
  import Icon from './Icon.svelte';

  let { onchange = () => {} } = $props();

  let location = $state(null); // { lat, lon, place, source } or null
  let env = $state(null);
  let q = $state('');
  let results = $state([]);
  let searching = $state(false);
  let msg = $state(''); // error text
  let timer;
  let seq = 0;

  async function loadLocation() {
    try {
      const r = await api.get('/api/weather/location');
      location = r.location;
      env = r.env;
    } catch (e) {
      msg = e.message;
    }
  }
  loadLocation();

  function onInput() {
    clearTimeout(timer);
    msg = '';
    if (q.trim().length < 2) {
      results = [];
      return;
    }
    timer = setTimeout(search, 300);
  }

  async function search() {
    const mine = ++seq;
    searching = true;
    try {
      const r = await api.get(`/api/weather/search?q=${encodeURIComponent(q.trim())}`);
      if (mine === seq) results = r.results;
      if (mine === seq && !r.results.length) msg = tr('No place found — try another spelling.');
    } catch (e) {
      if (mine === seq) msg = e.message;
    } finally {
      if (mine === seq) searching = false;
    }
  }

  async function pick(p) {
    try {
      const r = await api.put('/api/weather/location', { lat: p.lat, lon: p.lon, place: p.label });
      location = r?.location ?? { lat: p.lat, lon: p.lon, place: p.label, source: 'settings' };
      q = '';
      results = [];
      onchange(location);
    } catch (e) {
      msg = e.message;
    }
  }

  async function clear() {
    try {
      const r = await api.put('/api/weather/location', { clear: true });
      location = r?.location ?? null;
      onchange(location);
    } catch (e) {
      msg = e.message;
    }
  }
</script>

<div>
  <p class="text-xs text-zinc-400">
    {#if location?.source === 'settings'}
      {tr('Forecast for')} <span class="text-zinc-200">{location.place || `${location.lat}, ${location.lon}`}</span>
      <button type="button" class="ml-1 text-[11px] text-zinc-500 underline hover:text-zinc-300" onclick={clear}>
        {env ? tr('Use environment variables again') : tr('Remove')}
      </button>
    {:else if location?.source === 'env'}
      {tr('Forecast for {lat}, {lon} (from', { lat: location.lat, lon: location.lon })} <code class="text-zinc-300">WEATHER_LAT</code> /
      <code class="text-zinc-300">WEATHER_LON</code>{tr('). Pick a city to override.')}
    {:else}
      {tr('No city chosen yet.')}
    {/if}
  </p>
  <div class="relative mt-2">
    <input
      class="input w-full"
      placeholder={tr('Search a city, e.g. Basel')}
      autocomplete="off"
      bind:value={q}
      oninput={onInput}
      aria-label={tr('Search a city for the weather forecast')}
    />
    {#if searching}
      <span class="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-zinc-500">{tr('Searching…')}</span>
    {/if}
  </div>
  {#if results.length}
    <ul class="mt-1 overflow-hidden rounded-lg ring-1 ring-zinc-800">
      {#each results as p (`${p.lat},${p.lon}`)}
        <li>
          <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 hover:bg-zinc-800/70"
            onclick={() => pick(p)}
          >
            <Icon name="sun" cls="w-3.5 h-3.5 text-zinc-500" />
            {p.label}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if msg}
    <p class="mt-2 text-xs text-rose-400">{msg}</p>
  {/if}
</div>
