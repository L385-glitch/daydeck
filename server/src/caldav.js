// Minimal CalDAV client (PROPFIND / sync-collection REPORT / PUT / DELETE).
// The Daydeck server is the only consumer — credentials live in the settings
// table, calendars are stored in the CalDAV server itself (Radicale on openCloud).
import crypto from 'node:crypto';
import { db, setting, setSetting, delSetting } from './db.js';
import { parseICS, expandEvents } from './ics.js';

const TIMEOUT_MS = 30000;
const XMLNS_D = 'DAV:';
const XMLNS_C = 'urn:ietf:params:xml:ns:caldav';

// ---------- low level ---------------------------------------------------------

function authHeaders(extra = {}) {
  const headers = { 'User-Agent': 'Daydeck/1.0 (personal CalDAV sync)', Accept: '*/*;', ...extra };
  const user = setting('caldav_user');
  const token = setting('caldav_token');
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
  const insecure = setting('caldav_insecure') === '1';
  return rawDav(method, url, body, authHeaders(headers), insecure);
}

function decodeEntities(s) {
  return String(s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&amp;/g, '&');
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Split a multistatus XML body into one object per response element.
// Radicale emits default-namespace XML (<response>), other servers <D:response>.
// Match any (or no) namespace prefix everywhere.
function parseMultiStatus(xml) {
  const src = String(xml);
  const responses = [];
  const re = new RegExp(`<(?:[A-Za-z][\\w.-]*:)?response\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z][\\w.-]*:)?response>`, 'gi');
  for (const m of src.matchAll(re)) {
    const chunk = m[1];
    const tag = (name) => {
      const r = new RegExp(`<(?:[A-Za-z][\\w.-]*:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z][\\w.-]*:)?${name}>`, 'i');
      const mm = chunk.match(r);
      return mm ? decodeEntities(mm[1]).trim() : null;
    };
    const status = (chunk.match(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?status[^>]*>[\\s\\S]*?(\\d{3})`, 'i')) || [])[1];
    responses.push({
      href: tag('href'),
      status: status ? Number(status) : 200,
      etag: tag('getetag'),
      displayname: tag('displayname'),
      resourcetype: (chunk.match(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?resourcetype[^>]*>([\\s\\S]*?)</(?:[A-Za-z][\\w.-]*:)?resourcetype>`, 'i')) || [])[1] || '',
      calendarData: tag('calendar-data'),
    });
  }
  // Root-level sync-token lives outside any response element.
  const first = src.search(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?response[\\s>]`, 'i'));
  const outside = first < 0 ? src : src.slice(0, first);
  const syncToken = (outside.match(new RegExp(`<(?:[A-Za-z][\\w.-]*:)?sync-token[^>]*>([\\s\\S]*?)</(?:[A-Za-z][\\w.-]*:)?sync-token>`, 'i')) || [])[1];
  return { responses, syncToken: syncToken ? decodeEntities(syncToken).trim() : null };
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

export function saveCaldavAccount({ url, user, token, insecure }) {
  if (url) setSetting('caldav_url', String(url).trim().replace(/\/+$/, ''));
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
  const tx = db.transaction(() => {
    for (const c of db.prepare("SELECT id FROM calendars WHERE kind = 'caldav'").all()) {
      db.prepare('DELETE FROM events WHERE calendar_id = ?').run(c.id);
      db.prepare('DELETE FROM caldav_items WHERE calendar_id = ?').run(c.id);
      db.prepare('DELETE FROM calendars WHERE id = ?').run(c.id);
    }
  });
  tx();
  return { ok: true };
}

// ---------- discovery -----------------------------------------------------------

const PROP_CALENDARS = `<?xml version="1.0"?><D:propfind xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:prop><D:displayname/><D:resourcetype/><C:calendar-color/></D:prop></D:propfind>`;

// depth-0 probe: where do this account's calendars actually live?
const PROP_HOME_PROBE = `<?xml version="1.0"?><D:propfind xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:prop><D:resourcetype/><C:calendar-home-set/><D:current-user-principal/></D:prop></D:propfind>`;

// Extract <href>…</href> from inside a property element (e.g. calendar-home-set).
function hrefInside(xml, name) {
  const m = String(xml).match(new RegExp(`<(?:[\\w.-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, 'i'));
  if (!m) return null;
  const h = m[1].match(/<(?:[\w.-]+:)?href[^>]*>([\s\S]*?)</i);
  return h ? decodeEntities(h[1]).trim() : null;
}

/**
 * Resolve the calendar home collection from the configured URL. Handles the
 * three shapes users actually paste:
 *   .../remote.php/dav/                (Nextcloud/openCloud dav root)
 *   .../principals/users/jane/         (principal, what openCloud "shows")
 *   .../dav/calendars/jane/            (home) or a Radicale user home
 * Falls back to the URL itself (plain PROPFIND Depth 1).
 */
async function resolveCalendarHome(base) {
  const probe = async (url) => {
    const { res, text } = await dav('PROPFIND', url, PROP_HOME_PROBE, {
      Depth: '0',
      'Content-Type': 'application/xml',
    });
    return res.status === 207 || res.status === 200 || res.status === 424 ? text : null;
  };
  let text = await probe(base);
  let home = text && hrefInside(text, 'calendar-home-set');
  if (!home && text) {
    const principal = hrefInside(text, 'current-user-principal');
    if (principal) {
      const purl = joinUrl(base, principal);
      if (purl.replace(/\/+$/, '') !== base.replace(/\/+$/, '')) {
        const ptext = await probe(purl);
        home = ptext && hrefInside(ptext, 'calendar-home-set');
      }
    }
  }
  return home ? joinUrl(base, home) : null;
}

/**
 * PROPFIND the configured principal URL (the "CalDAV URL" openCloud shows in
 * its account settings) and upsert a calendars row per calendar collection.
 * Returns the upserted rows.
 */
export async function discoverCalendars(allowCreate = true) {
  const base = setting('caldav_url');
  if (!base) throw new Error('No CalDAV account configured');
  // Try the resolved calendar home first, then the raw URL as-is.
  let target = base;
  try {
    const home = await resolveCalendarHome(base);
    if (home && home.replace(/\/+$/, '') !== base.replace(/\/+$/, '')) target = home;
    else if (!home && /\/remote\.php\/dav\/?$/i.test(base) && setting('caldav_user')) {
      // sabre fallback: home is /remote.php/dav/calendars/<user>/
      target = base.replace(/\/+$/, '') + `/calendars/${encodeURIComponent(setting('caldav_user'))}/`;
    }
  } catch {
    /* probe failures fall back to the raw URL */
  }
  let { res, text } = await dav('PROPFIND', target, PROP_CALENDARS, {
    Depth: '1',
    'Content-Type': 'application/xml',
  });
  // The CalDAV address openCloud shows is often just the server root; the
  // actual dav endpoint lives under /remote.php/dav. Retry there on failure.
  if ((res.status === 404 || res.status === 405) && !/\/remote\.php\//.test(target)) {
    const retryTarget = `${target.replace(/\/+$/, '')}/remote.php/dav/`;
    const retry = await dav('PROPFIND', retryTarget, PROP_CALENDARS, {
      Depth: '1',
      'Content-Type': 'application/xml',
    });
    if (retry.res.status === 207 || retry.res.status === 200) {
      res = retry.res;
      text = retry.text;
      target = retryTarget;
    }
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('Authentication failed (401) — check user and app token');
  }
  if (res.status === 400 && base.startsWith('http://')) {
    throw new Error('This calendar server speaks HTTPS — use an https:// URL instead of http://');
  }
  if (res.status === 404 || res.status === 405) {
    throw new Error(
      `The URL is not a CalDAV endpoint (HTTP ${res.status} at ${target}). For openCloud/Nextcloud use the address ending in /remote.php/dav (shown under Settings → CalDAV).`
    );
  }
  if (res.status !== 207 && res.status !== 200) {
    throw new Error(`CalDAV discovery failed: HTTP ${res.status}`);
  }
  const { responses } = parseMultiStatus(text);
  const out = [];
  const getRow = db.prepare('SELECT * FROM calendars WHERE url = ?');
  const ins = db.prepare("INSERT INTO calendars (name, url, color, kind) VALUES (?, ?, ?, 'caldav')");
  const upd = db.prepare('UPDATE calendars SET name = ? WHERE id = ?');
  for (const r of responses) {
    if (!r.href) continue;
    const isCalendar = /calendar/.test(r.resourcetype);
    if (!isCalendar) continue;
    const url = joinUrl(base, r.href);
    if (url === base) continue; // the home set itself
    const seg = decodeURIComponent(r.href.replace(/\/+$/, '').split('/').pop() || 'Calendar');
    const name = r.displayname || decodeEntities(seg);
    const existing = getRow.get(url);
    if (existing) {
      if (existing.name !== name) upd.run(name, existing.id);
      out.push(getRow.get(url));
    } else {
      const used = new Set(db.prepare('SELECT color FROM calendars').all().map((x) => x.color));
      const colors = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#a855f7', '#ec4899', '#84cc16'];
      const color = colors.find((c) => !used.has(c)) || colors[0];
      const info = ins.run(name, url, color);
      out.push(getRow.get(info.lastInsertRowid !== undefined ? info.lastInsertRowid : url) || { id: info.lastInsertRowid, name, url });
    }
  }
  if (out.length === 0 && allowCreate) {
    // Home exists but holds no calendars (a brand-new openCloud account):
    // create a default Personal collection once, then discover again.
    const created = await tryMkcalendar(`${target.replace(/\/+$/, '')}/personal`, 'Personal');
    if (created) return discoverCalendars(false);
  }
  if (out.length === 0) {
    throw new Error(
      'Connected — but the account has no calendars yet. Create one first (openCloud web → Calendar → New calendar, or any CalDAV client), then run Re-discover.'
    );
  }
  return out.filter(Boolean);
}

async function tryMkcalendar(url, displayname) {
  const body = `<?xml version="1.0"?><C:mkcalendar xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:prop><D:displayname>${escapeXml(displayname)}</D:displayname></D:prop></C:mkcalendar>`;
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

function reportBody(token, limit = true) {
  return `<?xml version="1.0"?><D:sync-collection xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:sync-token>${escapeXml(token || '')}</D:sync-token>${
    limit ? '<D:limit><D:nthreads>2</D:nthreads></D:limit>' : ''
  }<D:prop><D:getetag/><C:calendar-data/></D:prop></D:sync-collection>`;
}

const PROPFIND_ITEMS = `<?xml version="1.0"?><D:propfind xmlns:D="${XMLNS_D}" xmlns:C="${XMLNS_C}"><D:prop><D:getetag/><C:calendar-data/></D:prop></D:propfind>`;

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
  if (report.fallback) {
    // Server cannot do sync-collection: full PROPFIND of items instead.
    const { res, text } = await dav('PROPFIND', cal.url, PROPFIND_ITEMS, {
      Depth: '1',
      'Content-Type': 'application/xml',
    });
    if (res.status !== 207) throw new Error(`CalDAV PROPFIND failed: HTTP ${res.status}`);
    const all = parseMultiStatus(text);
    const tx = db.transaction(() => {
      const seen = new Set();
      for (const r of all.responses) {
        if (!r.href || !/\.ics$/i.test(r.href)) continue;
        const href = joinUrl(cal.url, r.href);
        seen.add(href);
        if (r.calendarData) upsertItem.run(cal.id, href, r.etag, r.calendarData);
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


// ---------- rebuild events rows from stored items ---------------------------------

/** Re-parse all stored VEVENTs for one calendar and refresh its events rows. */
export function rebuildFromItems(cal) {
  const now = Date.now();
  const W0 = now - 120 * 86400000; // show ~4 months back
  const W1 = now + 366 * 86400000; // and a year forward
  const items = db.prepare('SELECT * FROM caldav_items WHERE calendar_id = ?').all(cal.id);
  // Upsert keyed on (calendar_id, uid, start) so row ids survive syncs —
  // the client (and our own PATCH/DELETE right after a write) keeps valid ids.
  const getRow = db.prepare('SELECT id FROM events WHERE calendar_id = ? AND uid = ? AND start = ?');
  const updRow = db.prepare(
    'UPDATE events SET title = ?, description = ?, location = ?, end = ?, all_day = ?, href = ?, readonly = ? WHERE id = ?'
  );
  const insRow = db.prepare(
    'INSERT INTO events (uid, calendar_id, title, description, location, start, end, all_day, href, readonly) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const tx = db.transaction(() => {
    const keys = [];
    for (const it of items) {
      let parsed;
      try {
        parsed = parseICS(it.ical);
      } catch {
        continue;
      }
      for (const ev of parsed) {
        const recurring = !!(ev.rrule && ev.rrule.freq);
        const occs = recurring ? expandEvents([ev], W0, W1) : [ev];
        for (const o of occs) {
          keys.push(`${o.uid}\u0000${o.start}`);
          const existing = getRow.get(cal.id, o.uid, o.start);
          if (existing) {
            updRow.run(o.title, o.description, o.location, o.end, o.allDay ? 1 : 0, recurring ? null : it.href, recurring ? 1 : 0, existing.id);
          } else {
            insRow.run(o.uid, cal.id, o.title, o.description, o.location, o.start, o.end, o.allDay ? 1 : 0, recurring ? null : it.href, recurring ? 1 : 0);
          }
        }
      }
    }
    // Drop rows this calendar no longer has (deleted or moved events).
    const existing = db.prepare('SELECT id, uid, start FROM events WHERE calendar_id = ?').all(cal.id);
    const keep = new Set(keys);
    const delRow = db.prepare('DELETE FROM events WHERE id = ?');
    for (const row of existing) {
      if (!keep.has(`${row.uid}\u0000${row.start}`)) delRow.run(row.id);
    }
    const count = db.prepare('SELECT COUNT(*) AS n FROM events WHERE calendar_id = ?').get(cal.id).n;
    const stamp = new Date().toISOString();
    db.prepare('UPDATE calendars SET event_count = ?, last_synced_at = ?, last_error = NULL WHERE id = ?').run(count, stamp, cal.id);
    return count;
  });
  const total = tx();
  setSetting('calendar_synced_at', new Date().toISOString());
  setSetting('calendar_count', String(db.prepare('SELECT COUNT(*) AS n FROM events').get().n));
  return total;
}

// ---------- write (create / update / delete) ---------------------------------------

function foldIcsLine(line) {
  // RFC 5545 folding: max 75 octets per line, continuation lines start with a space.
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 74) return [line];
  const out = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const w = Buffer.byteLength(ch, 'utf8');
    if (curLen + w > 73) {
      out.push(cur);
      cur = ' ' + ch;
      curLen = w + 1;
    } else {
      cur += ch;
      curLen += w;
    }
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function escapeText(v) {
  return String(v)
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function icsUtc(d) {
  // normalizeEventInput yields "YYYY-MM-DDTHH:MM:SS" without zone — always UTC.
  const s = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(d) ? d + 'Z' : d;
  return new Date(s).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function icsDate(d) {
  // Accepts YYYY-MM-DD or ISO — emits basic-format DATE.
  const s = String(d).slice(0, 10);
  return s.replace(/-/g, '');
}

function buildVEvent(ev) {
  const lines = ['BEGIN:VEVENT', `UID:${ev.uid}`, `DTSTAMP:${icsUtc(Date.now())}`];
  if (ev.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${icsDate(ev.start)}`);
    // DTEND is exclusive for DATE values: next day after the (single-day) event.
    const startDay = new Date(`${String(ev.start).slice(0, 10)}T00:00:00Z`);
    lines.push(`DTEND;VALUE=DATE:${icsDate(new Date(startDay.getTime() + 86400000))}`);
  } else {
    lines.push(`DTSTART:${icsUtc(ev.start)}`);
    lines.push(`DTEND:${icsUtc(ev.end)}`);
  }
  lines.push(`SUMMARY:${escapeText(ev.title || '(no title)')}`);
  if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`);
  if (ev.location) lines.push(`LOCATION:${escapeText(ev.location)}`);
  lines.push('END:VEVENT');
  return lines;
}

function buildIcs(veventLines) {
  const head = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Daydeck//Daydeck 1.0//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  return [...head, ...veventLines, 'END:VCALENDAR'].flatMap(foldIcsLine).join('\r\n') + '\r\n';
}

const calStmt = db.prepare("SELECT * FROM calendars WHERE id = ? AND kind = 'caldav' AND enabled = 1");

function requireEditable(calendarId) {
  const cal = calStmt.get(calendarId);
  if (!cal) throw new Error('CalDAV calendar not found (pick a CalDAV calendar)');
  if (!caldavAccount().token_set) throw new Error('CalDAV account not configured');
  return cal;
}

function normalizeEventInput(body) {
  const title = String(body.title || '').trim();
  if (!title) throw new Error('Event title is required');
  const allDay = !!body.all_day;
  const start = String(body.start || '').slice(0, allDay ? 10 : 19);
  if (!start) throw new Error('Start date is required');
  let end = body.end ? String(body.end).slice(0, allDay ? 10 : 19) : '';
  if (!allDay) {
    if (!end) throw new Error('End time is required');
    if (new Date(end) <= new Date(start)) throw new Error('End must be after start');
  }
  return {
    title,
    all_day: allDay,
    start,
    end,
    description: String(body.description || '').trim(),
    location: String(body.location || '').trim(),
  };
}

/** Create a new VEVENT on a CalDAV calendar; returns the stored item href. */
export async function createEvent(calendarId, body) {
  const cal = requireEditable(calendarId);
  const ev = normalizeEventInput(body);
  const uid = `${crypto.randomUUID()}@daydeck`;
  const ical = buildIcs(buildVEvent({ ...ev, uid }));
  let { res } = await dav('POST', cal.url, ical, {
    'Content-Type': 'text/calendar; charset=utf-8',
    'If-None-Match': '*',
  });
  let href = res.headers.get('location');
  if (!(res.status === 201 || res.status === 204) || !href) {
    // POST unsupported by this server (or no Location header): PUT a generated href.
    href = `${cal.url.replace(/\/+$/, '')}/${crypto.randomUUID()}.ics`;
    const put = await dav('PUT', href, ical, { 'Content-Type': 'text/calendar; charset=utf-8' });
    if (!(put.res.status === 201 || put.res.status === 204)) {
      throw new Error(`Create failed: HTTP ${res.status} / HTTP ${put.res.status} ${String(put.text).slice(0, 120)}`);
    }
    res = put.res;
  }
  const abs = joinUrl(cal.url, href);
  upsertItem.run(cal.id, abs, res.headers.get('etag'), ical);
  rebuildFromItems(cal);
  return { ok: true, href: abs };
}

/**
 * Update a single (non-recurring) event. The stored raw item is rewritten so
 * UID and everything we do not touch (RRULE stays None here) survives.
 */
export async function updateEvent(eventId, body) {
  const row = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  if (!row) throw new Error('Event not found');
  const cal = requireEditable(row.calendar_id);
  if (row.readonly) throw new Error('Recurring events cannot be edited here');
  const item = db.prepare('SELECT * FROM caldav_items WHERE calendar_id = ? AND href = ?').get(cal.id, row.href);
  if (!item) throw new Error('Event no longer exists on the calendar');
  const ev = normalizeEventInput({ ...body, title: body.title !== undefined ? body.title : row.title });
  // Rebuild the VEVENT from the stored UID + the new fields. Only single
  // occurrences are editable (recurring rows are marked readonly), so nothing
  // beyond UID/DT*/text fields can get lost.
  const uidMatch = item.ical.match(/^UID:(\S+)/im);
  const uid = uidMatch ? uidMatch[1].trim() : row.uid;
  const ical = buildIcs(
    buildVEvent({
      uid,
      allDay: ev.all_day,
      start: ev.start,
      end: ev.end,
      title: ev.title,
      description: ev.description,
      location: ev.location,
    })
  );
  const put = await dav('PUT', row.href, ical, { 'Content-Type': 'text/calendar; charset=utf-8' });
  if (!(put.res.status === 204 || put.res.status === 201 || put.res.status === 200)) {
    throw new Error(`Update failed: HTTP ${put.res.status}`);
  }
  upsertItem.run(cal.id, row.href, put.res.headers.get('etag') || item.etag, ical);
  rebuildFromItems(cal);
  return { ok: true };
}

export async function deleteEvent(eventId) {
  const row = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
  if (!row) throw new Error('Event not found');
  const cal = requireEditable(row.calendar_id);
  if (row.readonly) throw new Error('Recurring events cannot be deleted here');
  const item = db.prepare('SELECT * FROM caldav_items WHERE calendar_id = ? AND href = ?').get(cal.id, row.href);
  const del = await dav('DELETE', row.href, undefined, {});
  if (!(del.res.status === 204 || del.res.status === 200 || del.res.status === 404)) {
    throw new Error(`Delete failed: HTTP ${del.res.status}`);
  }
  void item;
  db.prepare('DELETE FROM caldav_items WHERE calendar_id = ? AND href = ?').run(cal.id, row.href);
  rebuildFromItems(cal);
  return { ok: true };
}
