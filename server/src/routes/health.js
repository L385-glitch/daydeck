// Bridge to a separate KalTrack instance: pulls the selected profile's
// bootstrap state and computes today's intake totals for the Health widget.
const KALTRACK_URL = (process.env.KALTRACK_URL || '').trim().replace(/\/+$/, '');
const KALTRACK_TOKEN = (process.env.KALTRACK_TOKEN || '').trim();
const KALTRACK_USER = (process.env.KALTRACK_USER || 'Luca').trim();
const CACHE_MS = 60_000;

let cache = { at: 0, data: null };

function headers(extra = {}) {
  const h = { ...extra };
  if (KALTRACK_TOKEN) h['X-Token'] = KALTRACK_TOKEN;
  return h;
}

async function kaltrack(path, extra = {}) {
  const res = await fetch(KALTRACK_URL + path, {
    headers: headers(extra),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`KalTrack answered ${res.status}`);
  return res.json();
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function fetchSummary() {
  const users = await kaltrack('/api/users');
  const user = users.find((u) => String(u.name || '').trim().toLowerCase() === KALTRACK_USER.toLowerCase());
  if (!user) throw new Error(`profile "${KALTRACK_USER}" not found in KalTrack`);

  const state = await kaltrack('/api/bootstrap', { 'X-User-Id': user.id });
  const today = localToday();
  let protein = 0;
  let kcal = 0;
  for (const e of state.entries || []) {
    if (e.date !== today) continue;
    const f = (e.grams || 0) / 100; // KalTrack stores per-100g values + portion grams
    protein += (e.prot || 0) * f;
    kcal += (e.kcal || 0) * f;
  }
  const t = state.targets || {};
  return {
    user: user.name,
    date: today,
    protein: Math.round(protein * 10) / 10,
    proteinTarget: t.prot || null,
    kcal: Math.round(kcal),
    kcalTarget: t.kcal || null,
  };
}

export default async function (app) {
  app.get('/api/health/summary', async (req, reply) => {
    if (!KALTRACK_URL) return reply.code(503).send({ error: 'KALTRACK_URL is not configured' });
    const now = Date.now();
    if (cache.data && now - cache.at < CACHE_MS) return cache.data;
    try {
      cache = { at: now, data: await fetchSummary() };
      return cache.data;
    } catch (e) {
      return reply.code(502).send({ error: `KalTrack unreachable: ${e.message}` });
    }
  });
}
