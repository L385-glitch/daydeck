// Which Daydeck this backend is, for Settings and GET /api/version.
//
// Set at build time / launch:
//   Docker release image  DAYDECK_VERSION=1.4.0  DAYDECK_COMMIT=<sha>  DAYDECK_CHANNEL=release
//   Docker main build     DAYDECK_COMMIT=<sha>   DAYDECK_CHANNEL=main
//   Desktop app           DAYDECK_VERSION=<app version>  DAYDECK_CHANNEL=desktop
// Without them (local dev, plain `npm start`): the package.json version, channel "dev".
import fs from 'node:fs';

function packageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return String(pkg.version || '');
  } catch {
    return '';
  }
}

export function versionInfo() {
  const version = (process.env.DAYDECK_VERSION || '').trim().replace(/^v/, '') || packageVersion() || '0.0.0';
  const commit = (process.env.DAYDECK_COMMIT || '').trim().slice(0, 40) || null;
  const channel = (process.env.DAYDECK_CHANNEL || '').trim() || (process.env.DAYDECK_VERSION ? 'release' : 'dev');
  return { version, commit, channel };
}

/** "v1.4.0", "main · 3ae5223", "v1.4.0 (desktop)", "v1.4.0-dev". */
export function versionLabel(v = versionInfo()) {
  const short = v.commit ? v.commit.slice(0, 7) : '';
  if (v.channel === 'main') return short ? `main · ${short}` : 'main';
  if (v.channel === 'dev') return `v${v.version}-dev`;
  if (v.channel === 'desktop') return `v${v.version} (desktop)`;
  return `v${v.version}`;
}
