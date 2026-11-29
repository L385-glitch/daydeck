// Daily weather forecast for the location configured via WEATHER_LAT/WEATHER_LON.
// Served by Open-Meteo (no API key needed). Without a location there is no
// forecast (empty `days`), so no weather is shown in the calendar views.
// The forecast is cached for an hour so widget loads don't hammer the API.
const LAT = (process.env.WEATHER_LAT || '').trim();
const LON = (process.env.WEATHER_LON || '').trim();
const CACHE_MS = 3_600_000;

let cache = { at: 0, data: null };

async function fetchForecast() {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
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

export default async function (app) {
  app.get('/api/weather', async (req, reply) => {
    if (!LAT || !LON) return { days: {}, configured: false };
    const now = Date.now();
    if (cache.data && now - cache.at < CACHE_MS) return cache.data;
    try {
      const days = await fetchForecast();
      cache = { at: now, data: { days, updated_at: new Date(now).toISOString() } };
      return cache.data;
    } catch (e) {
      return reply.code(502).send({ error: `Weather service unreachable: ${e.message}` });
    }
  });
}
