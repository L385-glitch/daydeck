// Films the install guides (films.html) into docs/install/<name>.gif and .mp4.
// The README shows the GIFs (GitHub plays them by themselves) and links the MP4s.
//   npm i --no-save playwright && npx playwright install chromium   (needs ffmpeg too)
//   node scripts/install-videos/render.mjs [names…] [--stills <folder>]
// --stills takes pictures of every step instead, to check a change quickly.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../docs/install');
const FPS = 25; // 4/100 s per frame, which GIF can do exactly
const args = process.argv.slice(2);
const at = args.indexOf('--stills');
const stills = at >= 0 ? args.splice(at, 2)[1] : null;
const names = args.length ? args : ['windows', 'macos', 'truenas', 'phone'];

const ffmpeg = async (a) => {
  const [code] = await once(spawn('ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' }), 'exit');
  if (code) throw new Error(`ffmpeg failed: ${a.join(' ')}`);
};

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 800, height: 540 }, deviceScaleFactor: 1.5 });
page.on('pageerror', (e) => { throw e; });
await page.goto(pathToFileURL(path.join(HERE, 'films.html')).href);
await page.evaluate(() => document.fonts.ready);
fs.mkdirSync(OUT, { recursive: true });

const shoot = async (t) => {
  await page.evaluate(async (t) => {
    seek(t);
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  }, t);
  return page.screenshot({ type: 'png' });
};

for (const name of names) {
  const total = await page.evaluate((n) => load(n), name);
  if (stills) {
    fs.mkdirSync(stills, { recursive: true });
    const starts = [...(await page.evaluate(() => starts())), total];
    for (let i = 0; i < starts.length - 1; i++)
      for (const k of [0.38, 0.92]) fs.writeFileSync(path.join(stills, `${name}-${i + 1}-${k}.png`), await shoot(starts[i] + (starts[i + 1] - starts[i]) * k));
    continue;
  }
  const tmp = path.join(os.tmpdir(), `daydeck-${name}.mkv`);
  const enc = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(FPS), '-i', '-', '-c:v', 'ffv1', '-pix_fmt', 'bgr0', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = once(enc, 'exit');
  for (let f = 0; f < Math.round(total * FPS); f++) if (!enc.stdin.write(await shoot(f / FPS))) await once(enc.stdin, 'drain');
  enc.stdin.end();
  await done;
  await ffmpeg(['-i', tmp, '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(OUT, `${name}.mp4`)]);
  await ffmpeg(['-i', tmp, '-vf', 'mpdecimate=hi=1:lo=1:frac=1,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-fps_mode', 'vfr', path.join(OUT, `${name}.gif`)]);
  fs.rmSync(tmp);
  console.log(`${name}: ${total.toFixed(1)} s, gif ${(fs.statSync(path.join(OUT, `${name}.gif`)).size / 1e6).toFixed(1)} MB, mp4 ${(fs.statSync(path.join(OUT, `${name}.mp4`)).size / 1e6).toFixed(1)} MB`);
}
await browser.close();
