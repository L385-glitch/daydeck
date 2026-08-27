// Bridge to a separate KalTrack instance: pulls the selected profile's
// bootstrap state and computes today's intake totals for the Health widget.
// The KalTrack URL can be set in Settings (stored in the DB, wins) or via
// the KALTRACK_URL environment variable (fallback).
import { setting, setSetting, delSetting } from '../db.js';

const ENV_URL = (process.env.KALTRACK_URL || '').trim().replace(/\/+$/, '');
const KALTRACK_TOKEN = (process.env.KALTRACK_TOKEN || '').trim();
const KALTRACK_USER = (process.env.KALTRACK_USER || 'Luca').trim();
const CACHE_MS = 60_000;

let cache = { at: 0, data: null };

/** The last successfully fetched summary (or null). Lets other routes reuse a
 *  warm KalTrack result instead of triggering their own network call. */
export function getCachedSummary() {
  return cache.data;
}

function configuredUrl() {
  const fromSettings = (setting('kaltrack_url') || '').trim();
  return (fromSettings || ENV_URL).replace(/\/+$/, '');
}

function headers(extra = {}) {
  const h = { ...extra };
  if (KALTRACK_TOKEN) h['X-Token'] = KALTRACK_TOKEN;
  return h;
}

async function kaltrack(path, extra = {}, baseUrl) {
  const res = await fetch((baseUrl || configuredUrl()) + path, {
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

export async function fetchSummary(baseUrl) {
  const users = await kaltrack('/api/users', {}, baseUrl);
  const user = users.find((u) => String(u.name || '').trim().toLowerCase() === KALTRACK_USER.toLowerCase());
  if (!user) throw new Error(`profile "${KALTRACK_USER}" not found in KalTrack`);

  const state = await kaltrack('/api/bootstrap', { 'X-User-Id': user.id }, baseUrl);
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
  app.get('/api/health/config', () => ({
    url: setting('kaltrack_url') || null,
    env_url: ENV_URL || null,
    user: KALTRACK_USER,
  }));

  app.patch('/api/health/config', (req, reply) => {
    const url = String(req.body?.url ?? '').trim();
    if (!url) {
      delSetting('kaltrack_url');
    } else {
      if (!/^https?:\/\//.test(url)) return reply.code(400).send({ error: 'URL must start with http:// or https://' });
      setSetting('kaltrack_url', url.replace(/\/+$/, ''));
    }
    cache = { at: 0, data: null }; // URL changed — drop any cached summary
    return { ok: true };
  });

  app.get('/api/health/summary', async (req, reply) => {
    // ?url=… tests a candidate URL without saving it (Settings → Test button)
    const testUrl = String(req.query.url || '').trim().replace(/\/+$/, '');
    if (testUrl) {
      if (!/^https?:\/\//.test(testUrl)) return reply.code(400).send({ error: 'URL must start with http:// or https://' });
      try {
        return await fetchSummary(testUrl);
      } catch (e) {
        return reply.code(502).send({ error: `KalTrack unreachable: ${e.message}` });
      }
    }
    if (!configuredUrl()) return reply.code(503).send({ error: 'KalTrack URL is not configured (Settings → KalTrack)' });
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
