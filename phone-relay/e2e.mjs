// The whole chain with the real parts: a Daydeck server with a new database,
// the relay (wrangler dev) and the phone app in a phone-size browser.
//   npm run build && npm run build:phone   (main folder)
//   cd phone-relay && npm ci && npm i --no-save playwright && npx playwright install chromium
//   node e2e.mjs [folder for screenshots]
// CHROME=/path/to/chrome uses that browser instead of Playwright's.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import qrcode from '../node_modules/qrcode-generator/dist/qrcode.mjs';

const RELAY = 'http://127.0.0.1:8797';
const PC = 'http://127.0.0.1:3997';
const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daydeck-e2e-'));
const root = path.resolve(import.meta.dirname, '..');
const running = new Set();
const start = (args, cwd, env = {}) => {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: process.env.DEBUG ? 'inherit' : 'ignore' });
  running.add(p);
  return p;
};
const stop = (p) => new Promise((r) => (running.delete(p), p.once('exit', r), p.kill()));
const until = async (what, fn, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await Promise.resolve().then(fn).catch(() => false)) return;
  throw new Error(`timed out: ${what}`);
};
const startRelay = () => start(['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', '8797', '--ip', '127.0.0.1'], import.meta.dirname, { CI: '1' });
const startPc = () => start(['server/src/index.js'], root, { DATA_DIR: dataDir, PORT: '3997', HOST: '127.0.0.1', DAYDECK_PHONE: '1', DAYDECK_PHONE_RELAY: RELAY, DAYDECK_FEEDBACK_URL: 'off', LOG_LEVEL: 'warn' });
const pc = async (method, url, body) => (await fetch(PC + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) })).json();
/** What the phone's camera sees: a short film of the QR code on a grey desk (Chrome plays it as its camera). */
const film = path.join(dataDir, 'camera.y4m');
function filmCode(text) {
  const [W, H, px] = [640, 480, 7];
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const [left, top] = [Math.floor((W - n * px) / 2), Math.floor((H - n * px) / 2)];
  const y = Buffer.alloc(W * H, 120);
  for (let r = -4 * px; r < (n + 4) * px; r++)
    for (let c = -4 * px; c < (n + 4) * px; c++) {
      const [row, col] = [Math.floor(r / px), Math.floor(c / px)];
      const dark = row >= 0 && col >= 0 && row < n && col < n && q.isDark(row, col);
      if (top + r >= 0 && top + r < H) y[(top + r) * W + left + c] = dark ? 40 : 215;
    }
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, Buffer.alloc((W * H) / 2, 128)]);
  fs.writeFileSync(film, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]));
}
const seen = []; // what the pages wrote to the console, shown when something fails
const step = (s) => console.log(`✓ ${s}`);

let browser;
try {
  let relay = startRelay();
  let server = startPc();
  await until('servers', async () => (await fetch(`${RELAY}/v1/health`)).ok && (await fetch(`${PC}/api/ping`)).ok, 60_000);
  await pc('PUT', '/api/modules', { enabled: ['notes', 'work'], setup_done: true });
  const today = new Date().toLocaleDateString('sv');
  await pc('POST', '/api/tasks', { title: 'Hand in lab report', due: today });
  await pc('POST', '/api/tasks', { title: 'Read chapter 6', due: today });

  browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${film}`] });
  const errors = [];
  const watch = (page, who) => {
    page.on('console', (m) => seen.push(`${who}: ${m.text()}`.slice(0, 400)));
    page.on('worker', (w) => seen.push(`${who}: worker ${w.url().split('/').pop()}`));
    page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/WebSocket connection|ERR_CONNECTION|Failed to load resource|NoModificationAllowedError|removeVfs/.test(m.text()) && errors.push(`${who}: ${m.text()}`));
  };
  const desk = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  const phoneContext = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36' });
  const phone = await phoneContext.newPage();
  watch(desk, 'computer');
  watch(phone, 'phone');
  const shot = (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const phoneTasks = async () => (await phone.goto(`${RELAY}/#/tasks`), phone.getByText('Hand in lab report').first().waitFor());

  // The phone without a computer, then with a damaged link.
  await phone.goto(RELAY);
  await phone.getByText('Connect this phone').waitFor();
  await phone.getByRole('textbox').fill('https://example.com/#k=abc');
  await phone.getByRole('button', { name: 'Connect' }).click();
  await phone.getByText('not the whole link').waitFor();
  await shot(phone, '1-phone-start');

  // Pair with the code from Settings.
  await desk.goto(`${PC}/#/settings`);
  await desk.getByRole('button', { name: 'Phone (test)' }).click();
  await desk.getByRole('button', { name: 'Connect phone' }).click();
  await desk.getByText('Waiting for your phone').waitFor();
  await desk.waitForTimeout(400);
  await shot(desk, '2-computer-qr');
  const { pairing } = await pc('GET', '/api/phone');
  filmCode('https://example.com/some-other-code');
  await phone.reload();
  await phone.getByRole('button', { name: 'Scan QR code' }).click();
  await phone.getByText('not the one from Daydeck').waitFor({ timeout: 15_000 });
  await shot(phone, '2-phone-scanner');
  await phone.getByRole('button', { name: 'Cancel' }).click();
  filmCode(pairing.url);
  await phone.getByRole('button', { name: 'Scan QR code' }).click();
  await phone.getByText('Hand in lab report').first().waitFor({ timeout: 30_000 });
  await desk.getByText('Connected, everything is synced').waitFor();
  assert.ok(!phone.url().includes('k='), 'the code is gone from the address');
  await phone.waitForTimeout(800);
  await shot(phone, '3-phone-today');
  await shot(desk, '4-computer-connected');
  await phone.goto(pairing.url); // the old link again, e.g. from the history
  await phone.getByRole('button', { name: 'Keep the connection' }).click();
  await phone.getByText('Hand in lab report').first().waitFor();
  step('scanned the QR code and paired; the phone shows the computer’s Daydeck');

  const thief = await (await browser.newContext()).newPage();
  await thief.goto(pairing.url);
  await thief.getByText('didn’t answer').waitFor({ timeout: 45_000 });
  await thief.close();
  step('the used code is worthless');

  await phoneTasks();
  await shot(phone, '5-phone-tasks');
  const add = (title) => phone.evaluate((title) => document.querySelector('main input')?.focus() ?? title, title).then(async () => {
    const box = phone.locator('main input[type=text], main input:not([type])').first();
    await box.fill(title);
    await box.press('Enter');
  });
  await add('Bought on the bus');
  await until('task on the computer', async () => (await pc('GET', '/api/tasks')).some((x) => x.title === 'Bought on the bus'));
  await pc('POST', '/api/tasks', { title: 'Added on the computer', due: today });
  const t0 = Date.now();
  await phone.getByText('Added on the computer').first().waitFor({ timeout: 25_000 });
  const toPhone = Date.now() - t0;
  await desk.goto(`${PC}/#/tasks`);
  await desk.getByText('Added on the computer').first().waitFor();
  await desk.waitForTimeout(2500);
  await add('Seen on the computer today');
  const t1 = Date.now();
  await desk.getByText('Seen on the computer').first().waitFor({ timeout: 25_000 });
  const toDesk = Date.now() - t1;
  assert.ok(toPhone < 1500 && toDesk < 3000, `too slow: ${toPhone} ms to the phone, ${toDesk} ms to the computer`);
  step(`changes go both ways, quickly (${toPhone} ms to the phone, ${toDesk} ms to the computer)`);

  // Everything from the phone's own copy.
  const status = async () => (await pc('GET', '/api/phone')).phones[0];
  await until('synced', async () => (await status()).syncing && (await status()).waiting === 0);

  // The computer is switched off.
  await stop(server);
  await phone.waitForTimeout(4000);
  await add('Added while the computer was off today');
  await phone.getByText('Added while the computer was off').first().waitFor();
  await phone.reload();
  await phone.getByText('Added while the computer was off').first().waitFor({ timeout: 20_000 });
  await phone.waitForTimeout(300);
  await shot(phone, '6-phone-computer-off');
  // The phone comes back when Daydeck on the computer is already open.
  await phone.goto('about:blank');
  server = startPc();
  await until('computer is back', async () => (await fetch(`${PC}/api/ping`)).ok);
  await desk.goto(`${PC}/#/tasks`);
  await desk.reload();
  await desk.getByText('Hand in lab report').first().waitFor();
  await desk.waitForTimeout(1000);
  await phoneTasks();
  const t2 = Date.now();
  await desk.getByText('Added while the computer was off').first().waitFor({ timeout: 60_000 });
  const back = Date.now() - t2;
  assert.ok(back < 6000, `too slow after the start: ${back} ms`);
  await until('queued task arrives', async () => (await pc('GET', '/api/tasks')).filter((x) => x.title === 'Added while the computer was off').length === 1, 60_000);
  step(`computer off: the phone goes on by itself, a new task waits and arrives once (${back} ms after the phone is back)`);

  const on = (method, url, body) =>
    phone.evaluate(async ([method, url, body]) => {
      const { send } = window.daydeckTest;
      const res = await send(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
      return res.status === 204 ? null : res.json();
    }, [method, url, body]);

  // A section switched off and on again on the phone, while Daydeck is open on the computer.
  const work = desk.locator('nav a[href="#/work"], aside a[href="#/work"]').first();
  await work.waitFor();
  await on('PUT', '/api/modules', { enabled: ['notes'] });
  await work.waitFor({ state: 'detached', timeout: 10_000 });
  await on('PUT', '/api/modules', { enabled: ['notes', 'work'] });
  await work.waitFor({ timeout: 10_000 });
  step('sections switched on the phone change on the open computer too');

  // Never online at the same time: the changes wait in the relay's mailbox.
  await stop(server);
  await phone.goto(`${RELAY}/#/tasks`);
  await phone.waitForTimeout(1000);
  await add('Written on the train today');
  await phone.waitForTimeout(500);
  await phone.goto('about:blank'); // right away, like switching to another app
  await new Promise((r) => setTimeout(r, 1500));
  server = startPc();
  await until('letter from the phone', async () => (await pc('GET', '/api/tasks')).some((x) => x.title === 'Written on the train'));
  assert.equal((await status()).connected, false);
  await pc('POST', '/api/tasks', { title: 'Added in the evening', due: today });
  await stop(server); // right away too
  const t3 = Date.now();
  await phone.goto(`${RELAY}/#/tasks`);
  await phone.getByText('Added in the evening').first().waitFor();
  const letter = Date.now() - t3;
  await phone.waitForTimeout(3000);
  assert.equal(await on('GET', '/api/tasks').then((l) => l.filter((x) => x.title === 'Written on the train').length), 1);
  server = startPc();
  await until('synced again', async () => (await status()).syncing && (await status()).waiting === 0);
  step(`never online together: the changes arrive through the mailbox (${letter} ms after opening the phone app)`);

  // Both change things while they can't reach each other; then they agree.
  await stop(relay);
  await until('no connection', async () => !(await pc('GET', '/api/phone')).phones[0].connected);
  const find = (list, title) => list.find((x) => x.title === title);
  const report = find(await pc('GET', '/api/tasks'), 'Hand in lab report').id;
  const chapter = find(await pc('GET', '/api/tasks'), 'Read chapter 6').id;
  await pc('PATCH', `/api/tasks/${report}`, { title: 'Hand in the final report' });
  await on('PATCH', `/api/tasks/${report}`, { notes: 'Printed twice' });
  await pc('DELETE', `/api/tasks/${chapter}`);
  await on('PATCH', `/api/tasks/${chapter}`, { title: 'Read chapters 6 and 7' });
  await pc('POST', '/api/notes', { title: 'Only on the computer', body: '# x' });
  const quest = await on('POST', '/api/quests', { title: 'Thesis' });
  await on('POST', '/api/tasks', { title: 'Outline', quest_id: quest.id });
  await on('POST', '/api/routines', { name: 'Water the plants', frequency: 'daily' });
  await phone.goto(`${RELAY}/#/settings`).catch(() => {}); // the relay is off: from the app's own files
  relay = startRelay();
  const all = async (ask) => {
    const out = {};
    for (const url of ['/api/tasks', '/api/notes', '/api/quests', `/api/routines?date=${today}`, '/api/study/courses', '/api/calendars', '/api/quests/entries', '/api/work', '/api/today/layout?device=phone', '/api/modules']) out[url] = await ask('GET', url);
    return JSON.parse(JSON.stringify(out, (k, v) => (['url', 'last_synced_at', 'last_error', 'sync_token', 'now'].includes(k) ? undefined : v)));
  };
  await until('the same on both', async () => {
    assert.deepEqual(await all(on), await all(pc));
    return true;
  }, 60_000).catch(async () => assert.deepEqual(await all(on), await all(pc)));
  const tasks = await pc('GET', '/api/tasks');
  assert.equal(find(tasks, 'Hand in the final report').notes, 'Printed twice');
  assert.ok(find(tasks, 'Read chapters 6 and 7'), 'changed wins over deleted');
  assert.equal(find(tasks, 'Outline').quest_id, quest.id);
  assert.ok(quest.id > 100_000_000, 'the phone has its own numbers');
  step('both changed things without a connection: the same on both afterwards, by the rules');

  // Settings on the phone: nothing about backups; then disconnect.
  await phone.goto(`${RELAY}/#/settings`);
  await phone.getByRole('button', { name: 'This phone' }).click();
  await phone.getByText('Last synced').waitFor({ timeout: 20_000 });
  assert.equal(await phone.getByText('Download a backup').count(), 0);
  await shot(phone, '7-phone-settings');
  await phone.getByRole('button', { name: 'Disconnect this phone' }).click();
  await phone.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await phone.getByRole('heading', { name: 'Connect this phone', exact: true }).waitFor();
  assert.equal(await phone.evaluate(() => Object.keys(localStorage).filter((k) => !k.includes('theme')).length), 0, 'nothing left on the phone');
  assert.equal(await phone.evaluate(async () => { const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('.daydeck')).getDirectoryHandle('.opaque'); let n = 0; for await (const f of dir.values()) if ((await f.getFile()).size > 4096) n++; return n; }), 0, 'no database left either');
  await until('computer forgot it', async () => (await pc('GET', '/api/phone')).phones.length === 0);
  step('disconnected: nothing left on the phone, the computer forgot it');

  // Removed on the computer while the phone is away: it deletes its copy the next time it's opened.
  const { pairing: again } = await pc('POST', '/api/phone/pairing');
  await phone.getByRole('textbox').fill(again.url);
  await phone.getByRole('button', { name: 'Connect', exact: true }).click();
  await phone.getByText('Hand in the final report').first().waitFor();
  await until('synced', async () => (await status())?.syncing && !(await pc('GET', '/api/phone')).pairing);
  await phone.goto('about:blank');
  await until('gone', async () => !(await status()).connected);
  await pc('DELETE', `/api/phone/phones/${(await status()).id}`);
  await phone.goto(RELAY);
  await phone.getByRole('heading', { name: 'Connect this phone', exact: true }).waitFor();
  step('a phone removed while it was away deletes its copy when it’s opened');

  assert.deepEqual(errors, []);
  console.log('The whole chain works.');
} catch (e) {
  console.error(e);
  if (seen.length) console.error('Pages said:', seen.slice(-30));
  process.exitCode = 1;
  if (shots) for (const [i, c] of (browser?.contexts() || []).entries()) for (const p of c.pages()) await p.screenshot({ path: path.join(shots, `failed-${i}.png`) }).catch(() => {});
} finally {
  await browser?.close().catch(() => {});
  for (const p of running) p.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
