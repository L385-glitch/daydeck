# Daydeck

A self-hosted, feature-rich **daily dashboard** that runs as a single Docker container on your TrueNAS Scale server and is accessed through Tailscale.

Everything you need to plan the day in one dark-mode, responsive web app:

| Module | What it does |
|---|---|
| **Today** | One-glance overview: today's calendar events, open tasks, routines due today, open study deadlines |
| **Calendar** | Month view fed by **multiple ICS calendar feeds** (Google & friends, no OAuth), per-calendar colors + filters |
| **Tasks** | Priority + due-date to-do list with one-tap completion |
| **Routines** | Daily / weekday routines with done-logging and current streak counter |
| **Shopping** | Simple list with bulk "clear bought" |
| **Notes** | Markdown notes with pin, preview mode, and a small renderer |
| **Study** | Bachelor-study tracker: courses, sheets/deadlines/exams per course, open-item summary |
| **Projects** | Long-running projects (home server, study stuff) with status, progress and links |

## Architecture

- **One container, one Node.js process** — no database server, no queue, nothing to babysit.
- Backend: **Fastify** + **better-sqlite3** (file-based `app.db`, WAL mode)
- Frontend: **Svelte 5** built with **Vite** + **Tailwind CSS 4**, served as static files by the backend (SPA fallback included)
- Auth: a single **6-digit PIN** (logged to the container once on first boot) sets an HMAC-signed, httpOnly session cookie valid for 30 days. Tailscale is the real access gate — Daydeck only listens on your private network.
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
│       ├── index.js # entrypoint (static hosting, auth hook, listen)
│       ├── db.js    # schema + helpers
│       ├── auth.js  # PIN + HMAC session cookie
│       ├── ics.js   # ICS parser, recurrence, Google feed polling
│       └── routes/  # tasks, routines, shopping, notes, study, projects, settings
├── client/          Svelte 5 + Vite + Tailwind frontend
│   └── src/{App.svelte, pages/, components/, lib/}
├── Dockerfile       multi-stage: build frontend, run in node:22-alpine
├── docker-compose.yml
└── package.json     npm workspaces + scripts
```

## Development (local)

Requires Node.js 20+ (22 recommended).

```bash
npm install
npm run dev:server   # API on http://localhost:3000
npm run dev:client   # Vite dev server on http://localhost:5173 (proxies /api)
```

Open http://localhost:5173 and enter the PIN from the server console (printed on first boot, e.g. `[auth] Generated initial login PIN: 123456`).

## Deployment on TrueNAS Scale (recommended)

Daydeck is a plain Docker image — no Scale "Apps" catalog entry needed.

### 1. Get the code onto the server

Any of these works (via Tailscale SSH is easiest):

```bash
ssh luca@<truenas-tailscale-ip>
sudo mkdir -p /var/docker/daydeck && sudo chown $USER /var/docker/daydeck
git clone https://github.com/L385-glitch/daydeck.git /var/docker/daydeck
```

### 2. Build and start

TrueNAS Scale 24.10+ ships Docker + Compose out of the box (enable it under **System → Update → Release Options** if you are on an older train, or use the `docker`/`docker compose` CLI from a shell):

```bash
cd /var/docker/daydeck
docker compose up -d --build
```

First build takes a couple of minutes (it compiles better-sqlite3 and the frontend inside the image).

### 3. Get your PIN

```bash
docker logs daydeck 2>&1 | grep PIN
```

You only see the PIN on the boot where it was generated (it is stored hashed afterwards). **Forget it or the DB?** Delete the DB and it regenerates on next boot:

```bash
docker compose down && rm -f data/app.db* && docker compose up -d
```

### 4. Connect through Tailscale

Point your browser at:

```
http://<truenas-tailscale-30-ip>:3000
```

Enter the PIN → you're in. Daydeck is not exposed on the LAN or the internet beyond what Tailscale lets through, so no firewall rules, no reverse proxy, no TLS termination needed (Tailscale's WireGuard tunnel provides encryption and auth).

## Calendar setup (multiple calendars)

Add as many calendars as you like — each is just an ICS feed URL.

1. In [Google Calendar](https://calendar.google.com) → settings (⚙) → the calendar you want → **Settings and sharing** → **Integrate with other calendars** → copy the **Private address (iCal)** URL. (Any ICS feed works — CalDAV, other providers, …)
2. Open **Settings** in the app → **Calendars** → fill in a name, paste the URL, pick a color, click **Add**. Events appear immediately; the poller keeps them fresh every 5 minutes.
3. Each calendar row has **Sync** (force one), a **hide/show** toggle, and **Remove**. **Sync all now** refreshes everything at once.

> Recurring events are expanded server-side (no client-side ICS engine needed). Timezones are converted to UTC and rendered in the browser's local timezone.
>
> On the **Calendar** page, each calendar's events are colored and the legend chips let you hide/show individual calendars. Your existing single `calendar_url` is migrated automatically to a calendar row on first start.

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Listen port |
| `HOST` | `0.0.0.0` | Listen address |
| `DATA_DIR` | `/data` | Where `app.db` lives (back this volume up!) |
| `TZ` | — | Timezone for container logs (cosmetic) |
| `CAL_SYNC_MINUTES` | `5` | Google Calendar poll interval |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` |
| `PUBLIC_DIR` | `client/dist` | Path to the built frontend (auto-detected) |

## Backups

Everything lives in **one file**: `data/app.db` (+ WAL side files). Back it up however you normally back up Scale data (snapshot / sync job / `rsync`). A cold copy is safe while the container is stopped; with WAL enabled, use `sqlite3 app.db ".backup backup.db"` if you must copy a live DB.

## Ops cheat sheet

```bash
docker compose logs -f daydeck     # follow logs
docker compose restart daydeck     # restart
docker compose down                # stop
docker compose up -d --build       # rebuild + update
du -sh data/                       # check DB size
```

## Security notes

- The app **trusts its network boundary**: it assumes only Tailscale peers can reach port 3000. Don't publish that port to your LAN or the internet — then the PIN is your only lock.
- The session cookie is httpOnly + SameSite=Lax and signed with a random per-install secret in the DB; it does not expire on its own for 30 days (log out via Settings → Sign out, or wait).
- The ICS feed URL contains a secret token — treat the DB as sensitive (it stores it).

## Roadmap ideas

- OAuth-based Google Calendar (replace ICS polling)
- Push/reminders (local notifications on open clients)
- Recurring tasks + subtasks
- Study: exam countdowns on the Today page, per-semester filter views
- Export/backup endpoint (download `app.db` from the app)
