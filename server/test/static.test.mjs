// The running server hands out the app's files: hashed ones cached forever, the
// others checked every time, nothing from outside the folder. Without this an
// update of @fastify/static could break the page while every other test passes.
// Run: npm run test:static --workspace server
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { t, summary } from './harness.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daydeck-static-'));
const pub = path.join(dir, 'public');
fs.mkdirSync(path.join(pub, 'assets'), { recursive: true });
fs.writeFileSync(path.join(pub, 'index.html'), '<div id="app"></div>');
fs.writeFileSync(path.join(pub, 'assets', 'index-abc.js'), 'console.log(1)');
fs.writeFileSync(path.join(pub, 'logo.svg'), '<svg/>');
fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');

const port = await new Promise((r) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => r(p));
  });
});
const server = spawn(process.execPath, [fileURLToPath(new URL('../src/index.js', import.meta.url))], {
  env: { ...process.env, DATA_DIR: path.join(dir, 'data'), PUBLIC_DIR: pub, PORT: String(port), HOST: '127.0.0.1', DAYDECK_FEEDBACK_URL: 'off', LOG_LEVEL: 'silent' },
  stdio: 'ignore',
});
// http.get sends the path as it is (fetch would tidy up the dots first).
const get = (p, headers = {}) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: p, headers }, (res) => {
        let body = '';
        res.on('data', (d) => (body += d)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      })
      .on('error', reject);
  });
for (let i = 0; i < 100 && !(await get('/api/ping').catch(() => null)); i++) await new Promise((r) => setTimeout(r, 100));

await t('hashed files are cached forever, the others checked every time', async () => {
  const js = await get('/assets/index-abc.js');
  assert.deepEqual([js.status, js.body, js.headers['cache-control']], [200, 'console.log(1)', 'public, max-age=31536000, immutable']);
  assert.match(js.headers['content-type'], /javascript/);
  const logo = await get('/logo.svg');
  assert.deepEqual([logo.status, logo.headers['cache-control']], [200, 'no-cache']);
  assert.equal((await get('/logo.svg', { 'If-None-Match': logo.headers.etag })).status, 304, 'not sent again when unchanged');
});
await t('every page is the app; unknown API addresses are 404', async () => {
  for (const p of ['/', '/some/page']) {
    const r = await get(p);
    assert.deepEqual([r.status, r.body, r.headers['cache-control']], [200, '<div id="app"></div>', 'no-cache']);
  }
  assert.equal((await get('/api/nope')).status, 404);
});
await t('nothing from outside the folder', async () => {
  for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/assets/..%5c..%5csecret.txt']) assert.ok(!(await get(p)).body.includes('secret'), p);
});
server.kill();
await new Promise((r) => server.once('exit', r));
fs.rmSync(dir, { recursive: true, force: true });
summary();
