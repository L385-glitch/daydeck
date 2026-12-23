// Screenshots for the README / desktop/INSTALL.md (ROADMAP Phase 3), taken
// by .github/workflows/screenshots.yml. Run from the repo root after
// `npm ci && npm run build` and `npm i --no-save playwright && npx playwright
// install chromium`:
//
//   node scripts/screenshots/capture.mjs docs/screenshots
//
// It starts two Daydeck servers on throwaway data folders: a brand-new one
// (first-launch screens) and one filled with invented demo data through the
// normal API (no personal data), plus a tiny server for a demo calendar feed.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';

const OUT = path.resolve(process.argv[2] || 'docs/screenshots');
fs.mkdirSync(OUT, { recursive: true });
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// ---- demo calendar feed (this week, Mon–Fri) ----------------------------------------
const today = new Date();
const monday = addDays(today, -((today.getDay() + 6) % 7));
function ics(which) {
  const ev = [];
  const stamp = (d, h, m) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(h)}${pad(m)}00`;
  const add = (offset, h, m, dur, title, loc = '', kind = 'uni') => {
    if (kind !== which) return;
    const d = addDays(monday, offset);
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m + dur);
    ev.push(`BEGIN:VEVENT\r\nUID:demo-${which}-${ev.length}@daydeck\r\nDTSTAMP:${stamp(d, 0, 0)}Z\r\nDTSTART;TZID=Europe/Zurich:${stamp(d, h, m)}\r\nDTEND;TZID=Europe/Zurich:${stamp(end, end.getHours(), end.getMinutes())}\r\nSUMMARY:${title}\r\n${loc ? `LOCATION:${loc}\r\n` : ''}END:VEVENT`);
  };
  add(0, 8, 15, 90, 'Analysis I', 'Room 2.14');
  add(0, 13, 0, 60, 'Team stand-up', '', 'personal');
  add(1, 10, 0, 90, 'Introduction to Programming', 'Lab B');
  add(1, 17, 30, 60, 'Climbing', '', 'personal');
  add(2, 8, 15, 90, 'Analysis I', 'Room 2.14');
  add(2, 12, 0, 60, 'Lunch with Mia', '', 'personal');
  add(3, 9, 0, 120, 'Linear Algebra', 'Room 1.02');
  add(3, 15, 0, 45, 'Dentist', '', 'personal');
  add(4, 10, 0, 90, 'Data Science Seminar');
  add(4, 19, 0, 120, 'Board game night', '', 'personal');
  // A reminder (to-do) due today in the personal feed: Today's Schedule strip and the Calendar show it.
  if (which === 'personal') {
    ev.push(`BEGIN:VTODO\r\nUID:demo-todo-rent@daydeck\r\nDTSTAMP:${stamp(today, 0, 0)}Z\r\nSUMMARY:Pay the rent\r\nDUE;VALUE=DATE:${stamp(today, 0, 0).slice(0, 8)}\r\nSTATUS:NEEDS-ACTION\r\nEND:VTODO`);
  }
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Daydeck demo//EN\r\n${ev.join('\r\n')}\r\nEND:VCALENDAR\r\n`;
}
// Two feeds: lectures (the course calendar) and personal events.
const feed = http.createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/calendar' }).end(ics(req.url.includes('personal') ? 'personal' : 'uni')));
await new Promise((r) => feed.listen(4050, '127.0.0.1', r));

// ---- servers ------------------------------------------------------------------------
const procs = [];
async function startServer(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daydeck-shot-'));
  const p = spawn(process.execPath, [path.join(ROOT, 'server/src/index.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, LOG_LEVEL: 'warn', DAYDECK_VERSION: process.env.DAYDECK_VERSION || '', TZ: 'Europe/Zurich' },
    stdio: 'inherit',
  });
  procs.push(p);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/api/ping`)).ok) return base;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error(`server on ${port} did not start`);
}
const fresh = await startServer(4051);
const demo = await startServer(4052);

async function api(method, p, body) {
  const res = await fetch(demo + p, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${p} → ${res.status} ${await res.text()}`);
  return res.json().catch(() => null);
}

// ---- demo data (all invented) ---------------------------------------------------------
const { EXAMPLE_PROGRAM } = await import(path.join(ROOT, 'client/src/lib/programFile.js'));
// --devices: every page at phone/tablet sizes (layout check, not for the README).
const DEVICES_MODE = process.argv.includes('--devices');
await api('PUT', '/api/modules', { enabled: ['today', 'calendar', 'tasks', 'routines', 'study', 'work', 'notes', ...(DEVICES_MODE ? ['quests'] : [])], setup_done: true });
await api('POST', '/api/calendars', { name: 'University', url: 'http://127.0.0.1:4050/uni.ics', color: '#6366f1' });
await api('POST', '/api/calendars', { name: 'Personal', url: 'http://127.0.0.1:4050/personal.ics', color: '#10b981' });
await api('PUT', '/api/weather/location', { lat: 47.56, lon: 7.59, place: 'Basel, Switzerland' }).catch(() => {});
for (const t of [
  { title: 'Hand in exercise sheet 4', due: day(today), priority: 2, kind: 'deadline' },
  { title: 'Book train tickets for the weekend', due: day(today) },
  { title: 'Reply to the flat viewing email', due: day(addDays(today, -1)) },
  { title: 'Linear Algebra exam', due: day(addDays(today, 9)), kind: 'exam' },
  { title: 'Buy a birthday present for Sam', due: day(addDays(today, 3)) },
  { title: 'Renew library books' },
]) await api('POST', '/api/tasks', t);
for (const r of [
  { name: 'Stretch 10 min', frequency: 'daily', time_of_day: 'morning' },
  { name: 'Read 20 pages', frequency: 'daily', time_of_day: 'evening' },
  { name: 'Water the plants', frequency: 'custom', repeat_count: 2, repeat_period: 'week', time_of_day: 'evening' },
]) await api('POST', '/api/routines', r);
await api('POST', '/api/notes', { title: 'Packing list', body: '- [x] Passport\n- [ ] Charger\n- [ ] Rain jacket\n- [ ] Snacks for the train' });
await api('POST', '/api/notes', { title: 'Thesis ideas', body: 'Ideas for the bachelor thesis:\n\n- Energy use of student flats\n- Bike lanes and commuting times' });
await api('POST', '/api/study/setup', { level: 'plan', file: EXAMPLE_PROGRAM });
const courses = await api('GET', '/api/study/courses');
const plan = (n) => courses.find((c) => c.name === n);
if (plan('Analysis I')) await api('PATCH', `/api/study/courses/${plan('Analysis I').id}`, { status: 'passed', grade: 5.25 });
for (const name of ['Introduction to Programming', 'Linear Algebra']) {
  const c = plan(name);
  if (c) await api('POST', '/api/study/schedule', { course_id: c.id, semester: (await api('GET', '/api/study/summary')).currentSemester });
}
await api('PATCH', '/api/work/weekly-targets', { default: 16 });
const block = (d, h1, h2) => ({ start: new Date(d.getFullYear(), d.getMonth(), d.getDate(), h1).toISOString(), stop: new Date(d.getFullYear(), d.getMonth(), d.getDate(), h2).toISOString() });
// Last week Mon–Wed, so the week list and the balance have something to show.
for (const [off, a, b] of [[-7, 8, 17], [-6, 9, 13], [-5, 8, 12]]) {
  const d = addDays(monday, off);
  await api('PUT', '/api/work/day', { day: day(d), blocks: [block(d, a, b)] }).catch((e) => console.warn(e.message));
}

// ---- capture ------------------------------------------------------------------------
const browser = await chromium.launch();

if (DEVICES_MODE) {
  // A quest with tasks and a little time, so the Quests tabs aren't empty.
  const q = await api('POST', '/api/quests', { title: 'Bachelor thesis', color: '#a855f7', weekly_hours: 8 });
  const tasks = await api('GET', '/api/tasks');
  for (const t of tasks.slice(0, 3)) await api('PATCH', `/api/tasks/${t.id}`, { quest_id: q.id });
  const at = (d, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).toISOString();
  await api('POST', '/api/quests/entries', { title: 'Literature review', quest_id: q.id, started_at: at(monday, 9), ended_at: at(monday, 11) }).catch((e) => console.warn(e.message));
  // Direction: two areas with goals, quests and tasks, plus a quest linked to nothing.
  const study = await api('POST', '/api/quests/areas', { title: 'Study', kind: 'study', color: '#22c55e', icon: '🎓', vision: 'In 5 years I do research in machine learning.' });
  const health = await api('POST', '/api/quests/areas', { title: 'Health', color: '#f97316', icon: '💪', vision: 'Fit enough to run a marathon.' });
  const gStudy = await api('POST', '/api/quests/goals', { title: 'Finish the bachelor', area_id: study.id, target_date: day(addDays(today, 240)) });
  await api('POST', '/api/quests/goals', { title: 'Get into the ML lab', area_id: study.id });
  const gRun = await api('POST', '/api/quests/goals', { title: 'Run a half marathon', area_id: health.id, target_date: day(addDays(today, 300)) });
  await api('PATCH', `/api/quests/${q.id}`, { goal_id: gStudy.id });
  const qRun = await api('POST', '/api/quests', { title: 'Base training', goal_id: gRun.id, color: '#f59e0b', weekly_hours: 3 });
  for (const title of ['Run 5 km', 'Buy running shoes']) await api('POST', '/api/tasks', { title, quest_id: qRun.id });
  await api('POST', '/api/quests', { title: 'Learn Spanish basics', color: '#ef4444' });

  const DEVICES = [
    { id: 'iphone-se', width: 375, height: 667, touch: true },
    { id: 'iphone-15', width: 393, height: 852, touch: true },
    { id: 'ipad-mini-portrait', width: 744, height: 1133, touch: true },
    { id: 'ipad-portrait', width: 820, height: 1180, touch: true },
    { id: 'ipad-landscape', width: 1180, height: 820, touch: true },
    { id: 'laptop', width: 1280, height: 800, touch: false },
  ];
  const PAGES = ['today', 'calendar?view=day', 'calendar?view=week', 'calendar?view=month', 'tasks', 'routines', 'study', 'work', 'notes',
    'quests/home', 'quests/calendar', 'quests/focus', 'quests/quests', 'quests/direction', 'quests/review', 'settings'];
  const report = [];
  for (const dev of DEVICES) {
    const ctx = await browser.newContext({
      viewport: { width: dev.width, height: dev.height }, deviceScaleFactor: 1, isMobile: dev.touch, hasTouch: dev.touch,
      colorScheme: 'dark', locale: 'en-US', timezoneId: 'Europe/Zurich', reducedMotion: 'reduce',
    });
    await ctx.addInitScript(() => {
      // The first-open briefings would cover every screenshot; they're captured on purpose below.
      for (const k of ['daydeck.study.briefingSeen', 'daydeck.calendar.briefingSeen', 'daydeck.quests.layersBriefingSeen', 'daydeck.study.noCalendarImport']) localStorage.setItem(k, '1');
    });
    const page = await ctx.newPage();
    for (const hash of PAGES) {
      await page.goto(`${demo}/#/${hash}`, { waitUntil: 'networkidle' });
      await sleep(1200);
      // Anything wider than the screen (the page scrolls sideways) or cut off.
      const wide = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const out = [];
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (!r.width || r.right <= vw + 1) continue;
          // only report the outermost offender, and skip things inside a sideways scroller
          let p = el.parentElement, inner = false;
          while (p && p !== document.body) {
            const cs = getComputedStyle(p);
            if (/(auto|scroll|hidden)/.test(cs.overflowX) || p.getBoundingClientRect().right > vw + 1) { inner = true; break; }
            p = p.parentElement;
          }
          if (!inner) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 4).join('.')} right=${Math.round(r.right)}`);
        }
        return { scrollWidth: document.documentElement.scrollWidth, vw, out: out.slice(0, 6) };
      });
      const tiny = await page.evaluate(() => {
        // Tap targets under 32px on touch screens (buttons/links that are visible).
        let n = 0; const ex = [];
        for (const el of document.querySelectorAll('button, a[href], select, input[type=checkbox]')) {
          const r = el.getBoundingClientRect();
          if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
          // The invisible ::after tap area (.btn / .tap on touch screens) counts.
          const a = getComputedStyle(el, '::after');
          const w = Math.max(r.width, a.content !== 'none' ? parseFloat(a.width) || 0 : 0);
          const h = Math.max(r.height, a.content !== 'none' ? parseFloat(a.height) || 0 : 0);
          if (w < 32 || h < 32) { n++; if (ex.length < 4) ex.push(`${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)} ${Math.round(w)}x${Math.round(h)}`); }
        }
        return { n, ex };
      });
      const file = `${dev.id}__${hash.replace(/[/?=]/g, '-')}.png`;
      await page.screenshot({ path: path.join(OUT, file), fullPage: true });
      if (hash === 'study' && ['iphone-15', 'laptop'].includes(dev.id)) {
        // "How Study works": every slide (Quests is on here, so 4).
        try {
          await page.getByRole('button', { name: 'How Study works' }).click();
          await sleep(600);
          const group = page.getByRole('group', { name: 'How Study works' });
          let i = 0;
          for (; i < 8; i++) {
            await page.screenshot({ path: path.join(OUT, `${dev.id}__study-briefing-${i}.png`) });
            const last = await group.getByRole('button', { name: 'Got it', exact: true }).count();
            await group.getByRole('button', { name: last ? 'Got it' : 'Next', exact: true }).click();
            await sleep(500);
            if (last) break;
          }
          console.log(`study briefing (${dev.id}): ok — ${i + 1} slides`);
        } catch (e) {
          console.log(`study briefing (${dev.id}): FAILED ${String(e.message).split('\n')[0].slice(0, 200)}`);
        }
      }
      if (hash === 'calendar?view=week' && ['iphone-15', 'laptop'].includes(dev.id)) {
        // "How to add a calendar": the choice, then every step for Google Calendar.
        try {
          await page.getByRole('button', { name: 'How to add a calendar' }).click();
          await sleep(600);
          await page.screenshot({ path: path.join(OUT, `${dev.id}__calendar-guide-0.png`) });
          await page.getByRole('button', { name: 'Google Calendar' }).click();
          for (let i = 1; i <= 4; i++) {
            await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${i}`) }).click();
            await sleep(500);
            await page.screenshot({ path: path.join(OUT, `${dev.id}__calendar-guide-${i}.png`) });
          }
          await page.keyboard.press('Escape');
          console.log(`calendar guide (${dev.id}): ok`);
        } catch (e) {
          console.warn(`calendar guide: ${e.message}`);
          console.log(`::notice title=calendar guide (${dev.id})::FAILED: ${String(e.message).split('\n')[0].slice(0, 200)}`);
        }
      }
      if (hash === 'quests/direction' && ['iphone-15', 'laptop'].includes(dev.id)) {
        // "How Quests works": every slide of the guide.
        try {
          await page.getByRole('button', { name: 'How Quests works' }).click();
          await sleep(600);
          const group = page.getByRole('group', { name: 'How Quests works' });
          for (let i = 0; i < 4; i++) {
            await page.screenshot({ path: path.join(OUT, `${dev.id}__quests-guide-${i}.png`) });
            await group.getByRole('button', { name: i < 3 ? 'Next' : 'Got it', exact: true }).click();
            await sleep(500);
          }
        } catch (e) {
          console.warn(`quests guide: ${e.message}`);
        }
      }
      if (hash === 'settings' && dev.id !== 'laptop') {
        // Settings → Quick tour must show the tour card on screen.
        await page.getByRole('button', { name: 'Quick tour' }).tap().catch((e) => console.warn(e.message));
        await sleep(800);
        const card = await page.evaluate(() => {
          const el = document.querySelector('[role=dialog][aria-label="Quick tour"]');
          if (!el) return 'missing';
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return `top=${Math.round(r.top)} bottom=${Math.round(r.bottom)} h=${Math.round(r.height)} vh=${innerHeight} css-bottom=${cs.bottom} hash=${location.hash}`;
        });
        console.log(`::notice title=tour ${dev.id}::${card}`);
        await page.screenshot({ path: path.join(OUT, `${dev.id}__tour.png`) });
        await page.evaluate(() => localStorage.setItem('daydeck-tour', 'done'));
      }
      if (dev.id === 'ipad-portrait' && hash === 'today') {
        const railW = () => page.evaluate(() => Math.round(document.querySelector('aside[aria-label=Sections] > div')?.getBoundingClientRect().width || 0));
        const closedW = await railW();
        await page.getByRole('button', { name: 'Open menu' }).tap().catch((e) => console.warn(e.message));
        await sleep(400);
        const openW = await railW();
        const mainLeft = await page.evaluate(() => Math.round(document.querySelector('main').getBoundingClientRect().left));
        console.log(`::notice title=ipad menu::rail closed ${closedW}px, open ${openW}px, page starts at ${mainLeft}px`);
        await page.screenshot({ path: path.join(OUT, `${dev.id}__menu-open.png`) });
        await page.getByRole('button', { name: 'Close menu' }).tap().catch(() => {});
      }
      if (hash === 'quests/calendar') {
        // The grid fits its hours to the entries; "Full day" shows all 24.
        const hours = () => page.evaluate(() => {
          const g = document.querySelector('[data-hours]');
          const l = [...document.querySelectorAll('[data-hour-labels] span')].map((s) => s.textContent.trim());
          return g ? `${g.dataset.hours} h, labels ${l[0]}…${l[l.length - 1]} (${l.length}), scroll ${g.scrollHeight}/${g.clientHeight}px` : 'no grid';
        });
        const fitted = await hours();
        const toggle = page.getByRole('button', { name: 'Full day' });
        await toggle.click().catch((e) => console.warn(e.message));
        await sleep(400);
        const full = await hours();
        const pressed = await toggle.getAttribute('aria-pressed').catch(() => '?');
        await toggle.click().catch(() => {});
        await sleep(400);
        const back = await hours();
        console.log(`::notice title=${dev.id} ${hash} hours::fitted ${fitted} | Full day (pressed=${pressed}) ${full} | off again ${back}`);
      }
      report.push({ device: dev.id, page: hash, overflow: wide.scrollWidth > wide.vw, ...wide, smallTargets: dev.touch ? tiny : null });
      console.log(`[shot] ${file}${wide.scrollWidth > wide.vw ? `  OVERFLOW ${wide.scrollWidth}>${wide.vw}` : ''}`);
    }
    // Today: no task twice across Tasks / Quests / Next up; ▶ starts the timer
    // right there; the Now card appears and the other widgets fade.
    let todayResult = '';
    try {
      await page.goto(`${demo}/#/today`, { waitUntil: 'networkidle' });
      if (!dev.touch) await page.mouse.move(dev.width - 4, dev.height - 4);
      await sleep(1200);
      const labels = await page.$$eval('[data-widget] button[aria-label^="Start the timer on"]', (els) =>
        els.map((e) => [e.closest('[data-widget]').dataset.widget, e.getAttribute('aria-label').replace(/^Start the timer on /, '')])
      );
      const seen = new Map();
      const dupes = [];
      for (const [w, l] of labels) {
        if (seen.has(l)) dupes.push(`${l} in ${seen.get(l)}+${w}`);
        else seen.set(l, w);
      }
      const perWidget = labels.reduce((m, [w]) => ((m[w] = (m[w] || 0) + 1), m), {});
      const play = page.locator('[data-widget="tasks"] button[aria-label^="Start the timer on"]').first();
      const name = await play.getAttribute('aria-label');
      await (dev.touch ? play.tap() : play.click());
      await page.locator('section[aria-label="Now: focusing"]').waitFor({ timeout: 6000 });
      if (!dev.touch) await page.mouse.move(dev.width - 4, dev.height - 4);
      await sleep(600);
      const calm = await page.evaluate(() => {
        const items = [...document.querySelectorAll('.dd-item')];
        const dim = items.filter((el) => parseFloat(getComputedStyle(el).opacity) < 0.6).length;
        const bright = items.filter((el) => el.querySelector('.dd-running-ring')).map((el) => el.dataset.widget);
        return { items: items.length, dim, bright, pill: !!document.querySelector('[role=status] a[href="#/quests/focus"][title="Open Focus"]') && !document.querySelector('section[aria-label="Now: focusing"]') };
      });
      await page.screenshot({ path: path.join(OUT, `${dev.id}__today-focusing.png`), fullPage: true });
      await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
      await page.locator('section[aria-label="Now: focusing"]').waitFor({ state: 'detached', timeout: 6000 });
      const ok = !dupes.length && calm.dim > 0 && calm.bright.length >= 1 && calm.dim === calm.items - calm.bright.length;
      todayResult = `${ok ? 'ok' : 'PROBLEM'} — ▶ per widget ${JSON.stringify(perWidget)}, duplicates [${dupes.join('; ')}], started ${name}, dimmed ${calm.dim}/${calm.items}, bright ${calm.bright.join(',')}`;
    } catch (e) {
      todayResult = `FAILED: ${String(e.message).split('\n')[0].slice(0, 200)}`;
      await api('POST', '/api/quests/timer/stop', {}).catch(() => {});
    }
    console.log(`::notice title=today focus (${dev.id})::${todayResult}`);
    report.push({ device: dev.id, page: `today focus → ${todayResult}`, overflow: false, scrollWidth: 0, vw: 0, out: [], smallTargets: null });

    // Quests → Calendar: clicking a logged session opens it for editing.
    let entryResult = '';
    const errs = [];
    const onErr = (m) => m.type() === 'error' && errs.push(m.text().slice(0, 160));
    const onPageErr = (e) => errs.push(`pageerror: ${String(e.message).slice(0, 160)}`);
    page.on('console', onErr);
    page.on('pageerror', onPageErr);
    try {
      await page.evaluate(() => localStorage.setItem('daydeck-tour', 'done'));
      await page.goto(`${demo}/#/quests/calendar`, { waitUntil: 'networkidle' });
      await sleep(800);
      const closeTour = page.getByRole('button', { name: 'Close the tour' });
      if (await closeTour.count()) await closeTour.first().click();
      await sleep(300);
      const block = page.locator('[role="button"][aria-label^="Literature review,"]').first();
      await block.waitFor({ timeout: 6000 });
      const box = await block.boundingBox();
      const cx = box.x + box.width / 2;
      const cy = box.y + Math.min(box.height / 2, 20);
      const topEl = await page.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y);
        return el ? `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} [${el.getAttribute('aria-label') || ''}]` : 'none';
      }, [cx, cy]);
      if (dev.touch) await page.touchscreen.tap(cx, cy);
      else await page.mouse.click(cx, cy);
      await sleep(700);
      const dialogs = await page.$$eval('[role="dialog"]', (els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent).replace(/\s+/g, ' ').trim().slice(0, 40)));
      const opened = dialogs.some((d) => /Logged time|Running timer/.test(d));
      if (opened) {
        await page.screenshot({ path: path.join(OUT, `${dev.id}__calendar-entry-open.png`) });
        await page.keyboard.press('Escape');
      }
      entryResult = `${opened ? 'ok' : 'PROBLEM'} — dialogs [${dialogs.join(' | ')}], at point: ${topEl}, block ${Math.round(box.width)}×${Math.round(box.height)}, errors [${errs.join(' ; ')}]`;
    } catch (e) {
      entryResult = `FAILED: ${String(e.message).split('\n')[0].slice(0, 160)} errors [${errs.join(' ; ')}]`;
    }
    page.off('console', onErr);
    page.off('pageerror', onPageErr);
    console.log(`calendar entry click (${dev.id}): ${entryResult}`);

    // Today: the add form is the "Add to Study" widget, not inside Study any more.
    try {
      await page.goto(`${demo}/#/today`, { waitUntil: 'networkidle' });
      await sleep(800);
      const w = await page.evaluate(() => ({
        add: !!document.querySelector('[data-widget="studyadd"] form'),
        studyForm: !!document.querySelector('[data-widget="study"] form'),
        nextup: !!document.querySelector('[data-widget="nextup"]'),
        reminder: [...document.querySelectorAll('[data-widget="schedule"] [aria-label="Reminders"]')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(''),
        task: [...document.querySelectorAll('[data-widget="tasks"] a')].some((a) => a.textContent.trim() === 'Pay the rent' && a.parentElement.querySelector('[title^="From a calendar reminder"]')),
      }));
      // The demo reminder (due today) got a task: it's in Tasks (with the bell), not in the Reminders strip.
      console.log(`today reminders (${dev.id}): ${w.task && !/Pay the rent/.test(w.reminder) ? 'ok' : 'PROBLEM'} — task ${w.task ? 'in Tasks with bell' : 'missing'}, strip "${w.reminder.slice(0, 60)}"`);
      await page.goto(`${demo}/#/calendar?view=week`, { waitUntil: 'networkidle' });
      await sleep(800);
      const chip = await page.evaluate(() => [...document.querySelectorAll('*')].some((e) => e.children.length === 0 && /☐ Pay the rent/.test(e.textContent)));
      console.log(`calendar reminder (${dev.id}): ${chip ? 'ok' : 'PROBLEM'} — ☐ Pay the rent ${chip ? 'shown' : 'missing'}`);
      console.log(`today widgets (${dev.id}): ${w.add && !w.studyForm && !w.nextup ? 'ok' : 'PROBLEM'} — ${JSON.stringify(w)}`);
    } catch (e) {
      console.log(`today widgets (${dev.id}): FAILED ${String(e.message).slice(0, 120)}`);
    }

    // Quests tab: while a task is timed, its quest's card gets the running ring.
    let ringResult = '';
    try {
      const qs = await api('GET', '/api/quests');
      const thesis = qs.find((x) => x.title === 'Bachelor thesis');
      const task = (await api('GET', '/api/tasks?all=1')).find((t) => t.quest_id === thesis?.id && !t.done);
      if (!task) throw new Error('no open task in the demo quest');
      await api('POST', '/api/quests/timer/start', { task_id: task.id });
      await page.goto(`${demo}/#/quests/quests`, { waitUntil: 'networkidle' });
      if (!dev.touch) await page.mouse.move(dev.width - 4, dev.height - 4);
      const card = page.locator(`[data-quest-card="${thesis.id}"][data-running]`);
      await card.waitFor({ timeout: 6000 });
      const ring = await card.evaluate((el) => ({ cls: el.classList.contains('dd-running-ring'), others: document.querySelectorAll('[data-quest-card][data-running]').length }));
      await page.screenshot({ path: path.join(OUT, `${dev.id}__quests-card-running.png`) });
      await api('POST', '/api/quests/timer/stop', {});
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('[data-quest-card][data-running]').waitFor({ state: 'detached', timeout: 6000 });
      const ok = ring.cls && ring.others === 1;
      ringResult = `${ok ? 'ok' : 'PROBLEM'} — ring ${ring.cls}, running cards ${ring.others}, gone after stop`;
    } catch (e) {
      ringResult = `FAILED: ${String(e.message).split('\n')[0].slice(0, 200)}`;
      await api('POST', '/api/quests/timer/stop', {}).catch(() => {});
    }
    console.log(`::notice title=quest card ring (${dev.id})::${ringResult}`);
    // Also in report.json, so it shows in the per-device annotation (one step may only post 10 notices).
    report.push({ device: dev.id, page: `quest card ring → ${ringResult}`, overflow: false, scrollWidth: 0, vw: 0, out: [], smallTargets: null });
    await ctx.close();
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  // Settings → Quick tour on an iPhone with animations on, in Chromium and
  // (when installed) WebKit — the engine of Safari on iOS.
  const engines = [['chromium', browser]];
  const tourLines = []; // one annotation: a step shows at most 10
  try {
    engines.push(['webkit', await webkit.launch()]);
  } catch (e) {
    console.log(`::notice title=tour webkit::not installed (${e.message.split('\n')[0]})`);
  }
  for (const [name, b] of engines) {
    // 'frozen': animations that never advance (a stalled animation clock), so
    // the card shows whatever its first animation frame looks like.
    for (const motion of ['no-preference', 'reduce', 'frozen']) {
      const { defaultBrowserType, ...iphone } = devices['iPhone 15'];
      const ctx = await b.newContext({ ...iphone, colorScheme: 'dark', locale: 'en-US', timezoneId: 'Europe/Zurich', reducedMotion: motion === 'reduce' ? 'reduce' : 'no-preference' });
      await ctx.addInitScript(() => {
        // The first-open briefings would cover every screenshot; they're captured on purpose below.
        for (const k of ['daydeck.study.briefingSeen', 'daydeck.calendar.briefingSeen', 'daydeck.quests.layersBriefingSeen', 'daydeck.study.noCalendarImport']) localStorage.setItem(k, '1');
      });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.goto(`${demo}/#/settings`, { waitUntil: 'networkidle' });
      await sleep(1200);
      await page.evaluate((frozen) => {
        if (frozen) {
          new MutationObserver(() => {
            for (const a of document.getAnimations()) if (a.playState !== 'paused') { a.pause(); a.currentTime = 0; }
          }).observe(document.body, { childList: true, subtree: true });
        }
        window.__clicks = 0;
        document.addEventListener('click', () => window.__clicks++, true);
      }, motion === 'frozen');
      await page.getByRole('button', { name: 'Quick tour' }).tap().catch((e) => errors.push(`tap: ${e.message.split('\n')[0]}`));
      const lines = [];
      for (const at of [60, 500, 2000]) {
        await sleep(at - (lines.length ? [60, 500, 2000][lines.length - 1] : 0));
        lines.push(`${at}ms ` + (await page.evaluate(() => {
          const el = document.querySelector('[role=dialog][aria-label="Quick tour"]');
          const head = `hash=${location.hash} clicks=${window.__clicks}`;
          if (!el) return `${head} card=missing`;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          const anims = (el.getAnimations?.() || []).map((a) => `${a.animationName || 'anim'}:${a.playState}@${Math.round(a.currentTime ?? -1)}`).join(',');
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 20);
          const onTop = hit && el.contains(hit) ? 'yes' : `no(${hit?.tagName.toLowerCase()}.${String(hit?.className || '').split(' ').slice(0, 3).join('.')})`;
          return `${head} top=${Math.round(r.top)} bottom=${Math.round(r.bottom)} vh=${innerHeight} opacity=${cs.opacity} transform=${cs.transform} anims=[${anims}] onTop=${onTop}`;
        })));
      }
      await page.screenshot({ path: path.join(OUT, `tour-${name}-${motion}.png`) });
      tourLines.push(`[${name} motion=${motion}]`, ...lines, ...(errors.length ? [`errors: ${errors.slice(0, 4).join(' | ')}`] : []));
      await ctx.close();
    }
    if (b !== browser) await b.close();
  }
  console.log(`::notice title=tour iphone-15 engines::${tourLines.join('%0A')}`);
  await browser.close();
  for (const p of procs) p.kill();
  feed.close();
  process.exit(0);
}
async function shoot(base, hash, file, { width = 1280, height = 800, before = null, wait = 1200, motion = false, frames = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: 'dark', locale: 'en-US', timezoneId: 'Europe/Zurich', reducedMotion: motion ? 'no-preference' : 'reduce' });
  await ctx.addInitScript(() => {
    // The first-open briefings would cover every screenshot; they're captured on purpose below.
    for (const k of ['daydeck.study.briefingSeen', 'daydeck.calendar.briefingSeen', 'daydeck.quests.layersBriefingSeen', 'daydeck.study.noCalendarImport']) localStorage.setItem(k, '1');
  });
  const page = await ctx.newPage();
  // Keep the (virtual) cursor away from the hover sidebar, or it opens over the page.
  await page.mouse.move(width - 4, height - 4);
  await page.goto(`${base}/${hash}`, { waitUntil: 'networkidle' });
  if (before) await before(page);
  await page.mouse.move(width - 4, height - 4);
  await sleep(wait);
  await page.screenshot({ path: path.join(OUT, file) });
  console.log(`[shot] ${file}`);
  // Animated guides: `frames(page, snap)` takes more pictures while they play.
  if (frames) await frames(page, async (name) => {
    await page.screenshot({ path: path.join(OUT, name) });
    console.log(`[shot] ${name}`);
  });
  await ctx.close();
}

// First launch (fresh install)
await shoot(fresh, '', 'welcome-how-it-works.png', { width: 1100, height: 820 });
await shoot(fresh, '', 'welcome-sections.png', {
  width: 1100,
  height: 860,
  before: async (p) => {
    await p.getByRole('button', { name: /Skip intro/ }).click();
    await p.getByRole('button', { name: /Notes/ }).click();
  },
});
// Study step: choose the degree (+ start of studies) …
const toStudy = async (p) => {
  await p.getByRole('button', { name: /Skip intro/ }).click();
  await p.getByRole('button', { name: /^Continue$/ }).click();
  await p.getByRole('radio', { name: /^Biotechnologie/ }).click();
};
await shoot(fresh, '', 'welcome-study.png', { width: 1100, height: 1100, before: toStudy });
// … "My degree isn't listed" → import → the program-file guide (animated: one frame per step)
await shoot(fresh, '', 'welcome-study-import.png', {
  width: 1100,
  height: 1100,
  motion: true,
  wait: 2200,
  before: async (p) => {
    await toStudy(p);
    await p.getByRole('button', { name: /My degree isn’t listed/ }).click();
    await p.getByRole('button', { name: /Import the full study plan/ }).click();
  },
  frames: async (p, snap) => {
    for (let i = 2; i <= 4; i++) {
      await p.getByRole('button', { name: new RegExp(`^${i}`) }).first().click();
      await sleep(2200);
      await snap(`welcome-study-import-step${i}.png`);
    }
  },
});
// … and the timetable step with the FHNW guide (frames mid-animation)
await shoot(fresh, '', 'welcome-timetable.png', {
  width: 1100,
  height: 1200,
  motion: true,
  wait: 1700,
  before: async (p) => {
    await p.getByRole('button', { name: /Skip intro/ }).click();
    await p.getByRole('button', { name: /^Continue$/ }).click();
    await p.getByRole('radio', { name: /Umweltingenieurswesen/ }).click();
    await p.getByRole('button', { name: /Save and continue/ }).click();
    await p.getByRole('heading', { name: 'Add your timetable' }).waitFor();
  },
  frames: async (p, snap) => {
    for (const [i, ms] of [[2, 1700], [3, 2300], [4, 2400]]) {
      await p.getByRole('button', { name: new RegExp(`^${i}`) }).first().click();
      await sleep(ms);
      await snap(`welcome-timetable-step${i}.png`);
    }
  },
});

// The app with demo data
await shoot(demo, '#/today', 'today.png', { width: 1440, height: 900, wait: 2500 });
await shoot(demo, '#/calendar?view=week', 'calendar-week.png', { width: 1440, height: 900, wait: 2000 });
await shoot(demo, '#/study', 'study.png', { width: 1440, height: 900 });
await shoot(demo, '#/today', 'today-phone.png', { width: 390, height: 844, wait: 2500 });
await shoot(demo, '#/settings', 'settings.png', { width: 1440, height: 1000 });

await browser.close();
for (const p of procs) p.kill();
feed.close();
console.log(`[shot] done → ${OUT}`);
