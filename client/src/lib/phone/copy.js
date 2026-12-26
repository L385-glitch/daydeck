// The phone's own copy of the data and what goes back and forth with the
// computer (its side: server/src/phone/sync.js). link.js has the connection.
//
// mode: 'starting' → 'local'    the phone's own Daydeck answers
//                    'copy'     no copy yet: loading it, see `progress`
//                    'remote'   the computer answers each request, like before
//                               full sync: it has an older Daydeck, or this
//                               device can't keep a database
import { startWorker } from './local/start.js';

const ANSWER_MS = 6000;
const SYNCED = 'daydeck.phone.synced.v1';

let worker = null;
let nextId = 1;
const open = new Map();
let info = null; // the copy that's here

let mode = 'starting';
let progress = 0; // 0…1 of the first copy
let problem = null; // 'phone' | 'computer' needs an update, 'error', 'storage'
let syncing = false; // the computer said hello
let sending = null;
let pieces = [];
let waiting = 0;
let send = () => false; // to the computer, link.js
let box = null; // the relay's mailbox, for when the computer isn't there
let onRemoved = () => {};
let mailed = false; // everything that's waiting is in the mailbox
let answer = null; // timer: does the computer know about copies at all?

const tell = () => window.dispatchEvent(new CustomEvent('daydeck:phone'));
export const copyStatus = () => ({ mode, progress, problem, syncing, waiting, mailed, synced_at: localStorage.getItem(SYNCED) });
export const copyMode = () => mode;
function setMode(m, why = problem) {
  mode = m;
  problem = why;
  tell();
}

function call(name, arg = {}, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    open.set(id, { resolve, reject });
    worker.postMessage({ id, call: name, arg }, transfer);
  });
}
async function begin(fresh = false) {
  worker?.terminate();
  for (const r of open.values()) r.reject(new TypeError('started again'));
  open.clear();
  worker = startWorker();
  worker.onmessage = ({ data }) => {
    const r = open.get(data.id);
    open.delete(data.id);
    if (data.error) r?.reject(new Error(data.error));
    else r?.resolve(data.result);
  };
  worker.onerror = (e) => {
    for (const r of open.values()) r.reject(new Error(e.message || 'worker failed'));
    open.clear();
  };
  info = await call('start', { fresh });
}

/** At the start of the app: use the copy that's here, or find out how to get one. */
export async function startCopy(sendToComputer, mailbox, removed) {
  send = sendToComputer;
  box = mailbox;
  onRemoved = removed;
  try {
    await begin();
    if (info.copy) setMode('local');
    else setMode('copy');
    navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear it
  } catch (e) {
    console.error('[phone] no database here:', e);
    worker?.terminate();
    worker = null;
    setMode('remote', 'storage');
  }
  if (connected) hello();
  else write();
  if (mailWaits) mail();
}

// ---------- with the computer ----------

let connected = false;
const say = (op, more) => send({ t: 'sync', op, ...more });

/** The connection is there (again), or gone. */
export function copyConnected(on) {
  connected = on;
  syncing = false;
  sending = null;
  pieces = [];
  clearTimeout(answer);
  if (on && mode !== 'starting') hello();
  tell();
}
function hello() {
  if (!worker) return;
  say('hello', { copy: info?.copy ?? null, data: info?.data ?? 1, needs: info?.needs ?? 1, events: info?.events ?? {} });
  // An older Daydeck on the computer doesn't know this. Without a copy here it
  // answers the requests itself then.
  answer = setTimeout(() => mode === 'copy' && setMode('remote', 'computer'), ANSWER_MS);
}

export async function copyMessage(m) {
  if (!worker) return;
  try {
    if (m.op === 'hello') {
      clearTimeout(answer);
      if (m.problem) {
        problem = m.problem;
        if (mode === 'copy') setMode('remote');
        return tell();
      }
      problem = null;
      posted = null;
      mailed = false;
      if (m.fresh) return await load();
      syncing = true;
      stamp();
      await pump();
    } else if (m.op === 'copy') await piece(m);
    else if (m.op === 'ack' && syncing) {
      await call('acked', { upTo: m.upTo });
      sending = null;
      stamp();
      await pump();
    } else if (m.op === 'changes' && syncing) {
      const news = await call('apply', { rows: m.rows, upTo: m.upTo });
      if (say('ack', { upTo: m.upTo })) await call('told', { got: m.upTo });
      stamp();
      if (news) window.dispatchEvent(new CustomEvent('daydeck:remote-change'));
      await pump();
    } else if (m.op === 'events' && syncing) {
      await calendars(m);
      say('events', { all: m.all }); // so a letter doesn't bring them again
      window.dispatchEvent(new CustomEvent('daydeck:remote-change'));
    }
  } catch (e) {
    console.error('[phone] sync:', e);
    problem = 'error';
    syncing = false;
    tell();
  }
}
function stamp() {
  try {
    localStorage.setItem(SYNCED, new Date().toISOString());
  } catch {
    /* ignore */
  }
  tell();
}

async function calendars({ all, changed }) {
  await call('events', { all, changed });
  info.events = all;
}

// ---------- the mailbox (server/src/phone/sync.js explains it) ----------

const LETTER_MS = 1000; // after a change
const LETTER_GAP_MS = 5000; // between two letters
let posting = null;
let postedAt = 0;
let posted = null;
let mailWaits = false;
let mailing = false;

/** Soon: leave a letter for the computer, unless it's there by then. */
export function write(ms = LETTER_MS) {
  if (!box || mode !== 'local' || connected || posting || problem) return;
  posting = setTimeout(() => post(), Math.max(ms, postedAt + LETTER_GAP_MS - Date.now()));
}
/** `last`: the app may be stopped any moment. Then also what was sent, but isn't confirmed yet. */
let posts = Promise.resolve(); // one after the other, so an older letter never replaces a newer one
export const post = (last = false) => (posts = posts.then(() => postNow(last)));
async function postNow(last) {
  clearTimeout(posting);
  posting = null;
  if (!box || mode !== 'local' || (connected && !last) || problem) return;
  try {
    const { told, eventsTold, ...m } = await call('letter');
    const events = JSON.stringify(info.events || {});
    if (!m.rows.length && (connected || (m.got <= told && events === (eventsTold ?? '{}')))) return;
    const key = JSON.stringify([m.rows.length ? m.upTo : 0, m.got, events]);
    if (key === posted) return;
    postedAt = Date.now();
    if (!(await box.put({ copy: info.copy, data: info.data, needs: info.needs, ...m, events: info.events || {} }))) return;
    posted = key;
    await call('told', { got: m.got, events });
    mailed = !posting;
    stamp();
  } catch {
    /* no connection: again as soon as there's one (copyAlone) */
  }
}
/** The relay is there, the computer isn't. */
export function copyAlone() {
  if (document.hidden) post(true);
  else write(waiting ? 200 : 1500);
}
/** There's a letter from the computer. */
export async function mail() {
  mailWaits = true;
  if (!box || mailing || mode === 'starting') return;
  mailing = true;
  try {
    const l = await box.take();
    mailWaits = false;
    if (!l) return;
    const m = l.value;
    if (m?.removed) return void onRemoved();
    if (m && mode === 'local' && m.copy === info.copy) {
      const older = m.data < info.needs ? 'computer' : m.needs > info.data ? 'phone' : null;
      if (older) {
        problem = older;
        return tell(); // stays in the mailbox, for after the update
      }
      await call('acked', { upTo: m.got });
      let news = false;
      if (m.rows.length) {
        news = !!(await call('apply', { rows: m.rows, upTo: m.upTo }));
        await call('told', { got: 0 }); // it doesn't know yet that they arrived
        posted = null;
      }
      if (m.events) {
        await calendars(m.events);
        news = true;
      }
      stamp();
      await count();
      if (news) window.dispatchEvent(new CustomEvent('daydeck:remote-change'));
      write(500);
    }
    await box.drop(l.id);
  } catch (e) {
    console.warn('[phone] mailbox:', e.message);
  } finally {
    mailing = false;
  }
}

/** Send what the computer doesn't have yet. One message at a time: the next one after its ack. */
let pumping = false;
let again = false;
async function pump() {
  if (!syncing) return count();
  if (pumping) return void (again = true);
  pumping = true;
  try {
    do {
      again = false;
      if (sending !== null) break;
      const m = await call('changes');
      if (m.rows.length && syncing && say('changes', m)) sending = m.upTo;
    } while (again);
  } finally {
    pumping = false;
  }
  await count();
}
async function count() {
  const n = await call('waiting');
  if (n !== waiting) {
    waiting = n;
    tell();
  }
}
let soon = null;
/** Something was changed here. */
function changedHere() {
  mailed = false;
  write();
  soon ??= setTimeout(() => {
    soon = null;
    pump().catch((e) => console.error('[phone] sync:', e));
  }, 50);
}

// ---------- the first copy ----------

async function load() {
  syncing = false;
  if (mode === 'local') {
    // The computer has another database now (a backup was restored), or this
    // phone was removed and connected again: the page starts over and loads it.
    localStorage.removeItem(SYNCED);
    await begin(true);
    await call('clear');
    window.location.reload();
    return;
  }
  setMode('copy', null);
  progress = 0;
  pieces = [];
  await begin(true);
  say('copy');
}
async function piece({ i, n, data, copy }) {
  if (i !== pieces.length) return; // of an earlier try
  pieces.push(data);
  progress = pieces.length / n;
  tell();
  if (pieces.length < n) return;
  const text = atob(pieces.join(''));
  pieces = [];
  const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
  await call('load', { bytes, copy }, [bytes.buffer]);
  await begin();
  if (!info.copy) throw new Error('the copy can’t be opened');
  setMode('local', null);
  hello();
}

// ---------- requests ----------

/** Like fetch, answered by the phone's own Daydeck. */
export async function localFetch(path, init) {
  const method = init.method || 'GET';
  const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const { status, body } = await call('request', { method, path, headers, body: init.body });
  if (method !== 'GET' && status < 400) changedHere();
  return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}

export async function clearCopy() {
  if (!worker) return;
  await begin(true).catch(() => {});
  await call('clear').catch(() => {});
  worker.terminate();
}
