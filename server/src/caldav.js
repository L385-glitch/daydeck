// Minimal CalDAV client (PROPFIND / sync-collection REPORT / PUT / DELETE).
// Tested against Radicale behind openCloud's /caldav proxy; standard RFC 4791/6578/6764.
// The Daydeck server is the only consumer — credentials live in the settings
// table, calendars are stored in the CalDAV server itself (Radicale on openCloud).
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { db, setting, setSetting, delSetting, bumpCalendarVersion } from './db.js';
import { parseICS, expandEvents } from './ics.js';
import { isSeries } from './recurrence.js';
import { rebuildReminders } from './reminders.js';
import { newEventIcs, editSingle, editOccurrence, editSeries, deleteOccurrence, normalizeRepeat } from './icsedit.js';

const TIMEOUT_MS = 30000;
const XMLNS_D = 'DAV:';
const XMLNS_C = 'urn:ietf:params:xml:ns:caldav';

// ---------- low level ---------------------------------------------------------

// A new login while it is being checked: used for the requests of that check
// only, the saved one keeps working for everything else.
const trial = new AsyncLocalStorage();
const login = () =>
  trial.getStore() || { url: setting('caldav_url'), user: setting('caldav_user'), token: setting('caldav_token'), insecure: setting('caldav_insecure') === '1' };

function authHeaders(extra = {}) {
  const headers = { 'User-Agent': 'Daydeck/1.0 (personal CalDAV sync)', Accept: '*/*', ...extra };
  const { user, token } = login();
  if (user !== null && token) {
    headers.Authorization = 'Basic ' + Buffer.from(`${user}:${token}`).toString('base64');
  }
  return headers;
}

// Raw http/https transport (instead of fetch) so a self-signed server cert
// can be accepted on demand via the caldav_insecure setting.
import https from 'node:https';
import http from 'node:http';

class DavResponse {
  constructor(status, rawHeaders) {
    this.status = status;
    const map = {};
    for (const [k, v] of Object.entries(rawHeaders)) map[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
    this.headers = { get: (h) => map[String(h).toLowerCase()] ?? null };
  }
}

function rawDav(method, urlStr, body, headers, insecure) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      u,
      {
        method,
        // Content-Length required: sabre/Nextcloud refuses PROPFIND bodies sent chunked.
        headers: body
          ? { ...headers, 'Content-Length': Buffer.byteLength(body) }
          : headers,
        timeout: TIMEOUT_MS,
        rejectUnauthorized: !insecure,
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ res: new DavResponse(res.statusCode, res.headers), text }));
        // Connection lost (or timed out) in the middle of the answer: 'end'
        // never comes and req gets no 'error' any more. Without this the
        // promise stays open and every later sync waits for it.
        res.on('error', (e) => reject(e.code === 'ECONNRESET' ? new Error('The calendar server closed the connection in the middle of its answer') : e));
      }
    );
    req.on('error', (e) => {
      if (/self-?signed|self signed|unable to verify|issuer cert|depth|unable to get local/i.test(`${e.code} ${e.message}`)) {
        e.message = `TLS certificate is self-signed/untrusted ("${e.code || e.message}"). Daydeck cannot verify it — enable "Allow self-signed certificate" in the connection settings, or use a trusted certificate on the calendar server.`;
      }
      reject(e);
    });
    req.on('timeout', () => req.destroy(new Error('CalDAV request timed out')));
    if (body) req.write(body);
    req.end();
  });
}

async function dav(method, url, body, headers = {}) {
  return rawDav(method, url, body, authHeaders(headers), login().insecure);
}

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
function decodeEntities(s) {
  return String(s).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (all, hex, dec, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}
/** The text of an XML element: entities decoded, CDATA sections taken as they are. */
function xmlText(s) {
  return String(s)
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map((part) => (part.startsWith('<![CDATA[') ? part.slice(9, -3) : decodeEntities(part)))
    .join('');
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Split a multistatus XML body into one object per response element.
// Radicale emits default-namespace XML (<response>), other servers <D:response>.
// Match any (or no) namespace prefix everywhere.
export function parseMultiStatus(xml) {
  const src = String(xml);
  const responses = [];
  const re = new RegExp(`<(?:[A-Za-z][\\w.-]*:)?response\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z][\\w.-]*:)?response>`, 'gi');
  for (const m of src.matchAll(re)) {
    const chunk = m[1];
    const tag = (name) => {
      const r = new RegExp(`<(?:[A-Za-z][\\w.-]*:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z][\\w.-]*:)?${name}>`, 'i');
      const mm = chunk.match(r);
      return mm ? xmlText(mm[1]).trim() : null;
    };
    // Response-level status (e.g. 404 for a removed item in sync-collection).
    // Statuses inside <propstat> only describe individual properties.
    const outer = chunk.replace(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?propstat\\b[\\s\\S]*?</(?:[A-Za-z][\\w.-]*:)?propstat>`, 'gi'), '');
    const status = (outer.match(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?status[^>]*>[\\s\\S]*?(\\d{3})`, 'i')) || [])[1];
    responses.push({
      href: tag('href'),
      status: status ? Number(status) : 200,
      etag: tag('getetag'),
      displayname: tag('displayname'),
      resourcetype: (chunk.match(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?resourcetype[^>]*>([\\s\\S]*?)</(?:[A-Za-z][\\w.-]*:)?resourcetype>`, 'i')) || [])[1] || '',
      calendarData: tag('calendar-data'),
      calendarColor: tag('calendar-color'),
      componentSet: (() => {
        const m = chunk.match(/<(?:[A-Za-z][\w.-]*:)?supported-calendar-component-set\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z][\w.-]*:)?supported-calendar-component-set>/i);
        return m ? [...m[1].matchAll(/name="([^"]+)"/gi)].map((x) => x[1].toUpperCase()) : null;
      })(),
    });
  }
  // Root-level sync-token lives outside any response element (Radicale puts it
  // after the last response, RFC 6578's examples too).
  const outside = src.replace(re, '');
  const syncToken = (outside.match(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?sync-token[^>]*>([\\s\\S]*?)</(?:[A-Za-z][\\w.-]*:)?sync-token>`, 'i')) || [])[1];
  return { responses, syncToken: syncToken ? xmlText(syncToken).trim() : null };
}

function joinUrl(base, href) {
  const h = decodeEntities(href || '').trim();
  if (/^https?:\/\//i.test(h)) return h;
  const b = new URL(base);
  return new URL(h.startsWith('/') ? h : `/${h}`, b.origin).href;
}

// ---------- account settings ---------------------------------------------------

export function caldavAccount() {
  return {
    configured: !!setting('caldav_url'),
    url: setting('caldav_url') || null,
    user: setting('caldav_user') || null,
    token_set: !!setting('caldav_token'),
    insecure: setting('caldav_insecure') === '1',
  };
}

const cleanUrl = (url) => String(url).trim().replace(/\/+$/, '');
const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};

/**
 * Does this login work? Throws a clear error if not; nothing is saved. Fields
 * left out are the saved ones — but the saved password isn't sent to another server.
 */
export async function checkCaldavLogin({ url, user, token, insecure }) {
  const now = login();
  const next = {
    url: url ? cleanUrl(url) : now.url,
    user: user !== undefined ? String(user).trim() : now.user,
    token: token ? String(token).trim() : now.token,
    insecure: insecure !== undefined ? !!insecure : now.insecure,
  };
  if (!token && now.url && originOf(next.url) !== originOf(now.url)) {
    throw davError(400, 'This is another server: enter its app password too');
  }
  await trial.run(next, () => resolveCalendarHome(next.url));
}

export function saveCaldavAccount({ url, user, token, insecure }) {
  const old = login();
  // Another server or another user: the next discovery replaces the calendars.
  if (old.url && ((url && originOf(cleanUrl(url)) !== originOf(old.url)) || (user !== undefined && String(user).trim() !== old.user))) {
    setSetting('caldav_moved', '1');
  }
  if (url) setSetting('caldav_url', cleanUrl(url));
  if (user !== undefined) setSetting('caldav_user', String(user).trim());
  if (token) setSetting('caldav_token', String(token).trim());
  if (insecure !== undefined) setSetting('caldav_insecure', insecure ? '1' : '0');
  return caldavAccount();
}

export function removeCaldavAccount() {
  delSetting('caldav_url');
  delSetting('caldav_user');
  delSetting('caldav_token');
  delSetting('caldav_insecure');
  delSetting('caldav_moved');
  dropCalendars(db.prepare("SELECT id FROM calendars WHERE kind = 'caldav'").all());
  return { ok: true };
}

const dropCalendars = db.transaction((cals) => {
  for (const c of cals) {
    // Study entries keep the event's address, to find it if the same account comes back (studysync.js).
    db.prepare('UPDATE tasks SET caldav_cal_id = NULL WHERE caldav_cal_id = ?').run(c.id);
    db.prepare('DELETE FROM caldav_deletes WHERE calendar_id = ?').run(c.id);
    db.prepare('DELETE FROM events WHERE calendar_id = ?').run(c.id);
    db.prepare('DELETE FROM caldav_items WHERE calendar_id = ?').run(c.id);
    db.prepare('DELETE FROM calendars WHERE id = ?').run(c.id);
  }
});

/**
 * The same calendar under the server's new address (a new domain, https): it
 * keeps its row, so its colour, its Study switch and the courses stay. The next
 * sync reads it from scratch.
 */
const moveCalendar = db.transaction((cal, url) => {
  const from = cal.url;
  const swap = (table, col, where, id) =>
    db.prepare(`UPDATE ${table} SET ${col} = ? || substr(${col}, ?) WHERE ${where} = ? AND substr(${col}, 1, ?) = ?`).run(url, from.length + 1, id, from.length, from);
  swap('caldav_items', 'href', 'calendar_id', cal.id);
  swap('events', 'href', 'calendar_id', cal.id);
  swap('reminders', 'href', 'calendar_id', cal.id);
  swap('caldav_deletes', 'href', 'calendar_id', cal.id);
  swap('tasks', 'caldav_href', 'caldav_cal_id', cal.id);
  db.prepare("UPDATE calendars SET url = ?, sync_token = '', last_error = NULL WHERE id = ?").run(url, cal.id);
});

// ---------- discovery -----------------------------------------------------------

const XMLNS_APPLE = 'http://apple.com/ns/ical/';

const PROP_CALENDARS = `<?xml version="1.0"?><D:propfind xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}" xmlns:A="${XMLNS_APPLE}"><D:prop><D:displayname/><D:resourcetype/><A:calendar-color/><C:supported-calendar-component-set/></D:prop></D:propfind>`;

// depth-0 probe: where do this account's calendars actually live?
const PROP_HOME_PROBE = `<?xml version="1.0"?><D:propfind xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:prop><D:resourcetype/><C:calendar-home-set/><D:current-user-principal/></D:prop></D:propfind>`;

function davError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Extract <href>…</href> from inside a property element (e.g. calendar-home-set).
function hrefInside(xml, name) {
  const m = String(xml).match(new RegExp(`<(?:[\\w.-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, 'i'));
  if (!m) return null;
  const h = m[1].match(/<(?:[\w.-]+:)?href[^>]*>([\s\S]*?)<\//i);
  return h ? xmlText(h[1]).trim() : null;
}

const sameCollection = (a, b) => String(a).replace(/\/+$/, '') === String(b).replace(/\/+$/, '');

/**
 * Request that follows redirects (RFC 6764 .well-known/caldav answers with one),
 * but only within the same host so credentials never leave the configured server.
 */
async function davFollow(method, url, body, headers) {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    const r = await dav(method, current, body, headers);
    const loc = r.res.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(r.res.status) || !loc) return { ...r, url: current };
    const next = new URL(loc, current);
    const from = new URL(current);
    if (next.hostname !== from.hostname) {
      throw davError(400, `The server redirected to another host (${next.host}). Enter that address as the server URL instead.`);
    }
    current = next.href;
  }
  throw davError(502, 'Too many redirects while looking for the CalDAV service');
}

/**
 * Where to look for the CalDAV service, in order. Covers what people paste:
 *   https://cloud.example.com               → .well-known/caldav, then /caldav/ (openCloud + Radicale)
 *   https://cloud.example.com/caldav/jane/  → the principal / calendar home itself
 *   https://cloud.example.com/caldav/jane/<calendar-id>/ → one calendar
 * Nextcloud-style servers are found through .well-known as well.
 */
function candidateUrls(base) {
  const u = new URL(base);
  const list = [];
  if (u.pathname && u.pathname !== '/') list.push(u.href);
  list.push(new URL('/.well-known/caldav', u.origin).href);
  list.push(new URL('/caldav/', u.origin).href);
  return [...new Set(list)];
}

/**
 * Resolve the calendar home collection. Returns { home, confirmed, single }:
 * confirmed = the server named it via calendar-home-set (safe to MKCALENDAR in),
 * single = the URL is one calendar collection rather than a home.
 */
async function resolveCalendarHome(base) {
  const probe = async (url) => {
    const r = await davFollow('PROPFIND', url, PROP_HOME_PROBE, { Depth: '0', 'Content-Type': 'application/xml' });
    if (r.res.status === 401 || r.res.status === 403) {
      throw davError(400, 'Authentication failed — check the username and the app token (openCloud account settings → App Tokens)');
    }
    return r.res.status === 207 ? r : null;
  };
  let lastStatus = null;
  for (const candidate of candidateUrls(base)) {
    let r;
    try {
      r = await probe(candidate);
    } catch (e) {
      if (e.status) throw e;
      lastStatus = e.message;
      continue;
    }
    if (!r) continue;
    const { responses } = parseMultiStatus(r.text);
    const self = responses[0];
    if (self && /calendar/i.test(self.resourcetype) && !/calendar-home/i.test(self.resourcetype)) {
      return { home: r.url, confirmed: false, single: true };
    }
    let home = hrefInside(r.text, 'calendar-home-set');
    if (!home) {
      const principal = hrefInside(r.text, 'current-user-principal');
      if (principal && !sameCollection(joinUrl(r.url, principal), r.url)) {
        const p = await probe(joinUrl(r.url, principal));
        home = p && hrefInside(p.text, 'calendar-home-set');
        if (home) return { home: joinUrl(p.url, home), confirmed: true, single: false };
      }
    }
    if (home) return { home: joinUrl(r.url, home), confirmed: true, single: false };
    // A DAV collection without discovery properties: try listing it directly.
    return { home: r.url, confirmed: false, single: false };
  }
  throw davError(
    400,
    lastStatus
      ? `Could not reach the calendar server: ${lastStatus}`
      : 'No CalDAV service found at this address. For openCloud enter the server address (e.g. https://cloud.example.com) and make sure the Radicale calendar service is enabled on the server.'
  );
}

function supportsEvents(r) {
  // No component set advertised = anything goes. Otherwise it must allow VEVENT.
  const set = r.componentSet;
  return !set || set.length === 0 || set.includes('VEVENT');
}
// A list that holds only to-dos (Apple Reminders, Nextcloud/openCloud Tasks):
// synced for its reminders, never offered for new events.
function todosOnly(r) {
  const set = r.componentSet;
  return !!set && set.length > 0 && !set.includes('VEVENT') && set.includes('VTODO');
}

/**
 * Find the account's calendars and upsert a calendars row for each collection
 * that can hold events. Returns the upserted rows.
 */
export async function discoverCalendars(allowCreate = true) {
  const base = setting('caldav_url');
  if (!base) throw new Error('No CalDAV account configured');
  const { home, confirmed, single } = await resolveCalendarHome(base);
  const { res, text } = await davFollow('PROPFIND', home, PROP_CALENDARS, {
    Depth: single ? '0' : '1',
    'Content-Type': 'application/xml',
  });
  if (res.status === 401 || res.status === 403) {
    throw davError(400, 'Authentication failed — check the username and the app token');
  }
  if (res.status !== 207) throw davError(502, `CalDAV discovery failed: HTTP ${res.status} at ${home}`);
  const { responses } = parseMultiStatus(text);
  const out = [];
  const getRow = db.prepare('SELECT * FROM calendars WHERE url = ?');
  const ins = db.prepare("INSERT INTO calendars (name, url, color, kind, todos_only) VALUES (?, ?, ?, 'caldav', ?)");
  const upd = db.prepare('UPDATE calendars SET name = ?, todos_only = ? WHERE id = ?');
  // Another server or user since the last time: what isn't found again goes.
  const moved = setting('caldav_moved') === '1';
  const before = moved ? db.prepare("SELECT * FROM calendars WHERE kind = 'caldav'").all() : [];
  for (const r of responses) {
    if (!r.href || r.status >= 300) continue;
    if (!/<(?:[\w.-]+:)?calendar\s*\/?>/i.test(r.resourcetype)) continue;
    const onlyTodos = todosOnly(r);
    if (!supportsEvents(r) && !onlyTodos) continue; // e.g. a journal-only collection
    const url = joinUrl(home, r.href);
    if (!single && sameCollection(url, home)) continue;
    const seg = decodeURIComponent(r.href.replace(/\/+$/, '').split('/').pop() || 'Calendar');
    const name = r.displayname || decodeEntities(seg);
    if (moved && !getRow.get(url)) {
      const same = before.find((c) => originOf(c.url) !== originOf(url) && new URL(c.url).pathname === new URL(url).pathname);
      if (same) moveCalendar(same, url);
    }
    const existing = getRow.get(url);
    if (existing) {
      const label = existing.name_own ? existing.name : name; // renamed in Daydeck: stays
      if (existing.name !== label || !!existing.todos_only !== onlyTodos) upd.run(label, onlyTodos ? 1 : 0, existing.id);
      out.push(getRow.get(url));
    } else {
      const used = new Set(db.prepare('SELECT color FROM calendars').all().map((x) => x.color));
      const colors = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7', '#ec4899', '#84cc16'];
      const serverColor = /^#[0-9a-f]{6}/i.test(r.calendarColor || '') ? r.calendarColor.slice(0, 7) : null;
      const color = serverColor || colors.find((c) => !used.has(c)) || colors[0];
      ins.run(name, url, color, onlyTodos ? 1 : 0);
      out.push(getRow.get(url));
    }
  }
  if (moved) {
    const found = new Set(out.map((c) => c?.id));
    dropCalendars(before.filter((c) => !found.has(c.id)));
    delSetting('caldav_moved');
    bumpCalendarVersion();
  }
  // Only reminder lists so far counts as "no event calendar yet".
  const eventCals = out.filter((c) => c && !c.todos_only);
  if (eventCals.length === 0 && allowCreate && confirmed) {
    // The server's calendar home exists but holds no event calendar yet:
    // create a default Personal calendar once, then discover again.
    const created = await tryMkcalendar(`${home.replace(/\/+$/, '')}/${crypto.randomUUID()}/`, 'Personal');
    if (created) return discoverCalendars(false);
  }
  if (eventCals.length === 0) {
    throw davError(
      400,
      'Connected — but the account has no event calendars yet. Create one in a CalDAV client (e.g. Thunderbird, Apple Calendar, DAVx⁵), then run Re-discover.'
    );
  }
  return out.filter(Boolean);
}

async function tryMkcalendar(url, displayname) {
  const body = `<?xml version="1.0"?><C:mkcalendar xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:set><D:prop><D:displayname>${escapeXml(displayname)}</D:displayname><C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set></D:prop></D:set></C:mkcalendar>`;
  try {
    const { res } = await dav('MKCALENDAR', url, body, { 'Content-Type': 'application/xml' });
    if (res.status !== 201 && res.status !== 204) console.warn(`MKCALENDAR ${url} -> ${res.status}`);
    return res.status === 201 || res.status === 204;
  } catch (e) {
    console.warn(`MKCALENDAR ${url} threw: ${e.message}`);
    return false;
  }
}

// ---------- sync -----------------------------------------------------------------

function reportBody(token) {
  return `<?xml version="1.0"?><D:sync-collection xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:sync-token>${escapeXml(
    token || ''
  )}</D:sync-token><D:sync-level>1</D:sync-level><D:prop><D:getetag/><C:calendar-data/></D:prop></D:sync-collection>`;
}

// Fallback for servers without sync-collection: every object in the calendar
// (events and to-dos — reminders).
const CALENDAR_QUERY = `<?xml version="1.0"?><C:calendar-query xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:prop><D:getetag/><C:calendar-data/></D:prop><C:filter><C:comp-filter name="VCALENDAR"/></C:filter></C:calendar-query>`;

const upsertItem = db.prepare(
  'INSERT INTO caldav_items (calendar_id, href, etag, ical) VALUES (?, ?, ?, ?) ON CONFLICT(calendar_id, href) DO UPDATE SET etag = excluded.etag, ical = excluded.ical'
);
const delItem = db.prepare('DELETE FROM caldav_items WHERE calendar_id = ? AND href = ?');

async function runReport(cal, token) {
  const { res, text } = await dav('REPORT', cal.url, reportBody(token), {
    Depth: '1',
    'Content-Type': 'application/xml',
  });
  if (res.status === 412 || res.status === 403) {
    // Sync token expired/unsupported — signal a retry from scratch.
    return { retry: true, status: res.status };
  }
  if (res.status === 400 || res.status === 404 || res.status === 405 || res.status === 501) {
    return { fallback: true, status: res.status };
  }
  if (res.status !== 207) throw new Error(`CalDAV REPORT failed: HTTP ${res.status}`);
  return parseMultiStatus(text);
}

/**
 * Incremental sync for one CalDAV calendar row: apply changed/removed items to
 * caldav_items, keep the sync token, then rebuild the events rows.
 */
export async function syncCaldavCalendar(cal) {
  const base = setting('caldav_url');
  if (!base) throw new Error('No CalDAV account configured');
  let token = cal.sync_token || '';
  let report = await runReport(cal, token);
  if (report.retry) {
    token = '';
    report = await runReport(cal, '');
  }
  // Nothing changed since the last token: skip the (comparatively expensive)
  // rebuild, unless the expansion window has moved on since the last one.
  if (!report.retry && !report.fallback && token && report.responses.length === 0) {
    if (report.syncToken) setSyncToken.run(report.syncToken, cal.id);
    if (Date.now() - (lastRebuild.get(cal.id) || 0) < 6 * 3600e3) {
      db.prepare('UPDATE calendars SET last_synced_at = ?, last_error = NULL WHERE id = ?').run(new Date().toISOString(), cal.id);
      return db.prepare('SELECT event_count FROM calendars WHERE id = ?').get(cal.id)?.event_count ?? 0;
    }
  }
  if (report.fallback) {
    // Server cannot do sync-collection: fetch every event object instead.
    const { res, text } = await dav('REPORT', cal.url, CALENDAR_QUERY, {
      Depth: '1',
      'Content-Type': 'application/xml',
    });
    if (res.status !== 207) throw new Error(`CalDAV calendar-query failed: HTTP ${res.status}`);
    const all = parseMultiStatus(text);
    const tx = db.transaction(() => {
      const seen = new Set();
      for (const r of all.responses) {
        if (!r.href || !r.calendarData) continue;
        const href = joinUrl(cal.url, r.href);
        seen.add(href);
        upsertItem.run(cal.id, href, r.etag, r.calendarData);
      }
      for (const it of db.prepare('SELECT href FROM caldav_items WHERE calendar_id = ?').all(cal.id)) {
        if (!seen.has(it.href)) delItem.run(cal.id, it.href);
      }
    });
    tx();
    return rebuildFromItems(cal);
  }
  const tx = db.transaction(() => {
    const seen = token === '' ? new Set() : null; // full sync: prune vanished items
    for (const r of report.responses) {
      if (!r.href) continue;
      const href = joinUrl(cal.url, r.href);
      if (seen) seen.add(href);
      if (r.status === 404 || r.status === 410) {
        delItem.run(cal.id, href);
      } else if (r.calendarData) {
        upsertItem.run(cal.id, href, r.etag, r.calendarData);
      }
    }
    if (seen) {
      for (const it of db.prepare('SELECT href FROM caldav_items WHERE calendar_id = ?').all(cal.id)) {
        if (!seen.has(it.href)) delItem.run(cal.id, it.href);
      }
    }
  });
  tx();
  if (report.syncToken) setSyncToken.run(report.syncToken, cal.id);
  return rebuildFromItems(cal);
}

const setSyncToken = db.prepare('UPDATE calendars SET sync_token = ? WHERE id = ?');
const lastRebuild = new Map(); // calendar id -> ms of the last events rebuild

// ---------- freshness -----------------------------------------------------------

let inflight = null;
let lastFreshAt = 0;

/**
 * Incrementally sync every enabled CalDAV calendar unless that happened within
 * maxAgeMs. Concurrent callers share one run. Cheap when nothing changed: one
 * small sync-collection REPORT per calendar.
 */
export function ensureCaldavFresh(maxAgeMs = 10000) {
  if (inflight) return inflight;
  if (Date.now() - lastFreshAt < maxAgeMs) return Promise.resolve();
  inflight = (async () => {
    const cals = db.prepare("SELECT * FROM calendars WHERE kind = 'caldav' AND enabled = 1").all();
    const results = await Promise.allSettled(cals.map((c) => syncCaldavCalendar(c)));
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        db.prepare('UPDATE calendars SET last_error = ? WHERE id = ?').run(r.reason?.message || String(r.reason), cals[i].id);
      }
    });
    lastFreshAt = Date.now();
  })().finally(() => (inflight = null));
  return inflight;
}


// ---------- rebuild events rows from stored items ---------------------------------

/** Re-parse all stored VEVENTs for one calendar and refresh its events rows. */
export function rebuildFromItems(cal) {
  const now = Date.now();
  const W0 = now - 120 * 86400000; // show ~4 months back
  const W1 = now + 366 * 86400000; // and a year forward
  const items = db.prepare('SELECT * FROM caldav_items WHERE calendar_id = ?').all(cal.id);
  // Upsert keyed on the event's identity — UID, plus the original start for
  // series occurrences — so row ids survive syncs and edits that move an event.
  // (uid, start) is the fallback for rows written before recurrence_id existed.
  const getById = db.prepare(
    "SELECT id FROM events WHERE calendar_id = ? AND uid = ? AND IFNULL(recurrence_id, '') = IFNULL(?, '')"
  );
  const getByStart = db.prepare('SELECT id FROM events WHERE calendar_id = ? AND uid = ? AND start = ?');
  const updRow = db.prepare(
    'UPDATE events SET title = ?, description = ?, location = ?, start = ?, end = ?, all_day = ?, href = ?, readonly = 0, recurring = ?, recurrence_id = ?, rrule = ?, color = ? WHERE id = ?'
  );
  const insRow = db.prepare(
    'INSERT INTO events (uid, calendar_id, title, description, location, start, end, all_day, href, readonly, recurring, recurrence_id, rrule, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)'
  );
  const tx = db.transaction(() => {
    const keep = new Set(); // row ids still present on the server
    for (const it of items) {
      let parsed;
      try {
        parsed = parseICS(it.ical);
      } catch {
        continue;
      }
      const seriesRule = new Map(parsed.filter((e) => e.rruleRaw && !e.recurrenceId).map((e) => [e.uid, e.rruleRaw]));
      for (const ev of parsed) {
        const rr = seriesRule.get(ev.uid) || null;
        // Part of a series: an expanded occurrence or a modified one (RECURRENCE-ID).
        const recurring = isSeries(ev) || !!ev.recurrenceId;
        const occs = isSeries(ev) ? expandEvents([ev], W0, W1) : [ev];
        for (const o of occs) {
          const rid = recurring ? o.recurrenceId : null;
          const existing = getById.get(cal.id, o.uid, rid) || getByStart.get(cal.id, o.uid, o.start);
          if (existing && keep.has(existing.id)) continue; // same event listed twice
          if (existing) {
            keep.add(existing.id);
            updRow.run(o.title, o.description, o.location, o.start, o.end, o.allDay ? 1 : 0, it.href, recurring ? 1 : 0, rid, recurring ? rr : null, o.color || null, existing.id);
          } else {
            const info = insRow.run(o.uid, cal.id, o.title, o.description, o.location, o.start, o.end, o.allDay ? 1 : 0, it.href, recurring ? 1 : 0, rid, recurring ? rr : null, o.color || null);
            keep.add(Number(info.lastInsertRowid));
          }
        }
      }
    }
    // Drop rows this calendar no longer has (deleted or moved events).
    const delRow = db.prepare('DELETE FROM events WHERE id = ?');
    for (const row of db.prepare('SELECT id FROM events WHERE calendar_id = ?').all(cal.id)) {
      if (!keep.has(row.id)) delRow.run(row.id);
    }
    const count = db.prepare('SELECT COUNT(*) AS n FROM events WHERE calendar_id = ?').get(cal.id).n;
    const stamp = new Date().toISOString();
    db.prepare('UPDATE calendars SET event_count = ?, last_synced_at = ?, last_error = NULL WHERE id = ?').run(count, stamp, cal.id);
    return count;
  });
  const total = tx();
  try {
    rebuildReminders(cal, items);
  } catch (e) {
    console.error(`[calendar] reminders of "${cal.name}": ${e.message}`);
  }
  lastRebuild.set(cal.id, Date.now());
  bumpCalendarVersion();
  setSetting('calendar_synced_at', new Date().toISOString());
  setSetting('calendar_count', String(db.prepare('SELECT COUNT(*) AS n FROM events').get().n));
  return total;
}

// ---------- write (create / update / delete) ---------------------------------------

const calStmt = db.prepare("SELECT * FROM calendars WHERE id = ? AND kind = 'caldav' AND enabled = 1");
const itemStmt = db.prepare('SELECT * FROM caldav_items WHERE calendar_id = ? AND href = ?');

function requireEditable(calendarId) {
  const cal = calStmt.get(calendarId);
  if (!cal) throw davError(400, 'CalDAV calendar not found (pick a CalDAV calendar)');
  if (cal.todos_only) throw davError(400, `“${cal.name}” is a reminders list — pick a calendar for events`);
  if (!caldavAccount().token_set) throw davError(400, 'CalDAV account not configured');
  return cal;
}

/**
 * Write back a changed calendar object that Daydeck already has (e.g. a
 * reminder ticked off), guarded by its ETag, then store and rebuild.
 */
export async function writeItem(calendarId, href, ical) {
  const cal = calStmt.get(calendarId);
  if (!cal) throw davError(400, 'This reminder’s list is not a connected CalDAV calendar');
  if (!caldavAccount().token_set) throw davError(400, 'CalDAV account not configured');
  const item = itemStmt.get(cal.id, href);
  if (!item) throw davError(404, 'Not found on the calendar server any more — sync and try again');
  const put = await guardedWrite(cal, 'PUT', href, ical, item.etag);
  if (!(put.res.status === 204 || put.res.status === 201 || put.res.status === 200)) {
    throw davError(502, `Saving failed: HTTP ${put.res.status}`);
  }
  storeItem(cal, href, ical, put.res.headers.get('etag'));
  return { ok: true };
}

/** The stored object (raw iCalendar) at href, or null. */
export function storedItem(calendarId, href) {
  return itemStmt.get(calendarId, href) || null;
}

const DAY = 86400000;

// Event colours offered by Daydeck (CSS names, as RFC 7986 COLOR requires).
export const EVENT_COLORS = ['crimson', 'tomato', 'darkorange', 'gold', 'yellowgreen', 'mediumseagreen', 'lightseagreen', 'dodgerblue', 'slateblue', 'mediumorchid', 'hotpink', 'slategray'];

/** undefined = leave as is, null = use the calendar's colour, else a known colour name. */
function normalizeColor(v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const c = String(v).trim().toLowerCase();
  if (!EVENT_COLORS.includes(c)) throw davError(400, 'Unknown event colour');
  return c;
}

/**
 * Validate the dialog's fields. Timed start/end are UTC ISO instants; all-day
 * start/end are YYYY-MM-DD with an inclusive end day. Returns ms values.
 */
function normalizeEventInput(body) {
  const title = String(body.title || '').trim();
  if (!title) throw davError(400, 'Event title is required');
  const allDay = !!body.all_day;
  let startMs;
  let endMs;
  if (allDay) {
    const s = String(body.start || '').slice(0, 10);
    const e = String(body.end || '').slice(0, 10) || s;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e)) throw davError(400, 'Start date is required');
    startMs = Date.parse(`${s}T00:00:00Z`);
    endMs = Date.parse(`${e}T00:00:00Z`);
    if (endMs < startMs) throw davError(400, 'End must not be before start');
  } else {
    startMs = Date.parse(String(body.start || ''));
    endMs = Date.parse(String(body.end || ''));
    if (Number.isNaN(startMs)) throw davError(400, 'Start date is required');
    if (Number.isNaN(endMs)) throw davError(400, 'End time is required');
    if (endMs <= startMs) throw davError(400, 'End must be after start');
  }
  const repeat = normalizeRepeat(body.repeat);
  if (repeat?.until && Date.parse(`${repeat.until}T23:59:59Z`) < startMs) throw davError(400, 'The repeat must end after the first event');
  return {
    title,
    allDay,
    startMs,
    endMs,
    description: String(body.description || '').trim(),
    location: String(body.location || '').trim(),
    repeat,
    tz: String(body.tz || setting('user_tz') || '').trim() || null,
    categories: Array.isArray(body.categories) ? body.categories.map(String) : null,
    color: normalizeColor(body.color),
  };
}

const ICS_TYPE = { 'Content-Type': 'text/calendar; charset=utf-8' };

/** PUT/DELETE guarded by the stored ETag so edits made elsewhere are never overwritten. */
async function guardedWrite(cal, method, href, ical, etag) {
  const headers = method === 'PUT' ? { ...ICS_TYPE } : {};
  if (etag) headers['If-Match'] = etag;
  const r = await dav(method, href, ical, headers);
  if (r.res.status === 412) {
    // Someone changed it since our last sync: pull the latest and let the user retry.
    await syncCaldavCalendar(calStmt.get(cal.id) || cal).catch(() => {});
    throw davError(409, 'This event was changed on another device. Daydeck loaded the latest version — please make your change again.');
  }
  if (r.res.status === 401 || r.res.status === 403) {
    throw davError(400, `The calendar server refused the change (HTTP ${r.res.status}) — check the app token and that this calendar is writable`);
  }
  return r;
}

function storeItem(cal, href, ical, etag) {
  if (ical === null) {
    db.prepare('DELETE FROM caldav_items WHERE calendar_id = ? AND href = ?').run(cal.id, href);
  } else {
    upsertItem.run(cal.id, href, etag, ical);
  }
  rebuildFromItems(cal);
}

/** Create a new event on a CalDAV calendar; returns the stored item href. */
export async function createEvent(calendarId, body, uidWanted = null) {
  const cal = requireEditable(calendarId);
  const ev = normalizeEventInput(body);
  const { uid, ical } = newEventIcs({ ...ev, uid: uidWanted });
  const href = `${cal.url.replace(/\/+$/, '')}/${uid}.ics`;
  const { res, text } = await dav('PUT', href, ical, { ...ICS_TYPE, 'If-None-Match': '*' });
  // A second try whose first one did arrive: it's there (a sync brings it in).
  if (res.status === 412 && uidWanted) {
    await syncCaldavCalendar(cal);
    return { ok: true, href, existed: true };
  }
  if (!(res.status === 201 || res.status === 204)) {
    throw davError(502, `Create failed: HTTP ${res.status} ${String(text).slice(0, 160)}`.trim());
  }
  storeItem(cal, href, ical, res.headers.get('etag'));
  return { ok: true, href };
}

function loadEventForWrite(eventId) {
  const row = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  if (!row) throw davError(404, 'Event not found');
  const cal = requireEditable(row.calendar_id);
  const item = row.href ? itemStmt.get(cal.id, row.href) : null;
  if (!item) throw davError(409, 'This event no longer exists on the calendar server — refresh the calendar');
  return { row, cal, item };
}

/**
 * Update an event. For recurring events body.scope picks what changes:
 * 'this' (default) = only this occurrence, 'all' = the whole series.
 * Only title/time/location/notes are touched; alarms, attendees, categories
 * and other properties set by other clients are kept.
 */
export async function updateEvent(eventId, body) {
  const { row, cal, item } = loadEventForWrite(eventId);
  const ev = normalizeEventInput({ ...body, title: body.title !== undefined ? body.title : row.title });
  let ical;
  if (row.recurring && ev.repeat !== undefined && body.scope !== 'all') {
    throw davError(400, 'To change how an event repeats, choose "All events"');
  }
  if (!row.recurring) ical = editSingle(item.ical, ev);
  else if (body.scope === 'all') ical = editSeries(item.ical, Date.parse(row.recurrence_id), ev);
  else ical = editOccurrence(item.ical, Date.parse(row.recurrence_id), ev);
  const put = await guardedWrite(cal, 'PUT', row.href, ical, item.etag);
  if (!(put.res.status === 204 || put.res.status === 201 || put.res.status === 200)) {
    throw davError(502, `Update failed: HTTP ${put.res.status}`);
  }
  storeItem(cal, row.href, ical, put.res.headers.get('etag'));
  return { ok: true };
}

/** Delete an event; for recurring events scope 'this' removes one occurrence, 'all' the series. */
export async function deleteEvent(eventId, scope = 'this') {
  const { row, cal, item } = loadEventForWrite(eventId);
  if (row.recurring && scope !== 'all') {
    const ical = deleteOccurrence(item.ical, Date.parse(row.recurrence_id));
    const put = await guardedWrite(cal, 'PUT', row.href, ical, item.etag);
    if (!(put.res.status === 204 || put.res.status === 201 || put.res.status === 200)) {
      throw davError(502, `Delete failed: HTTP ${put.res.status}`);
    }
    storeItem(cal, row.href, ical, put.res.headers.get('etag'));
    return { ok: true };
  }
  const del = await guardedWrite(cal, 'DELETE', row.href, undefined, item.etag);
  if (!(del.res.status === 204 || del.res.status === 200 || del.res.status === 404)) {
    throw davError(502, `Delete failed: HTTP ${del.res.status}`);
  }
  storeItem(cal, row.href, null);
  return { ok: true };
}

// ---------- direct access by object (used by the study sync) -------------------------

/** Create an event in a calendar under this UID; returns { href, existed }. */
export const createEventIn = (calendarId, body, uid) => createEvent(calendarId, body, uid);

/** Replace the fields of a non-recurring event addressed by its href. */
export async function updateEventAt(calendarId, href, body) {
  const cal = requireEditable(calendarId);
  const item = itemStmt.get(cal.id, href);
  if (!item) throw davError(404, 'Event no longer exists on the calendar');
  const ical = editSingle(item.ical, normalizeEventInput(body));
  const put = await guardedWrite(cal, 'PUT', href, ical, item.etag);
  if (!(put.res.status === 204 || put.res.status === 201 || put.res.status === 200)) throw davError(502, `Update failed: HTTP ${put.res.status}`);
  storeItem(cal, href, ical, put.res.headers.get('etag'));
}

/** Delete an event addressed by its href (gone already is fine). */
export async function deleteEventAt(calendarId, href) {
  const cal = requireEditable(calendarId);
  const item = itemStmt.get(cal.id, href);
  const del = await guardedWrite(cal, 'DELETE', href, undefined, item?.etag);
  if (!(del.res.status === 204 || del.res.status === 200 || del.res.status === 404)) throw davError(502, `Delete failed: HTTP ${del.res.status}`);
  storeItem(cal, href, null);
}
