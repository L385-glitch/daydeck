# Daydeck

A self-hosted, feature-rich **daily dashboard** that runs as a single Docker container on your TrueNAS Scale server and is accessed through Tailscale.

Everything you need to plan the day in one dark-mode, responsive web app:

![The Today page: this week's schedule with weather, routines, tasks, a study quick-add and notes](docs/screenshots/today.png)

<p align="center">
  <img src="docs/screenshots/calendar-week.png" alt="Calendar, week view" width="49%">
  <img src="docs/screenshots/study.png" alt="Study: credits, grade average, this semester's courses and module groups" width="49%">
</p>

<sub>Screenshots with invented demo data, taken automatically (`.github/workflows/screenshots.yml`).</sub>

| Module | What it does |
|---|---|
| **Today** | One-glance overview: today's calendar events (with per-day weather icons), open tasks, routines due today, open study deadlines |
| **Calendar** | Month view fed by **multiple ICS calendar feeds** (Google & friends, no OAuth), per-calendar colors + filters |
| **Tasks** | Priority + due-date to-do list with one-tap completion |
| **Routines** | Daily / weekday routines with done-logging and current streak counter |
| **Notes** | Markdown notes with pin, preview mode, and a small renderer |
| **Study** | Study tracker: courses, deadlines/exams per course, grades with a credit-weighted average. Three setup levels (just courses · your degree · a full study plan from a program file), any term system and grading scale |
| **Quests** | Goals that group your tasks. **Home** (today's tasks with a timer), **Calendar** (the time log: edit, move, resize or delete blocks, log forgotten time), **Focus** (stopwatch or Pomodoro), **Quests** (progress, hours per week against a target; upcoming exams are suggested as quests that end on the exam day, keep their course, join a "Pass all exams this semester" goal and start with a "Learn the course" task), **Direction** (areas › goals › quests › tasks as one board), **Review** (the week in numbers, a short reflection whose top 3 become next week's tasks, a Sunday-evening reminder). One timer at a time, kept on the server; a reminder after 3 h and an automatic stop after 12 h. In the desktop app the running timer sits in the menu bar / tray, and **Ctrl/Cmd+Alt+T** stops it or starts the last task again. Only tasks are timed, and the task's quest lights up while it runs |
| **Notifications** | Push reminders to your iPhone (via ntfy) for tasks & study deadlines that are due today, due soon or overdue |

**Sections.** Today, Calendar, Tasks, Routines, Study and Quests are always on. **Work** and **Notes** are
optional: a new install asks on first launch which ones you want, and you can switch them any time in
**Settings → Sections**. Switching a section off only hides it (tab, Today widgets, API, reminders); its data
stays in the database and is back when you switch it on again. Existing installs keep every section on.

## Architecture

- **One container, one Node.js process** — no database server, no queue, nothing to babysit.
- Backend: **Fastify** + **better-sqlite3** (file-based `app.db`, WAL mode)
- Frontend: **Svelte 5** built with **Vite** + **Tailwind CSS 4**, served as static files by the backend (SPA fallback included)
- Access control: **none built in** — the app trusts its network boundary. Keep it behind Tailscale (or another private network); anyone who can reach the port can use it.
- Calendars: the app polls **any number of ICS feed URLs** (Google private feeds, CalDAV, …) every 5 minutes (configurable), parses the ICS (recurrence expansion, timezones, all-day events) and stores events in SQLite, tagged per calendar.

```
Tailscale LAN ──► host port 3000 ──► daydeck container (Fastify + SQLite)
                                            │
                                            ├──► your ICS calendar feeds (outbound HTTPS, 5-min poll)
                                            └──► ntfy container (localhost:2020, push reminders)
                                                      ▲
iPhone (ntfy app) ── Tailscale ── host port 2020 ────┘
```

## Repository layout

```
├── server/          Fastify API + SQLite + ICS sync
│   └── src/
│       ├── index.js # entrypoint (static hosting, listen)
│   ├── db.js    # schema + helpers
│   ├── ics.js   # ICS parser, recurrence, Google feed polling
│   ├── notify.js# ntfy push reminders (due/overdue checks + poller)
│   ├── data/    # study roadmap seed
│   └── routes/  # tasks, routines, notes, study, weather, settings, notifications
├── client/          Svelte 5 + Vite + Tailwind frontend
│   └── src/{App.svelte, pages/, components/, lib/}
├── desktop/         Electron shell + electron-builder config (macOS .dmg, Windows .exe)
├── .github/workflows/docker.yml  CI: image tagged `main` + commit hash on every push to main
├── .github/workflows/desktop.yml CI: build + smoke-test the Windows app on branches / PRs, Mac too on releases
├── .github/workflows/release.yml release: `vX.Y.Z` tag → image `X.Y.Z` + `latest` + desktop apps + GitHub Release
├── truenas.yaml                  Compose YAML for TrueNAS "Apps → Install via YAML"
├── Dockerfile       multi-stage: build frontend, run in node:22-alpine
├── docker-compose.yml            for the plain Docker-CLI deployment
└── package.json     npm workspaces + scripts
```

## Development (local)

Requires Node.js 20+ (22 recommended).

```bash
npm install
npm run dev:server   # API on http://localhost:3000
npm run dev:client   # Vite dev server on http://localhost:5173 (proxies /api)
```

Open http://localhost:5173.

**Trying Quests with mock data** (never touches your real data): fill a separate test database, then run the
server on it.

```bash
DATA_DIR=/tmp/daydeck-test npm run seed:quests --workspace server
DATA_DIR=/tmp/daydeck-test npm run dev:server
```

The seed refuses to run without `DATA_DIR`, on the default data folder, or on a database that already has tasks.
With Docker, start a container on a new, empty volume and run `docker exec <container> node server/scripts/seed-quests.mjs`
(the real NAS database has tasks, so the seed refuses to run there).

## Desktop app (macOS / Windows)

Daydeck also runs as a desktop app — same server and UI in one window, data in the OS app-data folder,
updates itself. Downloads: **[Daydeck.dmg](https://github.com/L385-glitch/daydeck/releases/latest/download/Daydeck.dmg)**
(Apple Silicon) · **[Daydeck-Setup.exe](https://github.com/L385-glitch/daydeck/releases/latest/download/Daydeck-Setup.exe)**
(Windows). The apps aren't signed with a paid certificate, so the first launch needs one extra click —
see **[desktop/INSTALL.md](desktop/INSTALL.md)** for the steps and for building it yourself.
The app can also **connect to this Docker install** as its backend (Settings → This computer): same data
everywhere, live, with reminders as native notifications on the computer.

## Deployment on TrueNAS Scale

Daydeck runs as a prebuilt Docker image from the **GitHub Container Registry**
(`ghcr.io/l385-glitch/daydeck`). Every push to `main` is built automatically by
GitHub Actions (`.github/workflows/docker.yml`) — nothing is built on the server.

### Option A: TrueNAS "Apps" (recommended)

Managed by the TrueNAS UI — you get the native **log viewer**,
**start/stop/restart** buttons and one-click **updates**.

**One-time setup**

1. If you previously ran the Docker-CLI version, stop and remove that
   container first (it would keep port 3000):

   ```bash
   sudo docker stop daydeck && sudo docker rm daydeck
   ```

   Keep the `data/` folder of your old clone (e.g. `/mnt/<pool>/Apps/daydeck/data`)
   — the app mounts it, so nothing is lost. Everything else in the old clone
   can be deleted.

2. TrueNAS UI: **Apps → Discover → ⋮ (three dots) → Install via YAML**.

3. Set **App name** to `daydeck`.

4. Paste the content of [`truenas.yaml`](truenas.yaml) into the YAML editor,
   fill in the `<...>` values and the weather location, and click **Deploy**.
   Keep your filled-in copy outside the repo (e.g. `truenas.local.yaml`, which git ignores).

**Updating**

1. Merge your changes into `main`. Every push to `main` builds an image tagged
   `main` and with the commit hash — handy for testing, but `latest` doesn't move.
2. Release: on GitHub, **Actions → Release → Run workflow**, enter the new
   version (e.g. `1.0.1`) and click **Run workflow**. It creates the `v1.0.1`
   tag, builds the image (amd64 + arm64), tags it `1.0.1`, `1.0` and `latest`
   and creates a GitHub Release (about 10–15 minutes). Pushing a tag from a
   terminal (`git tag v1.0.1 && git push origin v1.0.1`) does the same.
   Bump `version` in `package.json` along the way (only a warning if you don't).
3. TrueNAS UI: **Apps → Installed → daydeck → ⋮ → Update** (pulls `latest`;
   pin `:1.0.1` in the YAML instead if you want to update only on purpose).

### Option B: Docker CLI (alternative)

If you prefer managing the container from a shell:

```bash
ssh <user>@<truenas-tailscale-ip>
sudo mkdir -p /var/docker/daydeck && sudo chown $USER /var/docker/daydeck
git clone https://github.com/L385-glitch/daydeck.git /var/docker/daydeck
cd /var/docker/daydeck
docker compose up -d --build
```

First build takes a couple of minutes (it compiles better-sqlite3 and the
frontend inside the image).

### Connect through Tailscale

Point your browser at:

```
http://<truenas-tailscale-30-ip>:3000
```

You're in. Daydeck is not exposed on the LAN or the internet beyond what Tailscale lets through, so no firewall rules, no reverse proxy, no TLS termination needed (Tailscale's WireGuard tunnel provides encryption and access control).

**Opening Daydeck without a connection** (e.g. on the train) only works over `https://`: browsers don't let a page on plain `http://` keep itself for offline use. While Daydeck is already open, `http://` is fine: it shows what it last loaded and sends your changes when the connection is back. For https, let Tailscale do it, on the machine that runs Daydeck:

```bash
tailscale serve --bg 3000
```

Daydeck is then at `https://<machine>.<your-tailnet>.ts.net` (switch on MagicDNS and HTTPS certificates in the Tailscale admin console first). Open that address once on the phone and add it to the home screen.

## Study setup

The first time you open **Study** (or in the first-launch screen) it asks one question: **choose your degree from
the list**. The list holds the built-in templates (`server/src/data/templates/`), grouped by school; picking one
sets up every course, the module groups and the credits you need.

**My degree isn't listed** offers three ways instead:

- **Just my courses** — no degree info.
- **Enter the basics** — program, total credits, semesters, term system (HS/FS · WS/SS · Fall/Spring) and grading
  scale (Swiss 1–6 · German 1–5 · percent · GPA). Gives credit progress and a semester planner, no module groups.
- **Import the full study plan** — a **program file** (`.json`), with a short animated guide: get the study plan PDF →
  give it to an AI chat (Claude, ChatGPT, …) with the prompt → save the answer as `program.json` → choose it.
  **Study settings → Export program file** writes one, so classmates can share a plan.

Right after that comes the **timetable**: most of Study runs on your course timetable as a calendar feed (it turns
lectures into courses and knows which run this semester). Paste its ICS link and it's added and marked for Study
in one go.

### Adding a degree to the list

Built in: every bachelor's degree of the **FHNW Hochschule für Life Sciences** (10 degrees, plans for start
2024, 2025 and 2026). The list shows one entry per degree; "When did you start studying?" picks the plan
version (the newest one that started no later) and makes the semesters and the planner start there.

Drop a program file into `server/src/data/templates/` as `<id>.json` (lower-case letters, digits, dashes; never
rename it once released — installs remember the id). Besides the program-file fields it can have `school` (the
heading it's listed under), `degree` (ties the start-year versions of one degree together), `start` (e.g.
`"HS 2025"`), `calendarHint` (where students find their timetable feed), `calendarGuide` (`"fhnw"`: the animated
"copy your timetable link" guide) and `renames` (`{ "old name": "new name" }` when a newer plan renames
courses). Files that don't validate are skipped with a warning in the server log.

The FHNW files are made from the official "Studienpläne BSLS" PDFs by
`server/scripts/fhnw-studyplans/build.py` (Python + pdfplumber) — rerun it when new plans come out and check its
report.

Courses can carry **tags**; a course counts toward a module group whose name (or `tag`) matches one of its tags,
which covers minors, language requirements or "≥ 5 courses tagged X" (a group with `"unit": "modules"`).
Switching levels never deletes anything.

## Calendar setup (multiple calendars)

Add as many calendars as you like — each is just an ICS feed URL.

1. In [Google Calendar](https://calendar.google.com) → settings (⚙) → the calendar you want → **Settings and sharing** → **Integrate with other calendars** → copy the **Private address (iCal)** URL. (Any ICS feed works — CalDAV, other providers, …)
2. In the app open **Calendar** → **Calendar accounts** (below the calendar) → **Add a calendar feed (ICS)**, fill in a name and the URL, pick a color. Events appear immediately; the poller keeps them fresh every 5 minutes.
3. The same list has, per calendar, a colour picker, **show/hide**, a **Study** button (press it on your university timetable and Study imports your courses from it), **Sync** and **Remove**.

> Recurring events are expanded server-side (no client-side ICS engine needed). Timezones are converted to UTC and rendered in the browser's local timezone.
>
> On the **Calendar** page, each calendar's events are colored and the legend chips let you hide/show individual calendars. Your existing single `calendar_url` is migrated automatically to a calendar row on first start.

### Editable calendar (openCloud CalDAV)

ICS feeds are read-only. To create, edit and delete events from Daydeck, connect a CalDAV account — openCloud with its Radicale calendar service, or any other CalDAV server.

1. On the openCloud server, enable the Radicale integration (`radicale/radicale.yml` in the compose deployment). openCloud then serves calendars under `https://<your-domain>/caldav/`.
2. In openCloud, open your account settings → **App Tokens** and create a token for Daydeck. Your login password won't work for CalDAV.
3. In Daydeck, open **Calendar** → the gear icon below the calendar list → enter the server address (just `https://<your-domain>`), your openCloud username and the app token → **Connect**. Calendars are discovered via `/.well-known/caldav`; task-only lists and address books are skipped.

Changes show up within about 10 seconds while Daydeck is open in a browser (it checks for calendar changes every 10 s and pulls them from the CalDAV server), and within 30 s otherwise. How quickly your phone shows Daydeck's changes is up to the phone's own calendar refresh.

Events can repeat (every day, weekday, week, 2 weeks, month or year, or a custom cycle such as every 3 days or every 2 weeks on Tuesday and Thursday; ending never, on a date or after a number of times). Repeating events are written in your browser's timezone, so they stay at the same local time across daylight-saving changes. A location shows a map preview and an "Open in Google Maps" link in the event dialog.

**Study entries in the calendar.** Tasks, deadlines and exams added in the Study widget with a date are also created as events in a CalDAV calendar, so they show on your phone. The calendar is chosen below the widget's form ("Entries with a date go to…"); by default it's one whose name sounds like university (Uni, Study, ETH, …), otherwise the first one. Entries with a time become timed events (exams default to 2 hours), others are all-day. Editing or deleting the task updates or removes the event; completing it keeps the event. Choosing a calendar also adds your upcoming study entries that aren't in a calendar yet.

The Calendar page has Day, Week and Month views (keys: ← → to move, T today, D / W / M to switch, N new event). Day and Week show only the hours from the earliest to the latest event, stretched to fit the screen; **Full day** shows all 24 hours (e.g. to create or drop an event in the evening). Click an empty time slot to create an event there. Drag an event to move it: in Day and Week views to another time or day (snaps to 15 minutes), in Month view to another day; on touch screens press and hold first. Events can have their own colour (stored as the standard iCalendar COLOR property; Apple Calendar on iPhone shows only the calendar's colour).

Edits only touch title, time, location and notes — alarms, attendees and anything else other apps set are kept. Recurring events ask whether a change applies to **this event** or **all events**. If an event was changed on another device since the last sync, Daydeck refuses to overwrite it, reloads, and asks you to redo the change.

## Notifications (iPhone via ntfy)

Daydeck pushes reminders to your iPhone for every **task** and **study
deadline** that is *due today*, *due within the next hour* or *overdue* —
once per item (it remembers what it already announced, so recurring tasks
that roll forward get one fresh reminder each). No Apple developer account
needed: it goes through
[ntfy](https://ntfy.sh), a tiny open-source push server that ships as a
second container in the compose files.

**Setup (one time)**

1. Deploy — the `ntfy` container starts automatically next to daydeck
   (port 2020 on your TrueNAS).
2. On your iPhone: install the free **ntfy** app (App Store) → *add server*
   → `http://<your-TrueNAS-Tailscale-IP>:2020` → subscribe to the topic.
3. In daydeck: **Settings → Notifications (phone)** (click *Set up* the first time) → the topic is
   pre-filled (copy it into the ntfy app), tick *Enabled*, **Save**, then
   **Send test**. A notification on your phone = it works.

The ntfy URL is set to `http://ntfy:2020` (the container name) by default;
change it in Settings if you run ntfy elsewhere. Checks run every 15
minutes (`NOTIFY_CHECK_MINUTES`). If ntfy is unreachable, the error shows up
in the Settings card and retries on the next tick — nothing else is affected.

## Weather

The **Schedule** widget on the Today page shows a small
weather icon for each day (hover for label + temperature range). Forecasts come
from [Open-Meteo](https://open-meteo.com) (free, no API key) for the city picked in
**Settings → Weather** (or on the first-launch screen). Without a city the
`WEATHER_LAT` / `WEATHER_LON` environment variables are used; no location at all =
no weather shown. Forecasts are cached for an hour. If the service is unreachable
the icons simply don't show.

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Listen port |
| `HOST` | `0.0.0.0` | Listen address |
| `DATA_DIR` | `/data` | Where `app.db` lives (back this volume up!) |
| `TZ` | — | Container timezone, for logs and until Daydeck knows yours: days, times and reminders use your browser's timezone, sent automatically |
| `CAL_SYNC_MINUTES` | `5` | Poll interval for ICS feeds (e.g. Google Calendar) |
| `CALDAV_SYNC_SECONDS` | `30` | Background sync interval for CalDAV calendars (incremental, so cheap) |
| `LIVE_MAX_AGE_MS` | `8000` | While Daydeck is open, CalDAV changes are pulled at most this often |
| `NTFY_URL` | `http://ntfy:2020` | ntfy server base URL (fallback for Settings → Notifications) |
| `NTFY_TOPIC` | *(empty)* | ntfy topic (fallback for Settings → Notifications) |
| `NOTIFY_CHECK_MINUTES` | `15` | How often due/overdue tasks are checked for a push reminder |
| `WEATHER_LAT` | *(empty)* | Latitude for the daily weather forecast (Open-Meteo), used when no city is set in Settings. Empty = no weather shown |
| `WEATHER_LON` | *(empty)* | Longitude for the daily weather forecast (Open-Meteo) |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` |
| `PUBLIC_DIR` | `client/dist` | Path to the built frontend (auto-detected) |

## Backups

Everything lives in **one file**: `data/app.db` (+ WAL side files). Back it up however you normally back up Scale data (snapshot / sync job / `rsync`). A cold copy is safe while the container is stopped; with WAL enabled, use `sqlite3 app.db ".backup backup.db"` if you must copy a live DB.

**Settings → Data** downloads the same file from the app and restores one. A backup is not encrypted: it contains the CalDAV password and the private feed links, so keep it somewhere safe.

## Ops cheat sheet

Apps-managed (Option A): use the TrueNAS UI — **Apps → Installed → daydeck**
gives you logs, start/stop/restart and update.

Docker CLI (Option B):

```bash
docker compose logs -f daydeck     # follow logs
docker compose restart daydeck     # restart
docker compose down                # stop
docker compose up -d --build       # rebuild + update
du -sh data/                       # check DB size
```

## Security notes

- The app has **no built-in authentication** — it trusts its network boundary. Keep it reachable only from Tailscale (or another trusted private network); don't publish port 3000 to your LAN or the internet.
- The ICS feed URL contains a secret token — treat the DB as sensitive (it stores it).

## Roadmap ideas

- OAuth-based Google Calendar (replace ICS polling)
- Subtasks
- One task editor everywhere, and a search across tasks, notes and events

## Notes

Notes work like Apple Notes: the first line is the title, everything saves automatically, and deleted notes stay in **Recently Deleted** for 30 days. The toolbar has text styles (Title, Heading, Subheading, Body, Monostyled, lists, quote), checklists, tables, bold/italic/underline/strikethrough and links. Shortcuts: ⇧⌘L checklist, ⌥⌘T table, ⇧⌘T/H/J/B title/heading/subheading/body, ⌘⌥N new note, ⌘-click opens a link. Notes are stored as Markdown, so the Today widgets keep working.
