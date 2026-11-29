import fs from 'node:fs';
import path from 'node:path';
import { db, DATA_DIR } from '../db.js';
import { snapshot, stageImport } from '../backup.js';
import { restartProcess } from '../host.js';

const MAX_UPLOAD = 512 * 1024 * 1024;

// Settings → Data: download a backup of everything, or restore one.
export default async function (app) {
  // Raw file uploads for the import (this plugin only).
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_UPLOAD }, (req, body, done) =>
    done(null, body)
  );

  app.get('/api/backup', (req, reply) => {
    const file = snapshot(db);
    const day = new Date().toISOString().slice(0, 10);
    const stream = fs.createReadStream(file);
    const cleanup = () => fs.rm(path.dirname(file), { recursive: true, force: true }, () => {});
    stream.on('close', cleanup);
    stream.on('error', cleanup);
    reply
      .header('Content-Type', 'application/vnd.sqlite3')
      .header('Content-Disposition', `attachment; filename="daydeck-${day}.db"`)
      .header('Content-Length', fs.statSync(file).size)
      .header('Cache-Control', 'no-store');
    return reply.send(stream);
  });

  // Body: the .db file (application/octet-stream). Validated, then swapped in
  // on a restart that follows right away; the current DB is kept as an undo copy.
  app.post('/api/backup', (req, reply) => {
    const r = stageImport(DATA_DIR, req.body);
    if (r.error) return reply.code(400).send({ error: r.error });
    restartProcess();
    return { ok: true, restarting: true };
  });
}
