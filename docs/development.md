# Developing Daydeck

To install Daydeck, start with the [README](../README.md). The plan and the decisions behind it are in
[ROADMAP.md](../ROADMAP.md). The desktop app has its own notes in [desktop/INSTALL.md](../desktop/INSTALL.md#for-developers).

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

## Releases

Every push to `main` builds an image tagged `main` and with the commit hash, which is handy for testing. `latest`, which
the README tells people to use, only moves with a release.

To make a release: on GitHub, **Actions → Release → Run workflow**, enter the new version (e.g. `1.0.1`) and click
**Run workflow**. It creates the `v1.0.1` tag, builds the image (amd64 + arm64), tags it `1.0.1`, `1.0` and `latest`,
builds the desktop apps and creates a GitHub Release (about 10–15 minutes). Pushing a tag from a terminal
(`git tag v1.0.1 && git push origin v1.0.1`) does the same. Bump `version` in `package.json` along the way (only a
warning if you don't).

To build the image yourself instead of using the published one, run `docker compose up -d --build` in a clone of this
repo ([`docker-compose.yml`](../docker-compose.yml), with ntfy). [`truenas.yaml`](../truenas.yaml) is the full version
for TrueNAS, also with ntfy. Keep your filled-in copy outside the repo (e.g. `truenas.local.yaml`, which git ignores).

## The animated install guides

The animations in the README are filmed from [`scripts/install-videos/films.html`](../scripts/install-videos/films.html).
When Windows, macOS or TrueNAS changes a dialog, edit the step there and in the README, then:

```bash
npm i --no-save playwright && npx playwright install chromium    # once; also needs ffmpeg
node scripts/install-videos/render.mjs --stills /tmp/stills      # quick look at every step
node scripts/install-videos/render.mjs windows                   # writes docs/install/windows.gif and .mp4
```

## Adding a degree to the list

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
