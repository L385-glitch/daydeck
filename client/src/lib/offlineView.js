// What the screen should show while changes wait in the offline queue: the
// server's (or cached) answer with those changes laid over it. Only for the
// answers where a missing change would mislead: work start/stop, the Quests
// timer and notes.
import { loadQueue, resolveId, cachedAnswers } from './offline.js';

const SKEW_MS = 60_000; // same rule as the server: a stop from before the start isn't for this one
const iso = (ms) => new Date(ms).toISOString();
const ymd = (ms) => new Date(ms).toLocaleDateString('sv-SE');

export function overlay(path, data, now = Date.now()) {
  const apply = { '/api/work': work, '/api/quests/timer': questTimer, '/api/notes': notes }[path];
  if (!apply || !data) return data;
  const queue = loadQueue();
  return queue.length ? apply(data, queue, now) : data;
}

function work(data, queue, now) {
  const mine = queue.filter((m) => m.url === '/api/work/start' || m.url === '/api/work/stop');
  if (!mine.length) return data;
  const d = structuredClone(data);
  // The cached answer can be from yesterday.
  const today = ymd(now);
  if (d.today < today) {
    d.today = today;
    d.days = [{ day: today, is_today: true, blocks: [], working: false }, ...d.days.map((x) => ({ ...x, is_today: false }))];
  }
  for (const m of mine) {
    const open = d.open_block;
    if (m.url === '/api/work/start') {
      if (open) continue;
      const day = ymd(m.ts);
      d.open_block = { id: m.id, day, start: iso(m.ts) };
      const entry = d.days.find((x) => x.day === day);
      if (entry) {
        entry.blocks.push({ id: m.id, start: iso(m.ts), stop: null });
        entry.working = true;
      }
    } else if (open && m.ts >= Date.parse(open.start) - SKEW_MS) {
      const stop = Math.max(m.ts, Date.parse(open.start));
      const entry = d.days.find((x) => x.day === open.day);
      const block = entry?.blocks.find((b) => b.id === open.id);
      if (block) {
        block.stop = iso(stop);
        entry.working = false;
      }
      const week = d.weekly?.weeks?.find((w) => open.day >= w.monday && open.day <= w.sunday);
      if (week) week.logged_hours += (stop - Date.parse(open.start)) / 3600_000;
      d.open_block = null;
    }
  }
  return d;
}

/** A task or quest from the lists cached so far. */
const findCached = (prefix, id) => {
  for (const list of cachedAnswers(prefix)) {
    const hit = Array.isArray(list) && list.find((x) => x.id === Number(id));
    if (hit) return hit;
  }
  return null;
};

function questTimer(data, queue) {
  let running = data.running;
  for (const m of queue) {
    if (m.url === '/api/quests/timer/start') {
      if (running && Date.parse(running.started_at) > m.ts + SKEW_MS) continue;
      const task = findCached('/api/tasks', m.body?.task_id);
      const quest = task?.quest_id ? findCached('/api/quests', task.quest_id) : null;
      running = {
        id: m.id,
        task_id: Number(m.body?.task_id) || null,
        quest_id: task?.quest_id ?? null,
        title: task?.title || 'Task',
        started_at: iso(m.ts),
        ended_at: null,
        source: m.body?.source || 'timer',
        quest_title: quest?.title ?? null,
        quest_color: quest?.color ?? null,
        quest_icon: quest?.icon ?? null,
        task_done: false,
      };
    } else if (m.url === '/api/quests/timer/stop' && running && m.ts >= Date.parse(running.started_at) - SKEW_MS) {
      running = null;
    }
  }
  return { ...data, running };
}

function notes(data, queue) {
  let list = data;
  for (const m of queue) {
    if (!m.url.startsWith('/api/notes')) continue;
    if (m.method === 'POST' && m.url === '/api/notes') {
      const at = iso(m.ts);
      list = [{ pinned: 0, widget: 0, deleted_at: null, ...m.body, id: m.id, created_at: at, updated_at: at }, ...list];
      continue;
    }
    const id = String(resolveId(m.url.match(/^\/api\/notes\/([^/?]+)(\?|$)/)?.[1]));
    if (m.method === 'PATCH') list = list.map((n) => (String(n.id) === id ? { ...n, ...m.body, updated_at: iso(m.ts) } : n));
    else if (m.method === 'DELETE') list = list.filter((n) => String(n.id) !== id);
  }
  if (list === data) return data;
  return [...list].sort((a, b) => b.pinned - a.pinned || String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at)));
}
