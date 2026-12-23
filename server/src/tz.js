// Time zone names from calendars, made usable for Intl.
//
// Outlook / Exchange write Windows names into ICS files ("TZID=W. Europe
// Standard Time"), sometimes display names ("(UTC+01:00) Amsterdam, Berlin,
// Bern, Rome, Stockholm, Vienna"), and some tools prefix IANA names
// ("/mozilla.org/20050126_1/Europe/Berlin"). Node on Linux only knows IANA
// names and throws "Invalid time zone" for the rest — that broke imports
// on Linux servers (Docker) while Windows hosts were fine.
//
// resolveTz(name) → an IANA name Intl accepts: the name itself if valid,
// else the Windows → IANA mapping (CLDR windowsZones, territory "001"), else a
// known city in a display name, else the user's time zone (Settings), else
// the server's, else UTC. Never throws. Unknown names are logged once.
import { setting } from './db.js';

// CLDR windowsZones.xml, "001" (default) territory.
const WINDOWS = {
  'Dateline Standard Time': 'Etc/GMT+12',
  'UTC-11': 'Etc/GMT+11',
  'Aleutian Standard Time': 'America/Adak',
  'Hawaiian Standard Time': 'Pacific/Honolulu',
  'Marquesas Standard Time': 'Pacific/Marquesas',
  'Alaskan Standard Time': 'America/Anchorage',
  'UTC-09': 'Etc/GMT+9',
  'Pacific Standard Time (Mexico)': 'America/Tijuana',
  'UTC-08': 'Etc/GMT+8',
  'Pacific Standard Time': 'America/Los_Angeles',
  'US Mountain Standard Time': 'America/Phoenix',
  'Mountain Standard Time (Mexico)': 'America/Mazatlan',
  'Mountain Standard Time': 'America/Denver',
  'Yukon Standard Time': 'America/Whitehorse',
  'Central America Standard Time': 'America/Guatemala',
  'Central Standard Time': 'America/Chicago',
  'Easter Island Standard Time': 'Pacific/Easter',
  'Central Standard Time (Mexico)': 'America/Mexico_City',
  'Canada Central Standard Time': 'America/Regina',
  'SA Pacific Standard Time': 'America/Bogota',
  'Eastern Standard Time (Mexico)': 'America/Cancun',
  'Eastern Standard Time': 'America/New_York',
  'Haiti Standard Time': 'America/Port-au-Prince',
  'Cuba Standard Time': 'America/Havana',
  'US Eastern Standard Time': 'America/Indiana/Indianapolis',
  'Turks And Caicos Standard Time': 'America/Grand_Turk',
  'Paraguay Standard Time': 'America/Asuncion',
  'Atlantic Standard Time': 'America/Halifax',
  'Venezuela Standard Time': 'America/Caracas',
  'Central Brazilian Standard Time': 'America/Cuiaba',
  'SA Western Standard Time': 'America/La_Paz',
  'Pacific SA Standard Time': 'America/Santiago',
  'Newfoundland Standard Time': 'America/St_Johns',
  'Tocantins Standard Time': 'America/Araguaina',
  'E. South America Standard Time': 'America/Sao_Paulo',
  'SA Eastern Standard Time': 'America/Cayenne',
  'Argentina Standard Time': 'America/Buenos_Aires',
  'Greenland Standard Time': 'America/Godthab',
  'Montevideo Standard Time': 'America/Montevideo',
  'Magallanes Standard Time': 'America/Punta_Arenas',
  'Saint Pierre Standard Time': 'America/Miquelon',
  'Bahia Standard Time': 'America/Bahia',
  'UTC-02': 'Etc/GMT+2',
  'Mid-Atlantic Standard Time': 'Etc/GMT+2',
  'Azores Standard Time': 'Atlantic/Azores',
  'Cape Verde Standard Time': 'Atlantic/Cape_Verde',
  UTC: 'Etc/UTC',
  'Coordinated Universal Time': 'Etc/UTC',
  'GMT Standard Time': 'Europe/London',
  'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'Sao Tome Standard Time': 'Africa/Sao_Tome',
  'Morocco Standard Time': 'Africa/Casablanca',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Romance Standard Time': 'Europe/Paris',
  'Central European Standard Time': 'Europe/Warsaw',
  'W. Central Africa Standard Time': 'Africa/Lagos',
  'Jordan Standard Time': 'Asia/Amman',
  'GTB Standard Time': 'Europe/Bucharest',
  'Middle East Standard Time': 'Asia/Beirut',
  'Egypt Standard Time': 'Africa/Cairo',
  'E. Europe Standard Time': 'Europe/Chisinau',
  'Syria Standard Time': 'Asia/Damascus',
  'West Bank Standard Time': 'Asia/Hebron',
  'South Africa Standard Time': 'Africa/Johannesburg',
  'FLE Standard Time': 'Europe/Kiev',
  'Israel Standard Time': 'Asia/Jerusalem',
  'South Sudan Standard Time': 'Africa/Juba',
  'Kaliningrad Standard Time': 'Europe/Kaliningrad',
  'Sudan Standard Time': 'Africa/Khartoum',
  'Libya Standard Time': 'Africa/Tripoli',
  'Namibia Standard Time': 'Africa/Windhoek',
  'Arabic Standard Time': 'Asia/Baghdad',
  'Turkey Standard Time': 'Europe/Istanbul',
  'Arab Standard Time': 'Asia/Riyadh',
  'Belarus Standard Time': 'Europe/Minsk',
  'Russian Standard Time': 'Europe/Moscow',
  'E. Africa Standard Time': 'Africa/Nairobi',
  'Volgograd Standard Time': 'Europe/Volgograd',
  'Iran Standard Time': 'Asia/Tehran',
  'Arabian Standard Time': 'Asia/Dubai',
  'Astrakhan Standard Time': 'Europe/Astrakhan',
  'Azerbaijan Standard Time': 'Asia/Baku',
  'Russia Time Zone 3': 'Europe/Samara',
  'Mauritius Standard Time': 'Indian/Mauritius',
  'Saratov Standard Time': 'Europe/Saratov',
  'Georgian Standard Time': 'Asia/Tbilisi',
  'Caucasus Standard Time': 'Asia/Yerevan',
  'Afghanistan Standard Time': 'Asia/Kabul',
  'West Asia Standard Time': 'Asia/Tashkent',
  'Qyzylorda Standard Time': 'Asia/Qyzylorda',
  'Ekaterinburg Standard Time': 'Asia/Yekaterinburg',
  'Pakistan Standard Time': 'Asia/Karachi',
  'India Standard Time': 'Asia/Calcutta',
  'Sri Lanka Standard Time': 'Asia/Colombo',
  'Nepal Standard Time': 'Asia/Katmandu',
  'Central Asia Standard Time': 'Asia/Bishkek',
  'Bangladesh Standard Time': 'Asia/Dhaka',
  'Omsk Standard Time': 'Asia/Omsk',
  'Myanmar Standard Time': 'Asia/Rangoon',
  'SE Asia Standard Time': 'Asia/Bangkok',
  'Altai Standard Time': 'Asia/Barnaul',
  'W. Mongolia Standard Time': 'Asia/Hovd',
  'North Asia Standard Time': 'Asia/Krasnoyarsk',
  'N. Central Asia Standard Time': 'Asia/Novosibirsk',
  'Tomsk Standard Time': 'Asia/Tomsk',
  'China Standard Time': 'Asia/Shanghai',
  'North Asia East Standard Time': 'Asia/Irkutsk',
  'Singapore Standard Time': 'Asia/Singapore',
  'W. Australia Standard Time': 'Australia/Perth',
  'Taipei Standard Time': 'Asia/Taipei',
  'Ulaanbaatar Standard Time': 'Asia/Ulaanbaatar',
  'Aus Central W. Standard Time': 'Australia/Eucla',
  'Transbaikal Standard Time': 'Asia/Chita',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'North Korea Standard Time': 'Asia/Pyongyang',
  'Korea Standard Time': 'Asia/Seoul',
  'Yakutsk Standard Time': 'Asia/Yakutsk',
  'Cen. Australia Standard Time': 'Australia/Adelaide',
  'AUS Central Standard Time': 'Australia/Darwin',
  'E. Australia Standard Time': 'Australia/Brisbane',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'West Pacific Standard Time': 'Pacific/Port_Moresby',
  'Tasmania Standard Time': 'Australia/Hobart',
  'Vladivostok Standard Time': 'Asia/Vladivostok',
  'Lord Howe Standard Time': 'Australia/Lord_Howe',
  'Bougainville Standard Time': 'Pacific/Bougainville',
  'Russia Time Zone 10': 'Asia/Srednekolymsk',
  'Magadan Standard Time': 'Asia/Magadan',
  'Norfolk Standard Time': 'Pacific/Norfolk',
  'Sakhalin Standard Time': 'Asia/Sakhalin',
  'Central Pacific Standard Time': 'Pacific/Guadalcanal',
  'Russia Time Zone 11': 'Asia/Kamchatka',
  'New Zealand Standard Time': 'Pacific/Auckland',
  'UTC+12': 'Etc/GMT-12',
  'Fiji Standard Time': 'Pacific/Fiji',
  'Chatham Islands Standard Time': 'Pacific/Chatham',
  'UTC+13': 'Etc/GMT-13',
  'Tonga Standard Time': 'Pacific/Tongatapu',
  'Samoa Standard Time': 'Pacific/Apia',
  'Line Islands Standard Time': 'Pacific/Kiritimati',
};

// Display names ("(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna"):
// the first known place in the name decides.
const PLACES = [
  [/amsterdam|berlin|bern|rome|stockholm|vienna/i, 'Europe/Berlin'],
  [/brussels|copenhagen|madrid|paris/i, 'Europe/Paris'],
  [/belgrade|bratislava|budapest|ljubljana|prague/i, 'Europe/Budapest'],
  [/sarajevo|skopje|warsaw|zagreb/i, 'Europe/Warsaw'],
  [/dublin|edinburgh|lisbon|london/i, 'Europe/London'],
  [/athens|bucharest/i, 'Europe/Bucharest'],
  [/helsinki|kyiv|kiev|riga|sofia|tallinn|vilnius/i, 'Europe/Kiev'],
  [/istanbul/i, 'Europe/Istanbul'],
  [/moscow|st\. petersburg/i, 'Europe/Moscow'],
  [/eastern time/i, 'America/New_York'],
  [/central time/i, 'America/Chicago'],
  [/mountain time/i, 'America/Denver'],
  [/pacific time/i, 'America/Los_Angeles'],
  [/beijing|chongqing|hong kong|urumqi/i, 'Asia/Shanghai'],
  [/osaka|sapporo|tokyo/i, 'Asia/Tokyo'],
  [/canberra|melbourne|sydney/i, 'Australia/Sydney'],
  [/chennai|kolkata|mumbai|new delhi/i, 'Asia/Calcutta'],
  [/coordinated universal time|^\(utc\)$/i, 'Etc/UTC'],
];

const cache = new Map();
const warned = new Set();

/** True if Intl accepts this time zone name. */
export function isValidTz(name) {
  if (!name) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The user's time zone (sent by the browser), else the server's: also for times without any zone. */
export function fallbackTz() {
  const user = (setting('user_tz') || '').trim();
  if (isValidTz(user)) return user;
  const server = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isValidTz(server) ? server : 'UTC';
}

/** An IANA time zone Intl accepts, for any TZID a calendar may send. Never throws. */
export function resolveTz(raw) {
  const name = String(raw ?? '')
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .trim();
  if (!name) return 'UTC';
  if (cache.has(name)) return cache.get(name);
  let out = null;
  if (isValidTz(name)) out = name;
  if (!out) {
    // Windows name, case-insensitively.
    const key = Object.keys(WINDOWS).find((k) => k.toLowerCase() === name.toLowerCase());
    if (key && isValidTz(WINDOWS[key])) out = WINDOWS[key];
  }
  if (!out) {
    // "/mozilla.org/20050126_1/Europe/Berlin" and similar: an IANA name at the end.
    const m = name.match(/([A-Za-z]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)$/);
    if (m && isValidTz(m[1])) out = m[1];
  }
  if (!out) {
    const hit = PLACES.find(([re]) => re.test(name));
    if (hit && isValidTz(hit[1])) out = hit[1];
  }
  if (!out) {
    out = fallbackTz();
    if (!warned.has(name)) {
      warned.add(name);
      console.warn(`[calendar] unknown time zone "${name}" — using ${out}`);
    }
    return out; // not cached: the user's time zone may still be set or change
  }
  cache.set(name, out);
  return out;
}

// ---------- wall clock ↔ instant ----------

const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const formatters = new Map(); // building one is slow, and expanding a series needs hundreds

/** Local date/time parts (in a timezone) of a UTC instant. dow: 0=Sun..6=Sat. Never throws. */
export function tzParts(instantMs, timeZone) {
  const zone = resolveTz(timeZone);
  let dtf = formatters.get(zone);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatters.set(zone, dtf);
  }
  const parts = {};
  for (const p of dtf.formatToParts(new Date(instantMs))) parts[p.type] = p.value;
  return {
    y: +parts.year,
    mo: +parts.month,
    d: +parts.day,
    hh: +parts.hour % 24,
    mi: +parts.minute,
    ss: +parts.second,
    dow: DOW_NAMES.indexOf(parts.weekday),
  };
}

/**
 * Offset in minutes of a timezone at a given instant. Any calendar TZID works
 * (Windows names like "W. Europe Standard Time" too).
 */
export function tzOffsetMinutes(timeZone, date) {
  const ms = Math.floor(date.getTime() / 1000) * 1000;
  if (Number.isNaN(ms)) return 0;
  const p = tzParts(ms, timeZone);
  return (Date.UTC(p.y, p.mo - 1, p.d, p.hh, p.mi, p.ss) - ms) / 60000;
}

/** UTC instant (ms) of a local wall-clock time in a timezone. */
export function tzInstant(y, mo, d, hh, mi, ss, timeZone) {
  const wall = Date.UTC(y, mo - 1, d, hh, mi, ss);
  const guess = wall - tzOffsetMinutes(timeZone, new Date(wall)) * 60000;
  // Close to a DST change the first guess can use the offset from the other side.
  return wall - tzOffsetMinutes(timeZone, new Date(guess)) * 60000;
}
