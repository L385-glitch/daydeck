// Runs the real relay locally (wrangler dev) and connects both sides to it.
//   npm run build:phone (main folder), then here: npm install && npm test
//   (Node 22 or newer, no Cloudflare account needed)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect, mailbox, newSecret, roomId, sealLetter } from '../server/src/phone/channel.js';

const PORT = 8799;
const relay = `http://127.0.0.1:${PORT}`;
const dev = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(PORT), '--ip', '127.0.0.1'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
});
let output = '';
dev.stdout.on('data', (d) => (output += d));
dev.stderr.on('data', (d) => (output += d));

const until = async (what, fn, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (await fn()) return;
  throw new Error(`timed out: ${what}`);
};
const side = (role, secret) => {
  const s = { got: [], states: [], mails: 0 };
  s.link = connect({ relay, secret, role, onMessage: (m) => s.got.push(m), onState: (x) => s.states.push(x), onMail: () => s.mails++ });
  return s;
};
const ready = (...sides) => until('both ready', () => sides.every((s) => s.link.state === 'ready'));
const raw = (room, role) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(`${relay.replace('http', 'ws')}/v1/room/${room}?role=${role}`);
    ws.binaryType = 'arraybuffer';
    ws.got = [];
    ws.onmessage = (e) => ws.got.push(e.data);
    ws.onopen = () => resolve(ws);
    ws.onerror = () => reject(new Error('no connection'));
  });
const test = async (name, fn) => {
  await fn();
  console.log(`✓ ${name}`);
};

console.warn = () => {}; // dropped connections are expected below
try {
  await until('relay started', () => fetch(`${relay}/v1/health`).then((r) => r.ok, () => false), 60_000);

  const secret = newSecret();
  const computer = side('computer', secret);
  let phone = side('phone', secret);

  await test('both sides connect and messages arrive in order, both ways', async () => {
    await ready(computer, phone);
    for (let i = 0; i < 50; i++) phone.link.send({ i });
    computer.link.send({ text: 'Grüezi 👋', big: 'x'.repeat(300_000) });
    await until('messages', () => computer.got.length === 50 && phone.got.length === 1);
    assert.deepEqual(computer.got.map((m) => m.i), [...Array(50).keys()]);
    assert.equal(phone.got[0].text, 'Grüezi 👋');
    assert.equal(phone.got[0].big.length, 300_000);
    computer.link.send({ big: 'ü'.repeat(2_000_000) }); // more than fits into one frame
    await until('big message', () => phone.got.length === 2);
    assert.equal(phone.got[1].big, 'ü'.repeat(2_000_000));
  });

  await test('a phone that leaves is noticed; a new connection works again', async () => {
    phone.link.close();
    await until('waiting', () => computer.link.state === 'waiting');
    assert.equal(computer.link.send({ lost: 1 }), false);
    phone = side('phone', secret);
    await ready(computer, phone);
    phone.link.send({ again: 1 });
    await until('message', () => computer.got.at(-1)?.again === 1);
  });

  await test('a second phone tab takes over, the first one stops', async () => {
    const second = side('phone', secret);
    await until('first stops', () => phone.link.state === 'replaced');
    await ready(computer, second);
    second.link.send({ from: 'second' });
    await until('message', () => computer.got.at(-1)?.from === 'second');
    phone = second;
  });

  await test('another secret meets nobody', async () => {
    const stranger = side('phone', newSecret());
    await until('waiting', () => stranger.link.state === 'waiting');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(stranger.link.state, 'waiting');
    stranger.link.close();
  });

  await test('someone in the room without the secret reads nothing and is not believed', async () => {
    const s = newSecret();
    const pc = side('computer', s);
    await until('waiting', () => pc.link.state === 'waiting');
    const spy = await raw(await roomId(s), 'phone');
    spy.send(JSON.stringify({ t: 'hello', n: 'AAAAAAAAAAAAAAAAAAAAAA' }));
    await until('sealed message', () => spy.got.some((d) => typeof d !== 'string'));
    assert.ok(!spy.got.filter((d) => typeof d !== 'string').some((d) => new TextDecoder().decode(d).includes('hi')));
    spy.send(new Uint8Array(40)); // counter 0, made-up contents
    await until('computer hangs up', () => pc.states.lastIndexOf('connecting') > 0);
    assert.ok(!pc.states.includes('ready'));
    assert.equal(pc.got.length, 0);
    pc.link.close();
    spy.close();
  });

  await test('a message lost while connecting: they start over instead of waiting for each other', async () => {
    const Real = globalThis.WebSocket;
    for (const lost of ['hello', 'first sealed message']) {
      for (const from of ['computer', 'phone']) {
        let left = 1;
        globalThis.WebSocket = class extends Real {
          send(data) {
            const is = typeof data === 'string' ? (data.includes('hello') ? 'hello' : '') : 'first sealed message';
            if (is === lost && this.url.includes(`role=${from}`) && left-- > 0) return;
            super.send(data);
          }
        };
        const s = newSecret();
        const [pc, ph] = [side('computer', s), side('phone', s)];
        const t0 = Date.now();
        await ready(pc, ph);
        assert.ok(left <= 0, 'nothing was lost');
        assert.ok(Date.now() - t0 < 8000);
        ph.link.send({ works: 1 });
        await until('message', () => pc.got.length === 1);
        pc.link.close();
        ph.link.close();
      }
    }
    globalThis.WebSocket = Real;
  });

  await test('recorded messages cannot be played back', async () => {
    const s = newSecret();
    const room = await roomId(s);
    // A relay that listens in: record what the real phone sends …
    const tap = await raw(room, 'computer');
    const real = side('phone', s);
    await until('hello', () => tap.got.some((d) => String(d).includes('hello')));
    tap.send(JSON.stringify({ t: 'hello', n: 'AAAAAAAAAAAAAAAAAAAAAA' }));
    await until('sealed', () => tap.got.some((d) => typeof d !== 'string'));
    const hello = tap.got.find((d) => String(d).includes('hello'));
    const sealed = tap.got.find((d) => typeof d !== 'string');
    real.link.close();
    tap.close();
    // … and send it to the real computer later.
    const pc = side('computer', s);
    await until('waiting', () => pc.link.state === 'waiting');
    const fake = await raw(room, 'phone');
    fake.send(hello);
    fake.send(sealed);
    await until('computer hangs up', () => pc.states.lastIndexOf('connecting') > 0);
    assert.ok(!pc.states.includes('ready'));
    pc.link.close();
    fake.close();
  });

  await test('mailbox: a letter waits for the other side, a new one replaces it, and it’s deleted once read', async () => {
    const s = newSecret();
    const [pc, ph] = [mailbox({ relay, secret: s, role: 'computer' }), mailbox({ relay, secret: s, role: 'phone' })];
    assert.equal(await pc.take(), null);
    const random = Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString('base64');
    const big = Array.from({ length: 40 }, (_, i) => i + random.slice(i)); // more than one stored piece
    assert.ok(await ph.put({ text: 'first', big: big.map((x, i) => x + Buffer.from(crypto.getRandomValues(new Uint8Array(40_000))).toString('base64') + i) }));
    assert.equal((await pc.take()).value.text, 'first');
    assert.ok(await ph.put({ text: 'second 👋' }));
    assert.equal(await ph.take(), null, 'the own letter isn’t for me');
    const phoneSide = side('phone', s);
    const old = await pc.take();
    assert.deepEqual(old.value, { text: 'second 👋' });
    assert.ok(await ph.put({ text: 'third' }));
    await pc.drop(old.id); // read the second, but the third is there by now
    assert.equal((await pc.take()).value.text, 'third');
    // Told about it: when connecting, and while connected.
    const computerSide = side('computer', s);
    await until('told when connecting', () => computerSide.mails === 1);
    assert.equal(phoneSide.mails, 0);
    assert.ok(await pc.put({ text: 'back' }));
    await until('told while connected', () => phoneSide.mails === 1);
    await pc.drop((await pc.take()).id);
    assert.equal(await pc.take(), null);
    assert.equal((await ph.take()).value.text, 'back', 'the other direction is separate');
    computerSide.link.close();
    phoneSide.link.close();
  });

  await test('mailbox: the relay can’t read, change or redirect a letter', async () => {
    const s = newSecret();
    const pc = mailbox({ relay, secret: s, role: 'computer' });
    const url = `${relay}/v1/room/${await roomId(s)}/letter?role=`;
    const send = (role, body) => fetch(url + role, { method: 'POST', body });
    const good = await sealLetter(s, 'phone', { text: 'Hand in lab report '.repeat(20) });
    assert.ok(!Buffer.from(good).includes('Hand in'));
    const changed = good.slice();
    changed[changed.length - 1] ^= 1;
    for (const bad of [changed, new Uint8Array(100), new Uint8Array(3), await sealLetter(s, 'computer', { a: 1 }), await sealLetter(newSecret(), 'phone', { a: 1 })]) {
      await send('phone', bad);
      assert.equal((await pc.take()).value, null);
    }
    await send('phone', good);
    assert.ok((await pc.take()).value.text);
    assert.equal((await send('phone', new Uint8Array(8_000_001))).status, 413);
    assert.equal((await fetch(url + 'phone', { method: 'DELETE' })).status, 405);
    assert.equal((await fetch(url + 'other')).status, 400);
    assert.equal((await fetch(url + 'computer')).headers.get('access-control-allow-origin'), '*'); // the Android app's page
  });

  await test('the relay refuses anything else', async () => {
    assert.equal((await fetch(`${relay}/v1/room/abc?role=phone`)).status, 404);
    assert.equal((await fetch(`${relay}/v1/room/${'a'.repeat(32)}?role=other`)).status, 400);
    assert.equal((await fetch(`${relay}/v1/room/${'a'.repeat(32)}?role=phone`)).status, 426);
    const ws = await raw('b'.repeat(32), 'phone');
    const closed = new Promise((r) => (ws.onclose = (e) => r(e.code)));
    ws.send('something else');
    assert.equal(await closed, 1009);
  });

  await test('the phone app is served, with its security headers', async () => {
    const res = await fetch(`${relay}/`);
    assert.match(await res.text(), /<div id="app">/);
    assert.match(res.headers.get('content-security-policy') || '', /default-src 'none'/);
  });

  computer.link.close();
  phone.link.close();
  console.log('All relay tests passed.');
} catch (e) {
  console.error(e);
  console.error(output.slice(-2000));
  process.exitCode = 1;
} finally {
  dev.kill();
}
