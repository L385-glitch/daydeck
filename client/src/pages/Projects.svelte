<script>
  import Icon from '../components/Icon.svelte';
  import { api } from '../lib/api.js';
  import { todayIso, relDay, fmtDate } from '../lib/util.js';

  const today = todayIso();
  let projects = $state([]);
  let loading = $state(true);
  let form = $state({ name: '', description: '', due: '' });

  const STATUS = [
    { v: 'active', label: 'Active', cls: 'ring-indigo-500/30 text-indigo-300 bg-indigo-500/10' },
    { v: 'paused', label: 'Paused', cls: 'ring-zinc-700 text-zinc-400 bg-zinc-800/50' },
    { v: 'done', label: 'Done', cls: 'ring-emerald-500/30 text-emerald-300 bg-emerald-500/10' },
  ];
  const status = (v) => STATUS.find((s) => s.v === v) || STATUS[0];

  async function load() {
    loading = true;
    try {
      projects = await api.get('/api/projects');
    } finally {
      loading = false;
    }
  }
  load();

  async function add(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    await api.post('/api/projects', { name: form.name.trim(), description: form.description.trim(), due: form.due || null });
    form = { name: '', description: '', due: '' };
    load();
  }

  async function patch(p, fields) {
    const updated = await api.patch(`/api/projects/${p.id}`, fields);
    projects = projects.map((x) => (x.id === p.id ? { ...updated } : x));
  }

  async function remove(p) {
    if (!confirm(`Delete project “${p.name}”?`)) return;
    await api.del(`/api/projects/${p.id}`);
    load();
  }

  const links = (p) => (p.links ? p.links.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean) : []);
</script>

<div>
  <header class="mb-6">
    <h1 class="text-xl font-semibold text-zinc-100">Projects</h1>
    <p class="mt-1 text-sm text-zinc-500">Side projects, builds and long-term things in progress.</p>
  </header>

  <form class="card p-4 space-y-2" onsubmit={add}>
    <div class="flex flex-col sm:flex-row gap-2">
      <input class="input flex-1" placeholder="New project name…" bind:value={form.name} />
      <input class="input sm:w-40" placeholder="Description (optional)" bind:value={form.description} />
      <input class="input sm:w-36" type="date" bind:value={form.due} />
      <button class="btn btn-primary" type="submit">Add</button>
    </div>
  </form>

  {#if loading}
    <p class="text-zinc-600 text-sm py-8 text-center">Loading…</p>
  {:else}
    <div class="mt-5 grid gap-4 md:grid-cols-2">
      {#each projects as p (p.id)}
        <section class="card p-4 flex flex-col gap-3">
          <div class="flex items-start gap-2">
            <div class="flex-1 min-w-0">
              <h2 class="text-sm font-semibold text-zinc-100 truncate">{p.name}</h2>
              {#if p.description}
                <p class="mt-0.5 text-xs text-zinc-500 line-clamp-2">{p.description}</p>
              {/if}
            </div>
            <select class="input !py-1 text-xs" value={p.status} onchange={(e) => patch(p, { status: e.target.value })} aria-label="Status">
              {#each STATUS as s}
                <option value={s.v}>{s.label}</option>
              {/each}
            </select>
            <button class="btn btn-danger px-1.5 -my-1 shrink-0" aria-label="Delete" onclick={() => remove(p)}>
              <Icon name="trash" cls="w-3.5 h-3.5" />
            </button>
          </div>

          <div>
            <div class="flex items-center justify-between text-[11px] text-zinc-500 mb-1">
              <span>Progress</span>
              <span class="text-zinc-300 font-medium">{p.progress}%</span>
            </div>
            <input
              type="range"
              min="0" max="100"
              value={p.progress}
              oninput={(e) => patch(p, { progress: +e.target.value })}
              class="w-full accent-indigo-500 cursor-pointer"
            />
          </div>

          <div class="flex flex-wrap gap-1.5">
            <span class="chip {status(p.status).cls}">{status(p.status).label}</span>
            {#if p.due}
              <span class="chip {p.due < today && p.status !== 'done' ? 'ring-rose-500/30 text-rose-300 bg-rose-500/10' : 'ring-zinc-700 text-zinc-400 bg-zinc-800/50'}">
                due {relDay(p.due)}
              </span>
            {/if}
            {#each links(p) as l}
              <a
                class="chip ring-sky-500/30 text-sky-300 bg-sky-500/10 hover:bg-sky-500/20"
                href={l.startsWith('http') ? l : `https://${l}`}
                target="_blank" rel="noopener"
              >
                {l.replace(/^https?:\/\//, '').replace(/\/+$/, '')}
              </a>
            {/each}
          </div>

          <p class="text-[10px] text-zinc-600 mt-auto">Updated {fmtDate(p.updated_at || p.created_at)}</p>
        </section>
      {/each}
    </div>
    {#if projects.length === 0}
      <p class="text-zinc-600 text-sm py-8 text-center">No projects yet.</p>
    {/if}
  {/if}
</div>
