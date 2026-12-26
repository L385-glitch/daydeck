// The real Android app on an emulator or a phone (adb), with a Daydeck server
// and the relay on this machine. .github/workflows/phone.yml runs it.
//   DAYDECK_E2E=1 npm run sync && (cd android && ./gradlew assembleDebug)
//   npm i --no-save playwright && node e2e-android.mjs [folder for screenshots]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _android as android } from 'playwright';

const APP = 'io.github.l385glitch.daydeck.test';
const RELAY = 'http://127.0.0.1:8797'; // on the phone too, through adb reverse
const PC = 'http://127.0.0.1:3997';
const shots = process.argv[2] || 'screenshots';
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daydeck-android-'));
const root = path.resolve(import.meta.dirname, '..');
const running = new Set();
const start = (args, cwd, env = {}) => {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: 'ignore' });
  running.add(p);
  return p;
};
const until = async (what, fn, ms = 40_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) if (await Promise.resolve().then(fn).catch(() => false)) return;
  throw new Error(`timed out: ${what}`);
};
const pc = async (method, url, body) => (await fetch(PC + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) })).json();
const titles = async () => (await pc('GET', '/api/tasks')).map((x) => x.title);
const step = (s) => console.log(`✓ ${s}`);

let device;
const said = []; // by the page, shown when something fails
let page;
const taskBox = () => page.locator('main input[type=text], main input:not([type])').first();
try {
  start(['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', '8797', '--ip', '127.0.0.1'], path.join(root, 'phone-relay'), { CI: '1' });
  const startPc = () => start(['server/src/index.js'], root, { DATA_DIR: dataDir, PORT: '3997', HOST: '127.0.0.1', DAYDECK_PHONE: '1', DAYDECK_PHONE_RELAY: RELAY, DAYDECK_FEEDBACK_URL: 'off', LOG_LEVEL: 'warn' });
  let computer = startPc();
  await until('servers', async () => (await fetch(`${RELAY}/v1/health`)).ok && (await fetch(`${PC}/api/ping`)).ok, 60_000);
  await pc('PUT', '/api/modules', { enabled: ['notes'], setup_done: true });
  await pc('POST', '/api/tasks', { title: 'Hand in lab report', due: new Date().toLocaleDateString('sv') });

  [device] = await android.devices();
  assert.ok(device, 'no emulator or phone connected');
  device.setDefaultTimeout(60_000);
  const sh = async (cmd) => (await device.shell(cmd)).toString().trim();
  const shot = (name) => device.screenshot({ path: path.join(shots, `android-${name}.png`) });
  const front = async () => (await sh('dumpsys activity activities | grep -E "ResumedActivity"')).includes(APP);
  const open = async () => {
    await sh(`am start -W -n ${APP}/.MainActivity`);
    const view = await device.webView({ pkg: APP });
    const p = await view.page();
    p.on('console', (m) => said.push(`${new Date().toISOString().slice(17, 23)} ${m.text()}`.slice(0, 300)));
    p.on('request', (r) => /letter/.test(r.url()) && said.push(`${new Date().toISOString().slice(17, 23)} ${r.method()} letter`));
    return p;
  };
  console.log(`Android ${await sh('getprop ro.build.version.release')}, ${await sh('dumpsys webviewupdate | grep "Current WebView package"')}`);
  await sh(`pm uninstall ${APP} || true`);
  await device.installApk('android/app/build/outputs/apk/debug/app-debug.apk');
  await sh(`pm grant ${APP} android.permission.CAMERA`);

  page = await open();
  await page.getByText('Connect this phone').waitFor();
  await shot('1-start');
  await page.getByRole('button', { name: 'Scan QR code' }).click();
  await until('camera picture', () => page.evaluate(() => document.querySelector('video')?.videoWidth > 0));
  await shot('2-scanner');
  await page.getByRole('button', { name: 'Cancel' }).click();
  step('starts, and the scanner gets a camera picture');

  // The emulator's camera can't see the code (phone-relay/e2e.mjs scans one), so it's pasted.
  const reverse = (...args) => execFileSync(process.env.ADB || 'adb', ['-s', device.serial(), 'reverse', ...args]);
  reverse('tcp:8797', 'tcp:8797');
  const { pairing } = await pc('POST', '/api/phone/pairing');
  await page.getByRole('textbox').fill(pairing.url);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  const began = Date.now();
  await page.getByText('Hand in lab report').first().waitFor();
  const took = Date.now() - began;
  await until('its own copy', async () => (await pc('GET', '/api/phone')).phones[0]?.syncing);
  await page.waitForTimeout(1500);
  await shot('3-today');
  step(`paired; has its own copy of the data (${took} ms)`);

  await page.evaluate(() => (location.hash = '#/tasks'));
  const box = page.locator('main input[type=text], main input:not([type])').first();
  await box.fill('From the Android app');
  await box.press('Enter');
  await until('task on the computer', async () => (await titles()).includes('From the Android app'));
  await pc('POST', '/api/tasks', { title: 'From the computer' });
  await page.getByText('From the computer').first().waitFor();
  await shot('4-tasks');
  step('changes go both ways');

  await sh('input keyevent KEYCODE_BACK'); // may only close the keyboard
  await page.waitForTimeout(500);
  if (await page.evaluate(() => location.hash.includes('tasks'))) await sh('input keyevent KEYCODE_BACK');
  await until('previous page', () => page.evaluate(() => !location.hash.includes('tasks')));
  await sh('input keyevent KEYCODE_HOME');
  await until('home screen', async () => !(await front()));
  await pc('POST', '/api/tasks', { title: 'While the app was in the background' });
  await page.waitForTimeout(3000);
  page = await open();
  await page.evaluate(() => (location.hash = '#/tasks'));
  await page.getByText('While the app was in the background').first().waitFor();
  step('back button, and up to date again after the home screen');

  await sh(`am force-stop ${APP}`);
  page = await open();
  await page.getByText('Hand in lab report').first().waitFor();
  assert.equal((await pc('GET', '/api/phone')).phones.length, 1);
  step('still connected after closing the app completely');

  // No way to the computer at all, and the app starts from nothing.
  await sh(`am force-stop ${APP}`);
  reverse('--remove', 'tcp:8797');
  page = await open();
  await page.evaluate(() => (location.hash = '#/tasks'));
  await page.getByText('While the app was in the background').first().waitFor();
  await taskBox().fill('Written without a connection');
  await taskBox().press('Enter');
  await page.getByText('Written without a connection').first().waitFor();
  await shot('5-offline');
  await sh(`am force-stop ${APP}`); // it's saved, not only on the screen
  page = await open();
  await page.evaluate(() => (location.hash = '#/tasks'));
  await page.getByText('Written without a connection').first().waitFor();
  assert.ok(!(await titles()).includes('Written without a connection'));
  reverse('tcp:8797', 'tcp:8797');
  await until('the offline task on the computer', async () => (await titles()).filter((x) => x === 'Written without a connection').length === 1, 90_000);
  step('works without a connection, also after a restart; the changes arrive later');

  // Never online together: the change waits in the relay's mailbox.
  await new Promise((r) => (running.delete(computer), computer.once('exit', r), computer.kill()));
  await taskBox().fill('For the mailbox');
  await taskBox().press('Enter');
  await page.getByText('For the mailbox').first().waitFor();
  await page.waitForTimeout(300);
  await sh('input keyevent KEYCODE_HOME');
  await page.waitForTimeout(4000);
  await sh(`am force-stop ${APP}`);
  computer = startPc();
  await until('the letter from the phone', async () => (await titles()).includes('For the mailbox'), 60_000);
  assert.equal((await pc('GET', '/api/phone')).phones[0].connected, false);
  step('never online together: the change arrives through the mailbox');

  console.log('The Android app works.');
} catch (e) {
  console.error(e);
  console.error('The page said:', said.slice(-20));
  process.exitCode = 1;
  await device?.screenshot({ path: path.join(shots, 'android-failed.png') }).catch(() => {});
} finally {
  await device?.close().catch(() => {});
  for (const p of running) p.kill();
  process.exit();
}
