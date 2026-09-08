import { db } from '../db.js';

// Work time logger: a "Start work" / "Stop work" toggle records the press
// timestamps as work blocks (start -> stop). Blocks are kept for one week and
// can be adjusted manually (edit a day's blocks) or wiped (reset the week).

const RETENTION_DAYS = 7;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function dayBlocks(day) {
  return db
    .prepare('SELECT id, day, start, stop FROM work_blocks WHERE day = ? ORDER BY start ASC, id ASC')
    .all(day);
}

function buildDay(day, isToday) {
  const blocks = dayBlocks(day).map((b) => ({ id: b.id, start: b.start, stop: b.stop }));
  return { day, is_today: isToday, blocks, working: blocks.some((b) => b.stop === null) };
}

function lastOpenBlock(day) {
  return db
    .prepare('SELECT * FROM work_blocks WHERE day = ? AND stop IS NULL ORDER BY start DESC, id DESC LIMIT 1')
    .get(day);
}

export default async function (app) {
  // One week of days (today + 6 previous), oldest pruned.
  app.get('/api/work', () => {
    const now = new Date();
    const days = [];
    for (let i = 0; i < RETENTION_DAYS; i++) {
      days.push(localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
    }
    const oldest = days[days.length - 1];
    db.prepare('DELETE FROM work_blocks WHERE day < ?').run(oldest);
    const today = localDay(now);
    return { days: days.map((day) => buildDay(day, day === today)) };
  });

  // "Start work": open a block for today (no-op if one is already open).
  app.post('/api/work/start', () => {
    const day = localDay(new Date());
    if (lastOpenBlock(day)) return { ok: true };
    db.prepare('INSERT INTO work_blocks (day, start, stop) VALUES (?, ?, NULL)').run(day, new Date().toISOString());
    return { ok: true };
  });

  // "Stop work": close today's open block (no-op if none is open).
  app.post('/api/work/stop', () => {
    const day = localDay(new Date());
    const open = lastOpenBlock(day);
    if (!open) return { ok: true };
    db.prepare('UPDATE work_blocks SET stop = ? WHERE id = ?').run(new Date().toISOString(), open.id);
    return { ok: true };
  });

  // Manually replace a day's blocks: { day, blocks: [{ start, stop }] }.
  app.put('/api/work/day', (req, reply) => {
    const day = String(req.body?.day ?? '').slice(0, 10);
    if (!DAY_RE.test(day)) return reply.code(400).send({ error: 'day must be YYYY-MM-DD' });
    const blocks = Array.isArray(req.body?.blocks) ? req.body.blocks : null;
    if (!blocks) return reply.code(400).send({ error: 'blocks must be an array' });

    const cleaned = [];
    for (const b of blocks) {
      const start = b?.start ? new Date(b.start) : null;
      const stop = b?.stop ? new Date(b.stop) : null;
      if (!start || Number.isNaN(start.getTime())) return reply.code(400).send({ error: 'invalid start time' });
      if (stop && Number.isNaN(stop.getTime())) return reply.code(400).send({ error: 'invalid stop time' });
      if (stop && stop < start) return reply.code(400).send({ error: 'stop must be after start' });
      cleaned.push({ start: start.toISOString(), stop: stop ? stop.toISOString() : null });
    }

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM work_blocks WHERE day = ?').run(day);
      const ins = db.prepare('INSERT INTO work_blocks (day, start, stop) VALUES (?, ?, ?)');
      for (const b of cleaned) ins.run(day, b.start, b.stop);
    });
    tx();
    return buildDay(day, day === localDay(new Date()));
  });

  // Reset the whole week: delete every logged block.
  app.delete('/api/work', () => {
    const r = db.prepare('DELETE FROM work_blocks').run();
    return { ok: true, removed: r.changes };
  });
}
