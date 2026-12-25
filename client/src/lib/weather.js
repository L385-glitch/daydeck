// Maps WMO weather codes (Open-Meteo `weather_code`) to a daydeck icon,
// a Tailwind text color and a human-readable label.
import { tr } from '../i18n/index.js';
const ICONS = {
  0: 'sun',
  1: 'sun',
  2: 'cloudSun',
  3: 'cloud',
  45: 'fog',
  48: 'fog',
  51: 'drizzle',
  53: 'drizzle',
  55: 'drizzle',
  56: 'drizzle',
  57: 'drizzle',
  61: 'rain',
  63: 'rain',
  65: 'rain',
  66: 'rain',
  67: 'rain',
  71: 'snow',
  73: 'snow',
  75: 'snow',
  77: 'snow',
  80: 'rain',
  81: 'rain',
  82: 'rain',
  85: 'snow',
  86: 'snow',
  95: 'thunder',
  96: 'thunder',
  99: 'thunder',
};

const COLORS = {
  sun: 'text-amber-400',
  cloudSun: 'text-sky-300',
  cloud: 'text-zinc-400',
  fog: 'text-zinc-400',
  drizzle: 'text-sky-400',
  rain: 'text-sky-500',
  snow: 'text-sky-200',
  thunder: 'text-amber-300',
};

const LABELS = {
  sun: tr('Sunny'),
  cloudSun: tr('Partly cloudy'),
  cloud: tr('Overcast'),
  fog: tr('Fog'),
  drizzle: tr('Drizzle'),
  rain: tr('Rain'),
  snow: tr('Snow'),
  thunder: tr('Thunderstorm'),
};

export function weatherFor(code) {
  const icon = ICONS[code] || 'cloud';
  return { icon, color: COLORS[icon], label: LABELS[icon] };
}
