// Connection check: does the phone reach the computer through the relay, how
// fast is it, and what happens when one of them sleeps? No Daydeck data here.
//   Opened normally      → the computer: shows the QR code, holds the example tasks, answers.
//   Opened with #k=<key> → the phone.
import { connect, newSecret, toBytes } from './channel.js';
import qrcode from './qrcode.mjs';

window.daydeckCheckStarted = true;
const $ = (id) => document.getElementById(id);
const fromLink = new URLSearchParams(location.hash.slice(1)).get('k');
const isPhone = !!fromLink;
const BIG = 200_000; // characters, about a full page of Daydeck data

let tasks = [
  { id: 1, title: 'Hand in lab report', done: false },
  { id: 2, title: 'Read chapter 6', done: false },
  { id: 3, title: 'Buy train ticket', done: true },
];

// ---------- status and log ----------

const TEXT = {
  connecting: 'Connecting to the relay …',
  waiting: isPhone ? 'Waiting for the computer. Is its tab still open?' : 'Waiting for your phone',
  ready: isPhone ? 'Connected to your computer' : 'Your phone is connected',
  replaced: 'This test was opened in another tab. Close that one and reload here.',
  closed: 'Closed',
};
let lostAt = null;
function log(text) {
  const li = document.createElement('li');
  const time = document.createElement('time');
  time.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  li.append(time, ` ${text}`);
  $('log').prepend(li);
  while ($('log').children.length > 60) $('log').lastChild.remove();
}
let last = '';
function onState(state) {
  $('status').textContent = TEXT[state];
  $('status').className = `status ${state === 'ready' ? 'ready' : state === 'replaced' ? 'bad' : ''}`;
  if (state === 'ready') {
    log(lostAt ? `Connected again after ${Math.round((Date.now() - lostAt) / 1000)} s` : 'Connected');
    lostAt = null;
    $('shared').hidden = false;
    if (isPhone) {
      $('speed').hidden = false;
      measure();
    } else {
      link.send({ t: 'tasks', tasks });
    }
  } else if (last === 'ready') {
    lostAt = Date.now();
    log(state === 'connecting' ? 'Lost the connection to the relay' : `Lost the ${isPhone ? 'computer' : 'phone'}`);
  }
  last = state;
  showTasks();
}

// ---------- example tasks: the computer has them, both can tick ----------

function showTasks() {
  $('tasks').replaceChildren(
    ...tasks.map((t) => {
      const li = document.createElement('li');
      const label = document.createElement('label');
      const box = document.createElement('input');
      const title = document.createElement('span');
      box.type = 'checkbox';
      box.checked = t.done;
      box.disabled = isPhone && last !== 'ready';
      box.addEventListener('change', () => (isPhone ? link.send({ t: 'tick', id: t.id, done: box.checked }) : tick(t.id, box.checked)));
      title.textContent = t.title;
      title.className = t.done ? 'done' : '';
      label.append(box, title);
      li.append(label);
      return li;
    })
  );
}
function tick(id, done) {
  tasks = tasks.map((t) => (t.id === id ? { ...t, done: !!done } : t));
  link.send({ t: 'tasks', tasks });
  showTasks();
}

// ---------- messages ----------

const waiting = new Map(); // echo id → resolve
let nextId = 1;
function onMessage(m) {
  if (m.t === 'tasks' && isPhone) {
    tasks = m.tasks;
    showTasks();
  } else if (m.t === 'tick' && !isPhone) tick(m.id, m.done);
  else if (m.t === 'ask' && !isPhone) link.send({ t: 'answer', id: m.id, data: 'x'.repeat(Math.min(m.size, BIG)) });
  else if (m.t === 'answer') {
    waiting.get(m.id)?.();
    waiting.delete(m.id);
  }
}
/** Ask the computer for `size` characters. → milliseconds until they're here */
function ask(size) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const start = performance.now();
    waiting.set(id, () => resolve(performance.now() - start));
    setTimeout(() => waiting.delete(id) && reject(new Error('no answer')), 15_000);
    if (!link.send({ t: 'ask', id, size })) reject(new Error('not connected'));
  });
}

let measuring = false;
async function measure() {
  if (measuring) return;
  measuring = true;
  $('again').disabled = true;
  rows('results', [['Measuring …', '']]);
  try {
    const times = [];
    for (let i = 0; i < 15; i++) times.push(await ask(100));
    times.sort((a, b) => a - b);
    const big = await ask(BIG);
    rows('results', [
      ['Small request, typical', ms(times[7])],
      ['Small request, slowest of 15', ms(times[14])],
      ['Big request (200 KB)', ms(big)],
    ]);
    log(`Speed: typical ${ms(times[7])}, slowest ${ms(times[14])}, 200 KB ${ms(big)}`);
  } catch {
    rows('results', [['Stopped: the connection was lost', '']]);
  }
  measuring = false;
  $('again').disabled = false;
}
const ms = (n) => `${Math.round(n)} ms`;

function rows(id, list) {
  $(id).replaceChildren(
    ...list.flatMap(([name, value, bad]) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = name;
      dd.textContent = value;
      dd.className = bad ? 'bad' : '';
      return [dt, dd];
    })
  );
}

// ---------- start ----------

let secret = fromLink;
if (isPhone) {
  const ua = navigator.userAgent;
  const yes = (ok) => [ok ? 'Yes' : 'No', !ok];
  rows('support', [
    ['Android', ua.match(/Android ([\d.]+)/)?.[1] ?? 'not reported'],
    ['Browser', ua.match(/(?:Firefox|SamsungBrowser|Chrome)\/\d+/)?.[0].replace('/', ' ') ?? 'not reported'],
    // Daydeck's design (Tailwind 4) needs Chrome 111, Safari 16.4 or Firefox 128.
    ['Can show Daydeck', ...yes(CSS.supports('color', 'color-mix(in oklab, red, blue)') && 'registerProperty' in CSS)],
    ['Can work offline', ...yes('serviceWorker' in navigator)],
  ]);
  $('device').hidden = false;
} else {
  try {
    secret = sessionStorage.getItem('key'); // a reload keeps the phone connected
  } catch {
    /* no storage */
  }
  secret ||= newSecret();
  try {
    sessionStorage.setItem('key', secret);
  } catch {
    /* no storage */
  }
  const url = `${location.origin}/#k=${secret}`;
  drawQr($('qr'), url);
  $('pair').hidden = false;
  $('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      $('copy').textContent = 'Copied';
    } catch {
      $('copy').textContent = 'Could not copy';
    }
    setTimeout(() => ($('copy').textContent = 'Copy link'), 2000);
  });
}

function drawQr(canvas, text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const px = 8;
  canvas.width = canvas.height = (n + 8) * px;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect((x + 4) * px, (y + 4) * px, px, px);
}

let link = { send: () => false, wake() {} };
let valid = false;
try {
  valid = toBytes(secret).length === 32;
} catch {
  /* damaged link */
}
if (valid) {
  link = connect({ relay: location.origin, secret, role: isPhone ? 'phone' : 'computer', onMessage, onState });
} else {
  $('status').textContent = 'This link is incomplete. Scan the QR code again, or copy the whole link.';
  $('status').className = 'status bad';
}
$('again').addEventListener('click', measure);
document.addEventListener('visibilitychange', () => !document.hidden && link.wake());
window.addEventListener('online', () => link.wake());
window.addEventListener('hashchange', () => location.reload()); // another code scanned in the same tab
