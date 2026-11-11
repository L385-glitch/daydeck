// Fake openCloud + Radicale CalDAV endpoint for tests.
// openCloud proxies /caldav/* and /.well-known/caldav to Radicale (X-Script-Name: /caldav),
// authenticating with Basic auth (username + app token).
import http from 'node:http';
import crypto from 'node:crypto';

export function startFake({ user = 'luca', token = 'app-token-123' } = {}) {
  const home = `/caldav/${user}/`;
  const cols = new Map(); // path -> { props, items: Map(name -> {ical, etag}) }
  const log = []; // sync log: { v, col, name }
  let version = 1;
  const requests = [];

  const addCol = (id, props) => cols.set(`${home}${id}/`, { props, items: new Map() });
  addCol('9f3c1a2e-personal', { displayname: 'Personal', color: '#FF2968FF', comps: ['VEVENT', 'VTODO'] });
  addCol('tasks', { displayname: 'Tasks', comps: ['VTODO'] });
  const contacts = `${home}contacts/`;

  const etagOf = (s) => `"${crypto.createHash('md5').update(s).digest('hex')}"`;
  const put = (colPath, name, ical) => {
    const c = cols.get(colPath);
    const it = { ical, etag: etagOf(ical + version) };
    c.items.set(name, it);
    log.push({ v: ++version, col: colPath, name });
    return it;
  };
  const del = (colPath, name) => {
    cols.get(colPath).items.delete(name);
    log.push({ v: ++version, col: colPath, name });
  };

  const ms = (inner) =>
    `<?xml version='1.0' encoding='utf-8'?>\n<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CS="http://calendarserver.org/ns/" xmlns:ICAL="http://apple.com/ns/ical/">${inner}</multistatus>`;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  // Missing properties first (404 propstat) to catch status parsing mistakes.
  const resp = (href, okProps, missing = '') =>
    `<response><href>${href}</href>${missing ? `<propstat><prop>${missing}</prop><status>HTTP/1.1 404 Not Found</status></propstat>` : ''}<propstat><prop>${okProps}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const path = decodeURIComponent(url.pathname);
      requests.push({ method: req.method, path, headers: req.headers, body });
      const send = (status, text = '', headers = {}) => {
        res.writeHead(status, { 'Content-Type': 'text/xml; charset=utf-8', ...headers });
        res.end(text);
      };

      // openCloud itself (web UI / files WebDAV) — not the calendar.
      if (path === '/' || path === '') return req.method === 'GET' ? send(200, '<html>openCloud</html>', { 'Content-Type': 'text/html' }) : send(405);
      if (path.startsWith('/remote.php/')) return send(207, ms(resp('/remote.php/dav/spaces/', '<resourcetype><collection/></resourcetype>')));

      if (!path.startsWith('/caldav') && !path.startsWith('/.well-known/caldav')) return send(404);
      const auth = req.headers.authorization || '';
      if (auth !== 'Basic ' + Buffer.from(`${user}:${token}`).toString('base64')) return send(401, '', { 'WWW-Authenticate': 'Basic realm="openCloud"' });

      if (path.startsWith('/.well-known/caldav')) return send(301, '', { Location: '/caldav/' });
      if (req.method === 'POST') return send(405);
      if (/<limit>/.test(body) && !/nresults/.test(body)) return send(400, 'bad limit'); // sabre-style strictness

      if (req.method === 'PROPFIND') {
        const depth = req.headers.depth || '1';
        if (path === '/caldav/' || path === '/caldav') {
          return send(207, ms(resp('/caldav/', `<resourcetype><collection/></resourcetype><current-user-principal><href>${home}</href></current-user-principal>`, '<C:calendar-home-set/>')));
        }
        const colEntry = (p, c) =>
          resp(
            p,
            `<resourcetype><collection/><C:calendar/></resourcetype><displayname>${esc(c.props.displayname)}</displayname>${
              c.props.color ? `<ICAL:calendar-color>${c.props.color}</ICAL:calendar-color>` : ''
            }<C:supported-calendar-component-set>${c.props.comps.map((x) => `<C:comp name="${x}" />`).join('')}</C:supported-calendar-component-set>`,
            c.props.color ? '' : '<ICAL:calendar-color/>'
          );
        if (path === home) {
          let out = resp(home, `<resourcetype><principal/><collection/></resourcetype><current-user-principal><href>${home}</href></current-user-principal><C:calendar-home-set><href>${home}</href></C:calendar-home-set>`, '<displayname/>');
          if (depth === '1') {
            for (const [p, c] of cols) out += colEntry(p, c);
            out += resp(contacts, '<resourcetype><collection/><CR:addressbook xmlns:CR="urn:ietf:params:xml:ns:carddav"/></resourcetype><displayname>Contacts</displayname>');
          }
          return send(207, ms(out));
        }
        if (cols.has(path)) return send(207, ms(colEntry(path, cols.get(path))));
        return send(404);
      }

      if (req.method === 'MKCALENDAR') {
        if (cols.has(path)) return send(405);
        cols.set(path.endsWith('/') ? path : path + '/', { props: { displayname: (body.match(/displayname>([^<]*)</) || [])[1] || 'New', comps: ['VEVENT'] }, items: new Map() });
        return send(201, '');
      }

      // item-level operations
      const m = path.match(/^(.*\/)([^/]+\.ics)$/);
      if (req.method === 'REPORT') {
        const c = cols.get(path);
        if (!c) return send(404);
        const itemResp = (name, it) => resp(`${path}${name}`, `<getetag>${it.etag}</getetag><C:calendar-data>${esc(it.ical)}</C:calendar-data>`);
        if (/sync-collection/.test(body)) {
          const tok = (body.match(/<D:sync-token>([^<]*)<\/D:sync-token>/) || [])[1] || '';
          let since = 0;
          if (tok) {
            const n = tok.match(/sync\/(\d+)$/);
            if (!n) return send(403, ms('<error><valid-sync-token/></error>'));
            since = +n[1];
          }
          let out = '';
          if (!since) for (const [name, it] of c.items) out += itemResp(name, it);
          else {
            const names = [...new Set(log.filter((l) => l.col === path && l.v > since).map((l) => l.name))];
            for (const name of names) {
              const it = c.items.get(name);
              out += it ? itemResp(name, it) : `<response><href>${path}${name}</href><status>HTTP/1.1 404 Not Found</status></response>`;
            }
          }
          return send(207, ms(out + `<sync-token>http://radicale.org/ns/sync/${version}</sync-token>`));
        }
        if (/calendar-query/.test(body)) {
          let out = '';
          for (const [name, it] of c.items) out += itemResp(name, it);
          return send(207, ms(out));
        }
        return send(400);
      }
      if (!m || !cols.has(m[1])) return send(404);
      const [, colPath, name] = m;
      const existing = cols.get(colPath).items.get(name);
      if (req.method === 'GET') return existing ? send(200, existing.ical, { ETag: existing.etag, 'Content-Type': 'text/calendar' }) : send(404);
      if (req.method === 'PUT') {
        if (req.headers['if-none-match'] === '*' && existing) return send(412);
        if (req.headers['if-match'] && (!existing || existing.etag !== req.headers['if-match'])) return send(412);
        if (/^METHOD:/m.test(body)) return send(403, 'METHOD not allowed in calendar object');
        if (!/BEGIN:VCALENDAR/.test(body)) return send(400);
        const it = put(colPath, name, body);
        return send(existing ? 204 : 201, '', { ETag: it.etag });
      }
      if (req.method === 'DELETE') {
        if (!existing) return send(404);
        if (req.headers['if-match'] && existing.etag !== req.headers['if-match']) return send(412);
        del(colPath, name);
        return send(204);
      }
      return send(405);
    });
  });

  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        user,
        token,
        home,
        personal: `${home}9f3c1a2e-personal/`,
        cols,
        requests,
        put,
        del,
        close: () => server.close(),
      })
    )
  );
}
