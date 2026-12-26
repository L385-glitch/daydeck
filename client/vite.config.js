import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

// `npm run build:phone` builds the same app as a phone app (lib/net.js): it
// goes to dist-phone/ and is served by the relay (phone-relay/). The headers
// allow it to run only its own code, because whoever could add some would get
// at the key.
const phoneHeaders = {
  name: 'daydeck-phone-headers',
  closeBundle() {
    const html = fs.readFileSync('dist-phone/index.html', 'utf8');
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
    const csp = [
      "default-src 'none'",
      `script-src 'self' ${inline.join(' ')}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "manifest-src 'self'",
      'frame-src https://maps.google.com https://www.google.com',
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; ');
    fs.writeFileSync(
      'dist-phone/_headers',
      `/*\n  Content-Security-Policy: ${csp}\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  X-Robots-Tag: noindex\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`
    );
  },
};

export default defineConfig(({ mode }) => {
  const phone = mode === 'phone';
  return {
    plugins: [svelte(), tailwindcss(), phone && phoneHeaders],
    define: { __PHONE__: JSON.stringify(phone) },
    server: {
      port: 5173,
      proxy: {
        '/api': 'http://localhost:3000',
      },
    },
    build: {
      outDir: phone ? 'dist-phone' : 'dist',
    },
  };
});
