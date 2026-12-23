// Daily weather forecast from Open-Meteo (no API key needed).
//
// Location: Settings → Weather (stored in the DB: weather_lat / weather_lon /
// weather_place, wins) or the WEATHER_LAT / WEATHER_LON environment variables
// (fallback). Without a location there is no forecast (empty `days`), so no
// weather is shown in the calendar views. The forecast is cached for an hour
// per location so widget loads don't hammer the API.
import { setting, setSetting, delSetting } from '../../db.js';

const ENV_LAT = (process.env.WEATHER_LAT || '').trim();
const ENV_LON = (process.env.WEATHER_LON || '').trim();
const CACHE_MS = 3_600_000;
const RETRY_MS = 120_000; // after a failure, so pages don't wait for a dead service each time
const KEEP_MS = 3 * 86_400_000; // how long an old forecast is still worth showing

let cache = { at: 0, key: '', data: null };
let failed = { at: 0, key: '', error: '' };

const validLat = (v) => Number.isFinite(v) && v >= -90 && v <= 90;
const validLon = (v) => Number.isFinite(v) && v >= -180 && v <= 180;

/** { lat, lon, place, source: 'settings' | 'env' } or null. */
export function weatherLocation() {
  const lat = parseFloat(setting('weather_lat'));
  const lon = parseFloat(setting('weather_lon'));
  if (validLat(lat) && validLon(lon)) return { lat, lon, place: setting('weather_place') || '', source: 'settings' };
  if (ENV_LAT && ENV_LON) return { lat: ENV_LAT, lon: ENV_LON, place: '', source: 'env' };
  return null;
}

async function fetchForecast({ lat, lon }) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
    `&timezone=auto&forecast_days=8`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  const j = await res.json();
  const d = j.daily;
  const days = {};
  for (let i = 0; i < d.time.length; i++) {
    days[d.time[i]] = {
      code: d.weather_code[i],
      tmax: Math.round(d.temperature_2m_max[i]),
      tmin: Math.round(d.temperature_2m_min[i]),
      pop: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null,
    };
  }
  return days;
}

/** Place search for the Settings / first-launch city field (Open-Meteo geocoding). */
async function searchPlaces(q) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(q)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  const j = await res.json();
  return (j.results || []).map((r) => ({
    name: r.name,
    region: r.admin1 || '',
    country: r.country || '',
    lat: r.latitude,
    lon: r.longitude,
    label: [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : '', r.country].filter(Boolean).join(', '),
  }));
}

export default async function (app) {
  app.get('/api/weather', async (req, reply) => {
    const loc = weatherLocation();
    if (!loc) return { days: {}, configured: false };
    const now = Date.now();
    const key = `${loc.lat},${loc.lon}`;
    if (cache.data && cache.key === key && now - cache.at < CACHE_MS) return cache.data;
    // The service is down: the last forecast (it covers 8 days) beats none.
    const last = () => {
      if (cache.data && cache.key === key && now - cache.at < KEEP_MS) return { ...cache.data, stale: true };
      return reply.code(502).send({ error: `Weather service unreachable: ${failed.error}` });
    };
    if (failed.key === key && now - failed.at < RETRY_MS) return last();
    try {
      const days = await fetchForecast(loc);
      cache = { at: now, key, data: { days, updated_at: new Date(now).toISOString() } };
      return cache.data;
    } catch (e) {
      failed = { at: now, key, error: e.message };
      return last();
    }
  });

  app.get('/api/weather/location', () => {
    const loc = weatherLocation();
    return {
      location: loc,
      env: ENV_LAT && ENV_LON ? { lat: ENV_LAT, lon: ENV_LON } : null,
    };
  });

  app.get('/api/weather/search', async (req, reply) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return { results: [] };
    try {
      return { results: await searchPlaces(q.slice(0, 100)) };
    } catch (e) {
      return reply.code(502).send({ error: `Place search unavailable: ${e.message}` });
    }
  });

  // { lat, lon, place } saves a location; { clear: true } removes it (env fallback again).
  app.put('/api/weather/location', (req, reply) => {
    const body = req.body || {};
    if (body.clear) {
      delSetting('weather_lat');
      delSetting('weather_lon');
      delSetting('weather_place');
    } else {
      const lat = parseFloat(body.lat);
      const lon = parseFloat(body.lon);
      if (!validLat(lat) || !validLon(lon)) return reply.code(400).send({ error: 'lat must be -90…90 and lon -180…180' });
      setSetting('weather_lat', String(lat));
      setSetting('weather_lon', String(lon));
      setSetting('weather_place', String(body.place || '').trim().slice(0, 120));
    }
    cache = { at: 0, key: '', data: null };
    failed = { at: 0, key: '', error: '' };
    return { location: weatherLocation() };
  });
}
