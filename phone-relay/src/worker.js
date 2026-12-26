// Daydeck phone relay — a Cloudflare Worker that connects a phone with its
// own computer (docs: README.md in this folder). Test version.
//
//   Phone  ── wss /v1/room/<id>?role=phone ──►  Room  ◄── wss …?role=computer ──  Computer
//
// One Room (a Durable Object) per pair. It passes frames from one side to the
// other and stores nothing. Everything but the opening "hello" is encrypted
// with a key only the two devices know (server/src/phone/channel.js); the room id is
// derived from that key and doesn't reveal it.
import { DurableObject } from 'cloudflare:workers';

const ROOM_RE = /^\/v1\/room\/([0-9a-f]{32})$/;
const ROLES = ['computer', 'phone'];
const MAX_FRAME = 1_000_000; // bytes of one encrypted message
const MAX_HELLO = 200;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/v1/health') return Response.json({ ok: true, name: 'daydeck-phone-relay' });
    const room = url.pathname.match(ROOM_RE)?.[1];
    if (!room) return Response.json({ error: 'not found' }, { status: 404 });
    if (!ROLES.includes(url.searchParams.get('role'))) return Response.json({ error: 'invalid role' }, { status: 400 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return Response.json({ error: 'expected a WebSocket' }, { status: 426 });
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
    const role = new URL(request.url).searchParams.get('role');
    const { 0: client, 1: server } = new WebSocketPair();
    // One connection per side: a new one takes over (e.g. the phone moved from wifi to mobile data).
    for (const old of this.ctx.getWebSockets(role)) old.close(4001, 'replaced');
    this.ctx.acceptWebSocket(server, [role]);
    const peer = this.peerOf(role);
    if (peer) {
      say(server, true);
      say(peer, true);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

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
    return this.open(role === 'phone' ? 'computer' : 'phone');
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
