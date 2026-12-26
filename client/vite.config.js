import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

// The same app as a phone app (lib/net.js), in two ways:
//   npm run build:phone → dist-phone/  web app, served by the relay (phone-relay/)
//   npm run build:app   → dist-app/    packed into the Android app (phone-app/)
// Both may run only their own code, because whoever could add some would get
// at the key.
const policy = (html, more) => {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  return [
    "default-src 'none'",
    `script-src 'self' 'wasm-unsafe-eval' ${inline.join(' ')}`, // wasm: the phone's database
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "manifest-src 'self'",
    'frame-src https://maps.google.com https://www.google.com',
    "base-uri 'none'",
    "form-action 'none'",
    ...more,
  ].join('; ');
};
const phoneHeaders = {
  name: 'daydeck-phone-headers',
  closeBundle() {
    const csp = policy(fs.readFileSync('dist-phone/index.html', 'utf8'), ["connect-src 'self'", "frame-ancestors 'none'"]);
    fs.writeFileSync(
      'dist-phone/_headers',
      `/*\n  Content-Security-Policy: ${csp}\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  X-Robots-Tag: noindex\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`
    );
  },
};
const appPolicy = {
  name: 'daydeck-app-policy',
  closeBundle() {
    const html = fs.readFileSync('dist-app/index.html', 'utf8');
    // DAYDECK_E2E=1: the relay on the test machine (phone-app/e2e-android.mjs).
    const csp = policy(html, [`connect-src 'self' wss://*.workers.dev https://*.workers.dev${process.env.DAYDECK_E2E === '1' ? ' ws://127.0.0.1:* http://127.0.0.1:*' : ''}`]);
    fs.writeFileSync('dist-app/index.html', html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`));
    fs.copyFileSync('../phone-app/too-old.html', 'dist-app/too-old.html');
  },
};

// The phone app has its own Daydeck: the server's code, in a worker, with
// stand-ins for what only exists on a computer (src/lib/phone/local/).
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const onPhone = [
  { find: 'better-sqlite3', replacement: here('./src/lib/phone/local/sqlite.js') },
  { find: /^node:.*$/, replacement: here('./src/lib/phone/local/node.js') },
];
const notOnPhone = {
  name: 'daydeck-no-phone',
  enforce: 'pre',
  load: (id) => (/phone[\\/]local[\\/]start\.js$/.test(id) ? 'export const startWorker = () => null;' : null),
};
const version = JSON.parse(fs.readFileSync(here('../package.json'), 'utf8')).version;

export default defineConfig(({ mode }) => {
  const phone = mode === 'phone' || mode === 'app';
  return {
    plugins: [!phone && notOnPhone, svelte(), tailwindcss(), mode === 'phone' && phoneHeaders, mode === 'app' && appPolicy],
    define: {
      __PHONE__: JSON.stringify(phone),
      // The server's settings when it runs on the phone (Vite empties process.env).
      ...(phone && {
        'process.env.DAYDECK_PHONE': '"1"',
        'process.env.DAYDECK_CHANNEL': '"phone"',
        'process.env.DAYDECK_VERSION': JSON.stringify(process.env.DAYDECK_VERSION || version),
        'process.env.DAYDECK_FEEDBACK_URL': '"off"',
      }),
    },
    resolve: { alias: phone ? onPhone : [] },
    worker: { format: 'es' },
    server: {
      port: 5173,
      proxy: {
        '/api': 'http://localhost:3000',
      },
    },
    build: {
      outDir: phone ? `dist-${mode}` : 'dist',
      ...(phone ? { target: 'chrome111' } : {}),
    },
  };
});
