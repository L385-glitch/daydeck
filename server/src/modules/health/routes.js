// Bridge to a separate KalTrack instance: pulls the selected profile's
// bootstrap state and computes today's intake totals for the Health widget.
// The KalTrack URL can be set in Settings (stored in the DB, wins) or via
// the KALTRACK_URL environment variable (fallback).
//
// Since KalTrack 2.8 a profile's data is only served with a session token
// (X-Session) obtained by logging in with the profile PIN. The PIN comes from
// Settings (wins) or KALTRACK_PIN; the token is kept in the DB so a restart
// doesn't open a new KalTrack session, and a rejected token triggers one
// fresh login.
import { setting, setSetting, delSetting } from '../../db.js';

const ENV_URL = (process.env.KALTRACK_URL || '').trim().replace(/\/+$/, '');
const KALTRACK_TOKEN = (process.env.KALTRACK_TOKEN || '').trim();
const ENV_USER = (process.env.KALTRACK_USER || '').trim();
const ENV_PIN = (process.env.KALTRACK_PIN || '').trim();
const CACHE_MS = 60_000;

let cache = { at: 0, data: null };

// Before v1.0 the profile defaulted to "Luca" when KALTRACK_USER was unset.
// Installs that relied on that default (KalTrack configured, no profile set
// anywhere) keep it as a saved setting, so updating changes nothing for them.
// Runs once: afterwards the setting exists (an empty value means "not set").
const LEGACY_DEFAULT_USER = 'Luca';
if (setting('kaltrack_user') === null && !ENV_USER && ((setting('kaltrack_url') || '').trim() || ENV_URL)) {
  setSetting('kaltrack_user', LEGACY_DEFAULT_USER);
}

/** Profile name: Settings (wins), then KALTRACK_USER; '' = not set. */
function configuredUser() {
  return (setting('kaltrack_user') || '').trim() || ENV_USER;
}

function configuredUrl() {
  const fromSettings = (setting('kaltrack_url') || '').trim();
  return (fromSettings || ENV_URL).replace(/\/+$/, '');
}

function configuredPin() {
  const fromSettings = setting('kaltrack_pin');
  return fromSettings != null && fromSettings !== '' ? String(fromSettings) : ENV_PIN;
}

function headers(extra = {}) {
  const h = { ...extra };
  if (KALTRACK_TOKEN) h['X-Token'] = KALTRACK_TOKEN;
  return h;
}

async function kaltrack(path, extra = {}, baseUrl, { method = 'GET', body } = {}) {
  const res = await fetch((baseUrl || configuredUrl()) + path, {
    method,
    headers: headers(body ? { ...extra, 'Content-Type': 'application/json' } : extra),
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json())?.detail || '';
    } catch {}
    throw Object.assign(new Error(`KalTrack answered ${res.status}${detail ? ` (${detail})` : ''}`), {
      status: res.status,
      detail,
    });
  }
  return res.json();
}

// ---- session token -------------------------------------------------------------

// Stored as JSON { url, userId, token } so a changed URL or profile never reuses
// a token issued by another instance.
function storedSession(baseUrl, userId) {
  try {
    const s = JSON.parse(setting('kaltrack_session') || 'null');
    return s && s.url === baseUrl && s.userId === userId ? s.token : null;
  } catch {
    return null;
  }
}

async function login(baseUrl, userId, pin) {
  try {
    const r = await kaltrack('/api/login', {}, baseUrl, { method: 'POST', body: { id: userId, pin } });
    return r.token;
  } catch (e) {
    if (e.status === 401 && e.detail !== 'token') {
      throw new Error(pin ? 'wrong KalTrack PIN (Settings → KalTrack)' : 'this KalTrack profile has a PIN — enter it in Settings → KalTrack');
    }
    if (e.status === 429) throw new Error('KalTrack locked the profile after wrong PINs — wait a minute');
    throw e;
  }
}

/**
 * GET a profile-scoped endpoint. `persist` = keep the token (false while testing
 * a candidate URL/PIN, so a test never replaces the working session).
 */
async function userGet(path, baseUrl, userId, pin, persist) {
  let token = persist ? storedSession(baseUrl, userId) : null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!token) {
      token = await login(baseUrl, userId, pin);
      if (persist) setSetting('kaltrack_session', JSON.stringify({ url: baseUrl, userId, token }));
    }
    try {
      return await kaltrack(path, { 'X-User-Id': userId, 'X-Session': token }, baseUrl);
    } catch (e) {
      // expired / revoked (e.g. PIN changed in KalTrack) → log in once more
      if (e.status !== 401 || e.detail !== 'session' || attempt) throw e;
      token = null;
      if (persist) delSetting('kaltrack_session');
    }
  }
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function fetchSummary(baseUrl, pin, userName) {
  const persist = !baseUrl && pin === undefined && userName === undefined;
  baseUrl = baseUrl || configuredUrl();
  if (pin === undefined) pin = configuredPin();
  if (userName === undefined) userName = configuredUser();
  const users = await kaltrack('/api/users', {}, baseUrl);
  let user;
  if (userName) {
    user = users.find((u) => String(u.name || '').trim().toLowerCase() === userName.toLowerCase());
    if (!user) throw new Error(`profile "${userName}" not found in KalTrack`);
  } else if (users.length === 1) {
    user = users[0]; // no profile chosen and only one exists: use it
  } else {
    throw new Error('KalTrack has several profiles — enter the profile name in Settings → KalTrack');
  }

  const state = await userGet('/api/bootstrap', baseUrl, user.id, pin, persist);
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
    user: (setting('kaltrack_user') || '').trim() || null,
    env_user: ENV_USER || null,
    pin_set: !!setting('kaltrack_pin'), // the PIN itself is never sent back
    env_pin: !!ENV_PIN,
  }));

  // body: { url?, pin?, user? } — a field that is left out stays as it is; '' clears it
  app.patch('/api/health/config', (req, reply) => {
    const b = req.body || {};
    if ('url' in b) {
      const url = String(b.url ?? '').trim();
      if (!url) {
        delSetting('kaltrack_url');
      } else {
        if (!/^https?:\/\//.test(url)) return reply.code(400).send({ error: 'URL must start with http:// or https://' });
        setSetting('kaltrack_url', url.replace(/\/+$/, ''));
      }
    }
    if ('pin' in b) {
      const pin = String(b.pin ?? '').trim();
      if (pin) setSetting('kaltrack_pin', pin);
      else delSetting('kaltrack_pin');
    }
    if ('user' in b) {
      // Stored as '' rather than deleted, so the legacy default above never comes back.
      setSetting('kaltrack_user', String(b.user ?? '').trim());
    }
    delSetting('kaltrack_session'); // URL, PIN or profile changed — log in again
    cache = { at: 0, data: null }; // drop any cached summary
    return { ok: true };
  });

  app.get('/api/health/summary', async (req, reply) => {
    // ?url=…&pin=…&user=… tests candidate values without saving them (Settings → Test).
    // An empty field falls back to the saved one.
    const testUrl = String(req.query.url || '').trim().replace(/\/+$/, '');
    const testPin = String(req.query.pin || '').trim();
    const testUser = String(req.query.user || '').trim();
    if (testUrl || testPin || testUser) {
      const url = testUrl || configuredUrl();
      if (!/^https?:\/\//.test(url)) return reply.code(400).send({ error: 'URL must start with http:// or https://' });
      try {
        return await fetchSummary(url, testPin || configuredPin(), testUser || configuredUser());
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
