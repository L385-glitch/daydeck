// Daydeck phone relay — a Cloudflare Worker that connects a phone with its
// own computer (docs: README.md in this folder). Test version.
//
//   Phone  ── wss /v1/room/<id>?role=phone ──►  Room  ◄── wss …?role=computer ──  Computer
//
// One Room (a Durable Object) per pair. It passes frames from one side to the
// other. Everything but the opening "hello" is encrypted with a key only the two
// devices know (server/src/phone/channel.js); the room id is derived from that
// key and doesn't reveal it.
//
// Mailbox, for when the two aren't online together: at most one letter per
// direction, also encrypted by the devices. A new one replaces the old one. It's
// deleted once it was fetched, or after 30 days.
//   POST /v1/room/<id>/letter?role=phone            leave a letter for the computer
//   GET  /v1/room/<id>/letter?role=phone            the letter for the phone (204: none)
//   POST /v1/room/<id>/letter?role=phone&got=<nr>   the phone has it, delete it
import { DurableObject } from 'cloudflare:workers';

const ROOM_RE = /^\/v1\/room\/([0-9a-f]{32})(\/letter)?$/;
const ROLES = ['computer', 'phone'];
const MAX_FRAME = 1_000_000; // bytes of one encrypted message
const MAX_HELLO = 200;
const MAX_LETTER = 8_000_000;
const PIECE = 1_000_000; // a stored value can have up to 2 MB
const KEEP_MS = 30 * 86_400_000;
// The Android app's page has another address (https://localhost). Letters are encrypted, and nothing here uses cookies.
const HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-Letter', 'Cache-Control': 'no-store' };
const other = (role) => (role === 'phone' ? 'computer' : 'phone');

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/v1/health') return Response.json({ ok: true, name: 'daydeck-phone-relay' });
    const [, room, letter] = url.pathname.match(ROOM_RE) || [];
    if (!room) return Response.json({ error: 'not found' }, { status: 404 });
    if (!ROLES.includes(url.searchParams.get('role'))) return Response.json({ error: 'invalid role' }, { status: 400 });
    if (letter) {
      if (!['GET', 'POST'].includes(request.method)) return new Response(null, { status: 405, headers: HEADERS });
      if (Number(request.headers.get('Content-Length')) > MAX_LETTER) return new Response(null, { status: 413, headers: HEADERS });
    } else if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return Response.json({ error: 'expected a WebSocket' }, { status: 426 });
    return env.ROOM.get(env.ROOM.idFromName(room)).fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Answered by Cloudflare without waking the room, so idle pairs cost next to nothing.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  fetch(request) {
    const url = new URL(request.url);
    const role = url.searchParams.get('role');
    if (url.pathname.endsWith('/letter')) return this.letter(request, role, url.searchParams.get('got'));
    const { 0: client, 1: server } = new WebSocketPair();
    // One connection per side: a new one takes over (e.g. the phone moved from wifi to mobile data).
    for (const old of this.ctx.getWebSockets(role)) old.close(4001, 'replaced');
    this.ctx.acceptWebSocket(server, [role]);
    const peer = this.peerOf(role);
    if (peer) {
      say(server, true);
      say(peer, true);
    }
    // Not awaited: the connection shouldn't wait for it.
    this.ctx.storage.get(`for ${role}`).then((info) => info && mail(server));
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------- mailbox ----------

  async letter(request, role, got) {
    const { storage } = this.ctx;
    if (request.method === 'GET') {
      const info = await storage.get(`for ${role}`);
      if (!info) return new Response(null, { status: 204, headers: HEADERS });
      const pieces = [];
      for (let i = 0; i < info.pieces; i++) pieces.push(await storage.get(`for ${role} ${i}`));
      return new Response(new Blob(pieces), { headers: { ...HEADERS, 'Content-Type': 'application/octet-stream', 'X-Letter': info.id } });
    }
    if (got !== null) {
      // Only the one it read: a newer one may have arrived since.
      if ((await storage.get(`for ${role}`))?.id === got) await this.throwAway(role);
      return new Response(null, { status: 204, headers: HEADERS });
    }
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_LETTER) return new Response(null, { status: 413, headers: HEADERS });
    const to = other(role);
    const before = (await storage.get(`for ${to}`))?.pieces || 0;
    const pieces = Math.ceil(bytes.length / PIECE);
    const at = Date.now();
    await storage.transaction(async (tx) => {
      for (let i = 0; i < pieces; i++) await tx.put(`for ${to} ${i}`, bytes.slice(i * PIECE, (i + 1) * PIECE));
      for (let i = pieces; i < before; i++) await tx.delete(`for ${to} ${i}`);
      await tx.put(`for ${to}`, { id: crypto.randomUUID(), pieces, at });
    });
    if ((await storage.getAlarm()) === null) await storage.setAlarm(at + KEEP_MS);
    const there = this.open(to);
    if (there) mail(there);
    return new Response(null, { status: 204, headers: HEADERS });
  }

  async throwAway(role) {
    const { storage } = this.ctx;
    const info = await storage.get(`for ${role}`);
    if (!info) return;
    if (!(await storage.get(`for ${other(role)}`))) {
      await storage.deleteAlarm();
      return storage.deleteAll();
    }
    await storage.delete([`for ${role}`, ...Array.from({ length: info.pieces }, (_, i) => `for ${role} ${i}`)]);
  }

  /** Letters nobody fetched for 30 days. */
  async alarm() {
    let next = null;
    for (const role of ROLES) {
      const info = await this.ctx.storage.get(`for ${role}`);
      if (!info) continue;
      const end = info.at + KEEP_MS;
      if (end <= Date.now()) await this.throwAway(role);
      else next = Math.min(next ?? end, end);
    }
    if (next) await this.ctx.storage.setAlarm(next);
  }

  // ---------- connections ----------

  webSocketMessage(ws, data) {
    const [role] = this.ctx.getTags(ws);
    if (ws !== this.open(role)) return; // was replaced
    const ok = typeof data === 'string' ? data.length <= MAX_HELLO && data.startsWith('{"t":"hello"') : data.byteLength <= MAX_FRAME;
    if (!ok) return ws.close(1009, 'message not accepted');
    try {
      this.peerOf(role)?.send(data);
    } catch {
      /* the other side is just leaving: it says so in webSocketClose */
    }
  }

  webSocketClose(ws, code) {
    this.left(ws);
    try {
      ws.close(code >= 3000 && code < 5000 ? code : 1000);
    } catch {
      /* already closed */
    }
  }
  webSocketError(ws) {
    this.left(ws);
  }

  left(ws) {
    const [role] = this.ctx.getTags(ws);
    const now = this.open(role);
    if (now && now !== ws) return; // replaced by a newer connection: still there
    const peer = this.peerOf(role);
    if (peer) say(peer, false);
  }

  /** The current connection of a side (the newest one that's open). */
  open(role) {
    return this.ctx.getWebSockets(role).find((ws) => ws.readyState === WebSocket.OPEN) ?? null;
  }
  peerOf(role) {
    return this.open(other(role));
  }
}

/** Tell one side whether the other is connected. */
function say(ws, on) {
  try {
    ws.send(JSON.stringify({ t: 'peer', on }));
  } catch {
    /* leaving */
  }
}

/** Tell one side that there's a letter for it. */
function mail(ws) {
  try {
    ws.send('{"t":"mail"}');
  } catch {
    /* leaving: told again when it's back */
  }
}
