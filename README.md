# Daydeck

A self-hosted, feature-rich **daily dashboard** that runs as a single Docker container on your TrueNAS Scale server and is accessed through Tailscale.

Everything you need to plan the day in one dark-mode, responsive web app:

| Module | What it does |
|---|---|
| **Today** | One-glance overview: today's calendar events (with per-day weather icons), open tasks, routines due today, open study deadlines |
| **Calendar** | Month view fed by **multiple ICS calendar feeds** (Google & friends, no OAuth), per-calendar colors + filters |
| **Tasks** | Priority + due-date to-do list with one-tap completion |
| **Routines** | Daily / weekday routines with done-logging and current streak counter |
| **Shopping** | Simple list with bulk "clear bought" |
| **Notes** | Markdown notes with pin, preview mode, and a small renderer |
| **Study** | Bachelor-study tracker: courses, sheets/deadlines/exams per course, open-item summary |
| **Health** | Nutrition overview — live protein & energy from KalTrack (more to come) |

## Architecture

- **One container, one Node.js process** — no database server, no queue, nothing to babysit.
- Backend: **Fastify** + **better-sqlite3** (file-based `app.db`, WAL mode)
- Frontend: **Svelte 5** built with **Vite** + **Tailwind CSS 4**, served as static files by the backend (SPA fallback included)
- Access control: **none built in** — the app trusts its network boundary. Keep it behind Tailscale (or another private network); anyone who can reach the port can use it.
- Calendars: the app polls **any number of ICS feed URLs** (Google private feeds, CalDAV, …) every 5 minutes (configurable), parses the ICS (recurrence expansion, timezones, all-day events) and stores events in SQLite, tagged per calendar.

```
Tailscale LAN ──► host port 3000 ──► daydeck container (Fastify + SQLite)
                                           │
                                           └──► your ICS calendar feeds (outbound HTTPS, 5-min poll)
```

## Repository layout

```
├── server/          Fastify API + SQLite + ICS sync
│   └── src/
│       ├── index.js # entrypoint (static hosting, listen)
│       ├── db.js    # schema + helpers
│       ├── ics.js   # ICS parser, recurrence, Google feed polling
│       └── routes/  # tasks, routines, shopping, notes, study, health, weather, settings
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

   Keep the `data/` folder of your old clone (e.g. `/mnt/pool1/Apps/daydeck/data`)
   — the app mounts it, so nothing is lost. Everything else in the old clone
   can be deleted.

2. TrueNAS UI: **Apps → Discover → ⋮ (three dots) → Install via YAML**.

3. Set **App name** to `daydeck`.

4. Paste the content of [`truenas.yaml`](truenas.yaml) into the YAML editor
   and click **Deploy**.

**Updating**

1. Push your code changes to GitHub (`git push`).
2. GitHub Actions builds and pushes the new image (a few minutes —
   watch it under the *Actions* tab of the repo).
3. TrueNAS UI: **Apps → Installed → daydeck → ⋮ → Update**.

### Option B: Docker CLI (alternative)

If you prefer managing the container from a shell:

```bash
ssh luca@<truenas-tailscale-ip>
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
2. Open **Settings** in the app → **Calendars** → fill in a name, paste the URL, pick a color, click **Add**. Events appear immediately; the poller keeps them fresh every 5 minutes.
3. Each calendar row has **Sync** (force one), a **hide/show** toggle, and **Remove**. **Sync all now** refreshes everything at once.

> Recurring events are expanded server-side (no client-side ICS engine needed). Timezones are converted to UTC and rendered in the browser's local timezone.
>
> On the **Calendar** page, each calendar's events are colored and the legend chips let you hide/show individual calendars. Your existing single `calendar_url` is migrated automatically to a calendar row on first start.

## Health (KalTrack bridge)

The **Health** page and the **Health** widget on the Today page show today's
protein and calorie intake, live, from a separate
[KalTrack](https://github.com/L385-glitch/kaltrack) instance. Set the KalTrack
URL in the app UI under **Settings → KalTrack** (includes a Test button), or
via the `KALTRACK_URL` environment variable as a fallback (e.g.
`http://100.99.134.99:8770`); `KALTRACK_USER` picks the profile to read
(default `Luca`). Daydeck polls KalTrack at most once per minute and shows the
profile's protein/energy totals against its targets. If KalTrack is down, the
widget just shows "KalTrack offline" — everything else in Daydeck keeps
working.

## Weather

The **Schedule** and **This week** widgets on the Today page show a small
weather icon for each day (hover for label + temperature range). Forecasts come
from [Open-Meteo](https://open-meteo.com) (free, no API key) for the location
set via `WEATHER_LAT` / `WEATHER_LON` (defaults to Muttenz, CH) and are cached
for an hour. If the service is unreachable the icons simply don't show.

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Listen port |
| `HOST` | `0.0.0.0` | Listen address |
| `DATA_DIR` | `/data` | Where `app.db` lives (back this volume up!) |
| `TZ` | — | Timezone for container logs (cosmetic) |
| `CAL_SYNC_MINUTES` | `5` | Google Calendar poll interval |
| `KALTRACK_URL` | *(empty)* | Base URL of a KalTrack instance (e.g. `http://100.99.134.99:8770`). Fallback for the URL set in Settings → KalTrack. Empty = Health widget disabled |
| `KALTRACK_USER` | `Luca` | KalTrack profile name the Health widget reads |
| `KALTRACK_TOKEN` | *(empty)* | Set if your KalTrack instance uses a global `KALTRACK_TOKEN` |
| `WEATHER_LAT` | `47.5167` | Latitude for the daily weather forecast (Open-Meteo) |
| `WEATHER_LON` | `7.6500` | Longitude for the daily weather forecast (Open-Meteo) |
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
- Push/reminders (local notifications on open clients)
- Recurring tasks + subtasks
- Study: exam countdowns on the Today page, per-semester filter views
- Export/backup endpoint (download `app.db` from the app)
