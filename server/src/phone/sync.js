// The computer's side of full sync with one phone, over the encrypted
// connection (link.js). The merging itself is in sync/engine.js.
//
//   phone → hello    { site, copy, data, needs, events }   which copy it has
//   phone ← hello    { site, copy, data, needs, fresh? }   fresh: load a new copy
//   phone → copy                                            … ← copy { i, n, data }, the last with { copy }
//   both  → changes  { rows, upTo }  ← ack { upTo }         one at a time; not confirmed = sent again
//   phone ← events   { all, changed }                       calendars
//
// Everything may arrive twice or not at all: a new connection starts with
// hello, and changes that weren't confirmed are sent again.
import crypto from 'node:crypto';
import { noteChange } from '../changes.js';
import { bumpCalendarVersion, calendarVersion } from '../db.js';
import { modulesChanged } from '../modules/index.js';
import { makeCopy } from '../sync/copy.js';
import { RANGE } from '../sync/engine.js';
import { eventsFor } from '../sync/events.js';
import { sync } from '../sync/index.js';
import { DATA, NEEDS } from '../sync/tables.js';

const LOOK_MS = 3000; // changes that didn't come through a page (calendars, the timer's end)
const PIECE = 400_000; // characters of the copy per message, so the phone can show how far it is

/** From the first phone on, changes are noted. */
export function startSync() {
  if (sync.start()) return;
  sync.enable({ site: `c${crypto.randomBytes(5).toString('hex')}`, base: 0 });
  // Names this database. After a restored backup it's gone (db.js), and phones load a new copy.
  sync.setState('copy', crypto.randomBytes(8).toString('hex'));
}

export const newSite = () => `p${crypto.randomBytes(5).toString('hex')}`;

export function phoneSync({ phone, send, save }) {
  let active = false;
  let problem = null; // 'phone' | 'computer': who needs an update; 'error'
  let sending = null; // upTo of the changes on their way
  let events = {}; // what the phone has of the calendars
  let eventsAt = null;
  let timer = null;
  let last = null;
  const say = (op, more) => send({ t: 'sync', op, ...more });
  // A copy belongs to this database and to this phone.
  const copyId = () => `${sync.state('copy')}:${phone.site}`;

  function pause() {
    active = false;
    sending = null;
    clearInterval(timer);
  }

  /** Send what the phone doesn't have yet. false: it doesn't sync (an older app). */
  function poke() {
    if (!active) return false;
    if (sending === null) {
      const { upTo, rows } = sync.changesFor(phone.site, sync.acked(phone.site));
      if (!rows.length) sync.setAcked(phone.site, upTo);
      else if (say('changes', { rows, upTo })) sending = upTo;
    }
    const version = calendarVersion();
    if (version !== eventsAt) {
      const { all, changed } = eventsFor(events);
      const gone = Object.keys(events).some((id) => !(id in all));
      if ((!changed.length && !gone) || say('events', { all, changed })) {
        events = all;
        eventsAt = version;
      }
    }
    return true;
  }

  function hello(m) {
    pause();
    startSync();
    const me = { site: sync.site, copy: copyId(), data: DATA, needs: NEEDS };
    problem = m.data < NEEDS ? 'phone' : m.needs > DATA ? 'computer' : null;
    if (problem) return say('hello', { ...me, problem });
    if (m.copy !== me.copy) return say('hello', { ...me, fresh: true });
    say('hello', me);
    active = true;
    events = m.events || {};
    eventsAt = null;
    timer = setInterval(poke, LOOK_MS);
    timer.unref?.();
    poke();
  }

  async function copy() {
    pause();
    startSync();
    // A new copy is a new device to the others: it starts counting its changes again.
    phone.site = newSite();
    save();
    const { bytes, upTo } = makeCopy({ site: phone.site, base: phone.n * RANGE });
    sync.setAcked(phone.site, upTo);
    const text = bytes.toString('base64');
    const n = Math.ceil(text.length / PIECE);
    for (let i = 0; i < n; i++) {
      if (!say('copy', { i, n, data: text.slice(i * PIECE, (i + 1) * PIECE), ...(i === n - 1 ? { copy: copyId() } : {}) })) return;
      await new Promise((r) => setTimeout(r)); // other work in between
    }
  }

  function receive(m) {
    try {
      if (m.op === 'hello') hello(m);
      else if (m.op === 'copy') copy().catch(failed);
      else if (m.op === 'ack' && active) {
        sync.setAcked(phone.site, m.upTo);
        if (sending !== null && m.upTo >= sending) sending = null;
        last = new Date().toISOString();
        poke();
      } else if (m.op === 'changes' && active) {
        const news = sync.apply(phone.site, m.rows);
        say('ack', { upTo: m.upTo });
        last = new Date().toISOString();
        if (news) {
          if (m.rows.some((r) => r.t === 'calendars')) bumpCalendarVersion();
          if (m.rows.some((r) => r.t === 'settings')) modulesChanged();
          noteChange(); // open pages and other phones
        }
      }
    } catch (e) {
      failed(e);
    }
  }
  function failed(e) {
    console.error(`[sync] ${phone.name}: ${e.stack || e.message}`);
    problem = 'error';
    pause();
  }

  return { receive, poke, pause, info: () => ({ syncing: active, synced_at: last, sync_problem: problem, waiting: active || sync.enabled() ? sync.waiting(phone.site) : 0 }) };
}
