// Phones that use this computer's Daydeck through the relay (phone-relay/).
// TEST VERSION: off unless DAYDECK_PHONE=1 (the "Daydeck Test" desktop app
// sets it). Off means: nothing connects and Settings doesn't show it.
//
// A phone has its own copy of the data and exchanges changes (sync.js). What
// only the computer can do, like calendars, it asks for:
//   phone → { id, method, path, headers, body }  → the same routes a browser uses
//   phone ← { id, status, type, body }
//
// Pairing: the QR code holds a one-time key. The first phone that connects with
// it gets its own new key over that encrypted connection and uses only that one
// from then on, so a photo of the QR code is worthless afterwards.
//
// The keys are in phones.json next to the database, not in it: a backup
// doesn't contain them, and restoring one elsewhere doesn't take over the phones.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { onChange, setAskAgain } from '../changes.js';
import { DATA_DIR } from '../db.js';
import { connect, mailbox, newSecret } from './channel.js';
import { newSite, phoneSync, startSync } from './sync.js';

const FILE = path.join(DATA_DIR, 'phones.json');
const PAIRING_MS = 10 * 60_000;
const MAX_PHONES = 5;
const REMEMBER = 500; // answers to writes kept per phone, see answer()
// What a phone never gets: the whole database, and managing phones.
const NOT_FOR_PHONES = /^\/api\/(backup|phone)(\/|$)/i;
const HEADERS = ['content-type', 'x-daydeck-client', 'x-daydeck-queued-ms'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export const phoneEnabled = () => process.env.DAYDECK_PHONE === '1';
export const phoneRelay = () => (process.env.DAYDECK_PHONE_RELAY || 'https://daydeck-phone.luca-dd.workers.dev').replace(/\/+$/, '');

let app = null;
let phones = []; // [{ id, secret, name, paired_at, last_seen, n, site }] — n, site: sync.js
let count = 0; // phones ever connected: each gets its own range of ids
const links = new Map(); // phone id → { link, answers, sync }
let pairing = null; // { secret, next, expires, link, timer, phone }

function load() {
  try {
    const { phones: list, count: n } = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    count = Number(n) || 0;
    return Array.isArray(list) ? list.filter((p) => p?.id && p.secret) : [];
  } catch {
    return [];
  }
}
function save() {
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify({ count, phones }, null, 2), { mode: 0o600 });
  fs.renameSync(`${FILE}.tmp`, FILE);
}

/** Once the server runs: be reachable for the paired phones. */
export function startPhoneLink(server) {
  if (!phoneEnabled()) return;
  app = server;
  phones = load();
  if (phones.length) startSync();
  phones.forEach(listen);
  // Something changed here or on another phone: tell the phones, instead of
  // letting them find out the next time they ask. Several changes at once: one message.
  let timer = null;
  let by = new Set();
  onChange((client) => {
    by.add(client);
    timer ??= setTimeout(() => {
      const only = by.size === 1 ? [...by][0] : '';
      for (const { link, sync } of links.values()) if (!sync.poke()) link.send({ t: 'changed', by: only });
      timer = null;
      by = new Set();
    }, 100);
  });
  // The other way round: pages on this computer ask more often while a phone is there.
  // Also when it isn't yet: right after the start it's about to connect with what it has.
  setAskAgain(() => ([...links.values()].some(({ link }) => link?.state === 'ready') ? 1500 : links.size ? 2500 : undefined));
}

/** Daydeck is about to close: what the phones don't have yet goes into the mailbox. At most `ms`. */
export async function lastLetters(ms = 2500) {
  const all = [...links.values()].map(({ sync }) => sync.post(true));
  if (all.length) await Promise.race([Promise.allSettled(all), new Promise((r) => setTimeout(r, ms))]);
}

export function stopPhoneLink() {
  cancelPairing();
  for (const { link, sync } of links.values()) {
    sync.stop();
    link.close();
  }
  links.clear();
}

/** The computer woke up: check the connections now. */
export function wakePhones() {
  for (const { link } of links.values()) link.wake();
}

function listen(phone) {
  // Its own range of ids, and a name for its changes.
  if (!phone.n) {
    phone.n = ++count;
    phone.site = newSite();
    save();
  }
  const box = mailbox({ relay: phoneRelay(), secret: phone.secret, role: 'computer' });
  const entry = { answers: new Map(), box };
  entry.sync = phoneSync({ phone, save, box, send: (m) => entry.link.send(m), there: () => entry.link.state === 'ready', onLeave: () => removePhone(phone.id) });
  links.set(phone.id, entry);
  entry.link = connect({
    relay: phoneRelay(),
    secret: phone.secret,
    role: 'computer',
    onMail: () => entry.sync.mail(),
    onState: (state) => {
      if (state === 'waiting') entry.sync.alone();
      if (state !== 'ready' && !entry.wasReady) return;
      entry.wasReady = state === 'ready';
      if (state !== 'ready') entry.sync.pause(); // it says hello again
      if (!phones.includes(phone)) return;
      phone.last_seen = new Date().toISOString();
      save();
      if (state === 'ready' && pairing?.phone === phone) {
        pairing.done = true; // it uses its own key now
        endPairing();
      }
    },
    onMessage: async (m) => {
      if (m?.t === 'leave') return removePhone(phone.id);
      if (m?.t === 'sync') return entry.sync.receive(m);
      if (m?.id == null) return;
      entry.link.send({ id: m.id, ...(await answer(m, entry.answers)) });
    },
  });
}

/**
 * One request from a phone. A write that was carried out, but whose answer got
 * lost on the way, is sent again by the phone with the same `rid`: then it gets
 * the answer from the first time instead of, say, the same task twice.
 */
export function answer(m, answers = new Map()) {
  const method = String(m.method || 'GET').toUpperCase();
  let url;
  let clean;
  try {
    url = new URL(String(m.path), 'http://daydeck');
    clean = decodeURIComponent(url.pathname);
  } catch {
    return refuse(400);
  }
  if (!METHODS.includes(method) || url.host !== 'daydeck' || !clean.startsWith('/api/') || NOT_FOR_PHONES.test(clean)) return refuse(403);

  const rid = method !== 'GET' && typeof m.rid === 'string' && m.rid.length <= 60 ? m.rid : null;
  if (rid && answers.has(rid)) return answers.get(rid);
  const headers = Object.fromEntries(HEADERS.filter((h) => typeof m.headers?.[h] === 'string').map((h) => [h, m.headers[h]]));
  const result = Promise.resolve(app.inject({ method, url: url.pathname + url.search, headers, payload: typeof m.body === 'string' ? m.body : undefined })).then(
    (res) => {
      if (res.statusCode >= 500) answers.delete(rid); // may work the next time
      return { status: res.statusCode, type: String(res.headers['content-type'] || ''), body: res.statusCode === 204 ? null : res.body };
    },
    () => {
      answers.delete(rid);
      return refuse(500);
    }
  );
  if (rid) {
    answers.set(rid, result);
    if (answers.size > REMEMBER) answers.delete(answers.keys().next().value);
  }
  return result;
}
const refuse = (status) => ({ status, type: 'application/json', body: JSON.stringify({ error: 'not found' }) });

// ---------- pairing ----------

export function startPairing() {
  if (phones.length >= MAX_PHONES) return { error: 'There are already 5 phones. Remove one first.' };
  cancelPairing();
  const p = { secret: newSecret(), next: newSecret(), expires: Date.now() + PAIRING_MS, phone: null, done: false };
  pairing = p;
  p.timer = setTimeout(cancelPairing, PAIRING_MS);
  p.timer.unref?.();
  p.link = connect({
    relay: phoneRelay(),
    secret: p.secret,
    role: 'computer',
    onMessage: (m) => {
      if (m?.t !== 'pair' || pairing !== p) return;
      // Asked again (it lost the connection before it had the key): the same key once more.
      if (!p.phone) {
        const now = new Date().toISOString();
        p.phone = { id: crypto.randomUUID(), secret: p.next, name: String(m.name || '').slice(0, 40) || 'Phone', paired_at: now, last_seen: null };
        phones.push(p.phone);
        save();
        listen(p.phone);
      }
      p.link.send({ t: 'paired', secret: p.next, computer: os.hostname().replace(/\.(local|home|lan)$/i, '').slice(0, 60) });
    },
  });
  return pairingInfo();
}

function endPairing() {
  if (!pairing) return;
  const p = pairing;
  pairing = null;
  clearTimeout(p.timer);
  p.link.close();
}

/** The window was closed or the code expired. A phone that never switched to its own key is forgotten. */
export function cancelPairing() {
  const p = pairing;
  endPairing();
  if (p?.phone && !p.done) removePhone(p.phone.id);
}

const pairingInfo = () => (pairing ? { url: `${phoneRelay()}/#k=${pairing.secret}`, expires_at: new Date(pairing.expires).toISOString(), relay: pairing.link.state === 'connecting' ? 'connecting' : 'ok' } : null);

// ---------- for Settings ----------

export function phoneState() {
  if (!phoneEnabled()) return { enabled: false };
  return {
    enabled: true,
    pairing: pairingInfo(),
    phones: phones.map(({ id, name, paired_at, last_seen }) => ({ id, name, paired_at, last_seen, connected: links.get(id)?.link.state === 'ready', ...links.get(id)?.sync.info() })),
  };
}

export function removePhone(id) {
  const i = phones.findIndex((p) => p.id === id);
  if (i < 0) return false;
  phones.splice(i, 1);
  save();
  const { link, sync, box } = links.get(id) || {};
  sync?.stop();
  links.delete(id);
  // Not there: it finds a letter, and deletes its copy then.
  if (!link?.send({ t: 'removed' })) box?.put({ removed: true }).catch(() => {});
  setTimeout(() => link?.close(), 500);
  return true;
}
