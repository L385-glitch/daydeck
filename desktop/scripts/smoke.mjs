// Runs the *packaged* app (dist/…) in smoke-test mode: it starts the bundled
// server on a temporary data folder, loads the UI in a hidden window, checks a
// few requests and exits. Proves the packaging works (asar, better-sqlite3
// rebuilt for Electron, client served). Used by the desktop CI jobs.
//
//   npm run smoke            (after npm run dist:mac / dist:win)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const name = JSON.parse(fs.readFileSync(path.join(dist, '..', 'package.json'), 'utf8')).productName; // Daydeck or Daydeck Test
const candidates = {
  darwin: [`mac-arm64/${name}.app/Contents/MacOS/${name}`, `mac/${name}.app/Contents/MacOS/${name}`],
  win32: [`win-unpacked/${name}.exe`],
  linux: ['linux-unpacked/daydeck-desktop', 'linux-unpacked/daydeck-test', `linux-unpacked/${name}`],
}[process.platform] || [];
const bin = candidates.map((c) => path.join(dist, c)).find((p) => fs.existsSync(p));
if (!bin) {
  console.error(`[smoke] no packaged app found in ${dist} (looked for ${candidates.join(', ')})`);
  process.exit(1);
}

const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daydeck-smoke-out-')), 'result.json');
console.log(`[smoke] running ${bin}`);
const child = spawn(bin, [], {
  env: { ...process.env, DAYDECK_SMOKE_TEST: '1', DAYDECK_SMOKE_OUT: out, DAYDECK_NO_UPDATE: '1' },
  stdio: 'inherit',
});
const timer = setTimeout(() => {
  console.error('[smoke] timed out after 120 s');
  child.kill();
  process.exit(1);
}, 120_000);
child.on('exit', (code) => {
  clearTimeout(timer);
  let result = null;
  try {
    result = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch {
    /* no report written */
  }
  console.log('[smoke] result:', JSON.stringify(result, null, 2));
  process.exit(code === 0 && result?.ok ? 0 : 1);
});
