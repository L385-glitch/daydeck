// The computer's side of full sync with one phone, over the encrypted
// connection (link.js). The merging itself is in sync/engine.js.
//
//   phone → hello    { site, copy, data, needs, events }   which copy it has
//   phone ← hello    { site, copy, data, needs, fresh? }   fresh: load a new copy
//   phone → copy                                            … ← copy { i, n, data }, the last with { copy }
//   both  → changes  { rows, upTo }  ← ack { upTo }         one at a time; not confirmed = sent again
//   phone ← events   { all, changed }  → events { all }     calendars, and what it has now
//
// Everything may arrive twice or not at all: a new connection starts with
// hello, and changes that weren't confirmed are sent again.
//
// Not online together: each side leaves one letter in the relay's mailbox, with
// everything the other one hasn't confirmed. A new letter replaces the old one,
// and nothing counts as arrived because it's in the mailbox. So a letter that's
// lost, late or read twice does no harm.
//   phone ↔ letter   { copy, data, needs, rows, upTo, got, events? }
//   got: how far this side has the other one's changes. `events` from the
//   computer like above, from the phone { id: fingerprint }.
//   Or { removed: true } / { leave: true }: this pair is over.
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
const AWAY_MS = 5 * 60_000; // the same while no phone is there
const LETTER_MS = 2000; // after a change, so several go into one letter
const LETTER_GAP_MS = 10_000; // between two letters
const PIECE = 400_000; // characters of the copy per message, so the phone can show how far it is

/** From the first phone on, changes are noted. */
export function startSync() {
  if (sync.start()) return;
  sync.enable({ site: `c${crypto.randomBytes(5).toString('hex')}`, base: 0 });
  // Names this database. After a restored backup it's gone (db.js), and phones load a new copy.
  sync.setState('copy', crypto.randomBytes(8).toString('hex'));
}

export const newSite = () => `p${crypto.randomBytes(5).toString('hex')}`;

/** `box`: the mailbox (channel.js); `there`: is the phone connected? */
export function phoneSync({ phone, send, save, box = null, there = () => false, onLeave = () => {} }) {
  let active = false;
  let problem = null; // 'phone' | 'computer': who needs an update; 'error'
  let sending = null; // upTo of the changes on their way
  let events = {}; // what the phone has of the calendars
  let eventsAt = null;
  let timer = null;
  let last = null;
  let posting = null; // timer of the next letter
  let postedAt = 0;
  let posted = null; // what the letter in the mailbox says
  let mailing = false;
  let posts = Promise.resolve(); // one after the other, so an older letter never replaces a newer one
  let away = null; // timer
  let over = false;
  const note = (k) => sync.state(`${k} ${phone.site}`);
  const setNote = (k, v) => sync.setState(`${k} ${phone.site}`, v);
  const say = (op, more) => send({ t: 'sync', op, ...more });
  // A copy belongs to this database and to this phone.
  const copyId = () => `${sync.state('copy')}:${phone.site}`;

  function pause() {
    active = false;
    sending = null;
    clearInterval(timer);
  }
  function stop() {
    over = true;
    pause();
    clearTimeout(posting);
    clearInterval(away);
  }

  /** Send what the phone doesn't have yet. false: it doesn't sync (an older app). */
  function poke() {
    if (!active) {
      write();
      return false;
    }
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

  // ---------- letters ----------

  /** What the phone doesn't have, as far as this side knows. null: nothing to say. */
  function letter() {
    const rows = sync.changesFor(phone.site, sync.acked(phone.site));
    const got = Number(note('got') || 0);
    const seen = JSON.parse(note('events') || 'null');
    const cal = seen && eventsFor(seen);
    const calendars = cal && (cal.changed.length || Object.keys(seen).some((id) => !(id in cal.all))) ? cal : null;
    if (!rows.rows.length) sync.setAcked(phone.site, rows.upTo);
    if (!rows.rows.length && !calendars && got <= Number(note('told') || 0)) return null;
    return {
      got,
      key: JSON.stringify([rows.rows.length ? rows.upTo : 0, got, calendars && calendars.all]),
      value: { copy: copyId(), data: DATA, needs: NEEDS, ...rows, got, ...(calendars ? { events: calendars } : {}) },
    };
  }
  /** Soon: leave a letter, unless the phone is there by then. */
  function write(ms = LETTER_MS) {
    if (!box || over || active || there() || posting || problem) return;
    posting = setTimeout(() => post(), Math.max(ms, postedAt + LETTER_GAP_MS - Date.now()));
    posting.unref?.();
  }
  /**
   * → is everything in the mailbox? `closing`: Daydeck is about to close. Then also
   * what was sent, but isn't confirmed yet.
   */
  const post = (closing = false) => (posts = posts.then(() => postNow(closing)));
  async function postNow(closing) {
    clearTimeout(posting);
    posting = null;
    // No copy on the phone yet: it loads everything when it's there.
    if (!box || over || ((active || there()) && !closing) || problem || !sync.enabled() || note('acked') === null) return false;
    try {
      const l = letter();
      if (!l || l.key === posted || (active && !l.value.rows.length)) return true;
      postedAt = Date.now();
      if (!(await box.put(l.value))) return false;
      posted = l.key;
      setNote('told', l.got);
      return true;
    } catch {
      return false; // no connection: again with the next one (link.js), or the next change
    }
  }
  /** There's a letter from the phone. */
  async function mail() {
    if (!box || mailing || over) return;
    mailing = true;
    try {
      const l = await box.take();
      if (!l) return;
      const m = l.value;
      if (m?.leave) return onLeave();
      if (m && m.copy === copyId()) {
        problem = m.data < NEEDS ? 'phone' : m.needs > DATA ? 'computer' : null;
        if (problem) return; // stays in the mailbox, for after the update
        sync.setAcked(phone.site, m.got);
        if (m.events) setNote('events', JSON.stringify(m.events));
        if (m.rows.length) {
          // It sends them (again), so it doesn't know yet that they arrived.
          setNote('told', 0);
          posted = null;
        }
        merge(m);
        write(500); // tells the phone what arrived
      }
      await box.drop(l.id);
    } catch (e) {
      if (!/fetch|timeout|network|abort/i.test(`${e.name} ${e.message}`)) failed(e);
    } finally {
      mailing = false;
    }
  }
  /** The connection to the relay is there, but the phone isn't. */
  function alone() {
    write(1500);
    clearInterval(away);
    away = setInterval(write, AWAY_MS); // calendars change without anyone doing anything
    away.unref?.();
  }

  /** Changes from the phone, whichever way they came. */
  function merge(m) {
    last = new Date().toISOString();
    if (!m.rows.length) return;
    const news = sync.apply(phone.site, m.rows);
    if (m.upTo > Number(note('got') || 0)) setNote('got', m.upTo);
    if (!news) return;
    if (m.rows.some((r) => r.t === 'calendars')) bumpCalendarVersion();
    if (m.rows.some((r) => r.t === 'settings')) modulesChanged();
    noteChange(); // open pages and other phones
  }

  // ---------- connected ----------

  function hello(m) {
    pause();
    clearInterval(away);
    startSync();
    const me = { site: sync.site, copy: copyId(), data: DATA, needs: NEEDS };
    problem = m.data < NEEDS ? 'phone' : m.needs > DATA ? 'computer' : null;
    if (problem) return say('hello', { ...me, problem });
    if (m.copy !== me.copy) return say('hello', { ...me, fresh: true });
    say('hello', me);
    active = true;
    posted = null; // the phone may have fetched it
    events = m.events || {};
    setNote('events', JSON.stringify(events));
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
        merge(m);
        if (say('ack', { upTo: m.upTo })) setNote('told', m.upTo);
      } else if (m.op === 'events' && active) setNote('events', JSON.stringify(m.all));
    } catch (e) {
      failed(e);
    }
  }
  function failed(e) {
    console.error(`[sync] ${phone.name}: ${e.stack || e.message}`);
    problem = 'error';
    pause();
  }

  return { receive, poke, pause, stop, mail, alone, post, info: () => ({ syncing: active, mailed: !active && posted !== null && !posting, synced_at: last, sync_problem: problem, waiting: active || sync.enabled() ? sync.waiting(phone.site) : 0 }) };
}
