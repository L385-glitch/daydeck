# Daydeck

A self-hosted, feature-rich **daily dashboard** that runs as a single Docker container on your TrueNAS Scale server and is accessed through Tailscale.

Everything you need to plan the day in one dark-mode, responsive web app:

| Module | What it does |
|---|---|
| **Today** | One-glance overview: today's calendar events (with per-day weather icons), open tasks, routines due today, open study deadlines |
| **Calendar** | Month view fed by **multiple ICS calendar feeds** (Google & friends, no OAuth), per-calendar colors + filters |
| **Tasks** | Priority + due-date to-do list with one-tap completion |
| **Routines** | Daily / weekday routines with done-logging and current streak counter |
| **Shopping** | Simple list with bulk "clear bought"; cookbook recipes add their ingredients automatically |
| **Cookbook** | Personal recipe library + daily meal suggestions tuned to your diet, allergies and taste; one-tap shopping lists and a fullscreen cooking mode |
| **Notes** | Markdown notes with pin, preview mode, and a small renderer |
| **Study** | Bachelor-study tracker: courses, sheets/deadlines/exams per course, per-course grades (1–6) with running average, open-item summary |
| **Health** | Nutrition overview — live protein & energy from KalTrack (more to come) |
| **Notifications** | Push reminders to your iPhone (via ntfy) for tasks & study deadlines that are due today, due soon or overdue |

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
│   ├── data/    # curated seed recipes (cookbook)
│   └── routes/  # tasks, routines, shopping, cookbook, notes, study, health, weather, settings, notifications
├── client/          Svelte 5 + Vite + Tailwind frontend
│   └── src/{App.svelte, pages/, components/, lib/}
├── .github/workflows/docker.yml  CI: builds & pushes the image to GHCR on every push to main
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
2. Release: bump `version` in `package.json`, then tag and push it, e.g.
   `git tag v1.0.1 && git push origin v1.0.1`. GitHub Actions builds the image
   (amd64 + arm64) and tags it `1.0.1`, `1.0` and `latest` (a few minutes —
   watch it under the *Actions* tab of the repo).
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

## Calendar setup (multiple calendars)

Add as many calendars as you like — each is just an ICS feed URL.

1. In [Google Calendar](https://calendar.google.com) → settings (⚙) → the calendar you want → **Settings and sharing** → **Integrate with other calendars** → copy the **Private address (iCal)** URL. (Any ICS feed works — CalDAV, other providers, …)
2. In the app open **Calendar** → **Calendar accounts** (below the calendar) → **Add a calendar feed (ICS)**, fill in a name and the URL, pick a color. Events appear immediately; the poller keeps them fresh every 5 minutes.
3. The same list has, per calendar, a colour picker, **show/hide**, the **study** flag (import courses into Study), **Sync** and **Remove**.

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

## Health (KalTrack bridge)

The **Health** page and the **Health** widget on the Today page show today's
protein and calorie intake, live, from a separate
[KalTrack](https://github.com/L385-glitch/kaltrack) instance. Set the KalTrack
URL in the app UI under **Settings → KalTrack** (includes a Test button), or
via the `KALTRACK_URL` environment variable as a fallback (e.g.
`http://<nas-ip>:8770`). The profile to read is set there too (or via
`KALTRACK_USER`); if none is set and KalTrack has only one profile, that one is used. Since KalTrack 2.8 the profile PIN is enforced, so if the
profile has a PIN, enter it in **Settings → KalTrack** (or set `KALTRACK_PIN`);
Daydeck logs in once, keeps the session, and logs in again by itself if
KalTrack rejects it (e.g. after a PIN change). Daydeck polls KalTrack at most once per minute and shows the
profile's protein/energy totals against its targets. If KalTrack is down, the
widget just shows "KalTrack offline" — everything else in Daydeck keeps
working.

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
3. In daydeck: **Settings → Notifications (iPhone)** → the topic is
   pre-filled (copy it into the ntfy app), tick *Enabled*, **Save**, then
   **Send test**. A notification on your phone = it works.

The ntfy URL is set to `http://ntfy:2020` (the container name) by default;
change it in Settings if you run ntfy elsewhere. Checks run every 15
minutes (`NOTIFY_CHECK_MINUTES`). If ntfy is unreachable, the error shows up
in the Settings card and retries on the next tick — nothing else is affected.

## Cookbook

The **Cookbook** tab is a personal meal planner:

- **Onboarding** (first visit, editable later under *Preferences*): health goal +
  body metrics (drives calorie/protein targets via Mifflin-St Jeor — or your
  KalTrack targets when configured), meals you eat, snacks, diet, allergies,
  max cook time, favorite cuisines, a "never cook" list, pantry staples and a
  seasonal preference.
- **Daily suggestions**: 2 ideas per meal slot (plus snacks), deterministic per
  day, scored by likes, favorite cuisines, seasonality and "don't repeat what I
  cooked recently". Hard filters (diet, derived allergens, never-list, max
  time) are always applied. *Shuffle* draws a fresh batch.
- **Recipe library**: ~60 curated seed recipes plus your own (add/edit/delete
  via the form — seed recipes can be liked and cooked but not modified).
- **Shopping integration**: "+ List" on any recipe aggregates its ingredients
  (scaled to servings, pantry staples excluded, optional items skipped) into
  the Shopping list; items are tagged with a `recipe` chip and their source
  recipe in the note.
- **Cooking mode**: fullscreen view with an ingredient checklist and step-by-
  step guide; *Done* logs the meal in the cook log (which feeds the
  no-repeat scoring).

## Weather

The **Schedule** widget on the Today page shows a small
weather icon for each day (hover for label + temperature range). Forecasts come
from [Open-Meteo](https://open-meteo.com) (free, no API key) for the location
set via `WEATHER_LAT` / `WEATHER_LON` (no location set = no weather shown) and are cached
for an hour. If the service is unreachable the icons simply don't show.

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Listen port |
| `HOST` | `0.0.0.0` | Listen address |
| `DATA_DIR` | `/data` | Where `app.db` lives (back this volume up!) |
| `TZ` | — | Container timezone for logs. Work days and calendar entries use your browser's timezone, sent automatically |
| `CAL_SYNC_MINUTES` | `5` | Poll interval for ICS feeds (e.g. Google Calendar) |
| `CALDAV_SYNC_SECONDS` | `30` | Background sync interval for CalDAV calendars (incremental, so cheap) |
| `LIVE_MAX_AGE_MS` | `8000` | While Daydeck is open, CalDAV changes are pulled at most this often |
| `NTFY_URL` | `http://ntfy:2020` | ntfy server base URL (fallback for Settings → Notifications) |
| `NTFY_TOPIC` | *(empty)* | ntfy topic (fallback for Settings → Notifications) |
| `NOTIFY_CHECK_MINUTES` | `15` | How often due/overdue tasks are checked for a push reminder |
| `KALTRACK_URL` | *(empty)* | Base URL of a KalTrack instance (e.g. `http://<nas-ip>:8770`). Fallback for the URL set in Settings → KalTrack. Empty = Health widget disabled |
| `KALTRACK_USER` | *(empty)* | KalTrack profile name the Health widget reads (fallback for Settings → KalTrack). Empty = the only profile, if there is just one |
| `KALTRACK_TOKEN` | *(empty)* | Set if your KalTrack instance uses a global `KALTRACK_TOKEN` |
| `KALTRACK_PIN` | *(empty)* | PIN of the KalTrack profile (needed since KalTrack 2.8 if the profile has one). Fallback for the PIN set in Settings → KalTrack |
| `WEATHER_LAT` | *(empty)* | Latitude for the daily weather forecast (Open-Meteo). Empty = no weather shown |
| `WEATHER_LON` | *(empty)* | Longitude for the daily weather forecast (Open-Meteo) |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` |
| `PUBLIC_DIR` | `client/dist` | Path to the built frontend (auto-detected) |

## Backups

Everything lives in **one file**: `data/app.db` (+ WAL side files). Back it up however you normally back up Scale data (snapshot / sync job / `rsync`). A cold copy is safe while the container is stopped; with WAL enabled, use `sqlite3 app.db ".backup backup.db"` if you must copy a live DB.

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
- Recurring tasks + subtasks
- Study: exam countdowns on the Today page, per-semester filter views
- Cookbook: weekly meal plan, meal-prep batch lists, one-tap "log to KalTrack"
- Export/backup endpoint (download `app.db` from the app)

## Notes

Notes work like Apple Notes: the first line is the title, everything saves automatically, and deleted notes stay in **Recently Deleted** for 30 days. The toolbar has text styles (Title, Heading, Subheading, Body, Monostyled, lists, quote), checklists, tables, bold/italic/underline/strikethrough and links. Shortcuts: ⇧⌘L checklist, ⌥⌘T table, ⇧⌘T/H/J/B title/heading/subheading/body, ⌘⌥N new note, ⌘-click opens a link. Notes are stored as Markdown, so the Today widgets keep working.
