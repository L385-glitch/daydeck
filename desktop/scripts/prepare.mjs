// Stages what the desktop app ships into desktop/bundle/:
//   bundle/server/  ← server/src + server/package.json (unchanged copy)
//   bundle/client/  ← client/dist (run `npm run build` at the repo root first)
// and copies the app icon into build-resources/. The server's npm dependencies
// come from desktop/package.json (so electron-builder can rebuild
// better-sqlite3 for Electron); this script fails if they drift from
// server/package.json.
//
// DAYDECK_VERSION=1.2.3 (set by release.yml) writes that version into
// desktop/package.json; otherwise the root package.json version is used.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(desktop, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const fail = (msg) => {
  console.error(`[prepare] ${msg}`);
  process.exit(1);
};

const clientDist = path.join(root, 'client', 'dist');
if (!fs.existsSync(path.join(clientDist, 'index.html'))) {
  fail('client/dist is missing. Run `npm ci && npm run build` at the repo root first.');
}

// Server runtime dependencies must match exactly.
const serverPkg = readJson(path.join(root, 'server', 'package.json'));
const desktopPkgPath = path.join(desktop, 'package.json');
const desktopPkg = readJson(desktopPkgPath);
const want = serverPkg.dependencies || {};
const have = desktopPkg.dependencies || {};
const drift = [...new Set([...Object.keys(want), ...Object.keys(have)])].filter((k) => want[k] !== have[k]);
if (drift.length) {
  fail(
    `desktop/package.json dependencies differ from server/package.json: ${drift
      .map((k) => `${k} (server ${want[k] ?? '—'}, desktop ${have[k] ?? '—'})`)
      .join(', ')}. Copy the server's "dependencies" into desktop/package.json.`
  );
}

// Version
const version = (process.env.DAYDECK_VERSION || readJson(path.join(root, 'package.json')).version).replace(/^v/, '');
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`'${version}' is not a version like 1.0.1`);
if (desktopPkg.version !== version) {
  desktopPkg.version = version;
  fs.writeFileSync(desktopPkgPath, JSON.stringify(desktopPkg, null, 2) + '\n');
  console.log(`[prepare] desktop version → ${version}`);
}

// DAYDECK_TEST_APP=1: "Daydeck Test", which installs next to the real app and
// has its own data (main.mjs, TEST_APP). Only meant for a build machine: it
// changes desktop/package.json.
if (process.env.DAYDECK_TEST_APP === '1' && !desktopPkg.daydeckTest) {
  const b = desktopPkg.build;
  Object.assign(desktopPkg, { name: 'daydeck-test', productName: 'Daydeck Test', daydeckTest: true });
  // Not `.test`: macOS remembers that app from a build with Electron 45 and drops what
  // Electron 39 sends in its name (notifier.mjs).
  Object.assign(b, { appId: `${b.appId}.phonetest`, productName: 'Daydeck Test' });
  b.mac.artifactName = 'Daydeck-Test-mac-${arch}.${ext}';
  Object.assign(b.dmg, { artifactName: 'Daydeck-Test.dmg', title: 'Daydeck Test' });
  Object.assign(b.nsis, { artifactName: 'Daydeck-Test-Setup.exe', shortcutName: 'Daydeck Test' });
  fs.writeFileSync(desktopPkgPath, JSON.stringify(desktopPkg, null, 2) + '\n');
  console.log('[prepare] building “Daydeck Test”');
}

// Bundle
const bundle = path.join(desktop, 'bundle');
fs.rmSync(bundle, { recursive: true, force: true });
fs.cpSync(path.join(root, 'server', 'src'), path.join(bundle, 'server', 'src'), { recursive: true });
fs.copyFileSync(path.join(root, 'server', 'package.json'), path.join(bundle, 'server', 'package.json'));
fs.cpSync(clientDist, path.join(bundle, 'client', 'dist'), { recursive: true });

// Icon
const res = path.join(desktop, 'build-resources');
fs.mkdirSync(res, { recursive: true });
fs.copyFileSync(path.join(root, 'client', 'public', 'icon-512.png'), path.join(res, 'icon.png'));

console.log(`[prepare] bundle ready (Daydeck ${version})`);
