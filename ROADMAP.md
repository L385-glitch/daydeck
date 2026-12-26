# Daydeck Roadmap

Status: Phase 1, 2, 2b and 3 done (2026-11-30); only the OS-dialog screenshots of Phase 3 are open. Now: Phase 4 (Quests section) — built as PRs #29–#34, being tested. Visual overview: the "Daydeck Roadmap" whiteboard on claude.ai.

**Goal:** turn Daydeck from a personal dashboard for one NAS into an app friends can install
(Docker, macOS `.dmg`, Windows `.exe`) and configure for themselves, without breaking the
production instance that runs on Luca's TrueNAS.

**Order:** Phase 0 → 1 → 2 → 3 → 4. Modules come before packaging (otherwise friends get Luca's degree,
work contract and every section switched on). Desktop comes before Quest (gets the app to friends
sooner; Quest is the part most likely to grow). UX polish comes before Quest: phases 1–2 added a lot,
and new friends meet the onboarding first.

---

## Ground rules (apply to every phase)

The production instance runs on TrueNAS (`truenas.yaml`, data in `/mnt/pool1/Apps/daydeck/data`).
Nothing in this roadmap may break it.

- **Migrations are additive only.** Add tables/columns, never drop or rename destructively. All
  migrations stay idempotent (the existing `db.js` pattern). This also keeps rollback possible: an
  older image still runs on a newer DB.
- **Small, deployable PRs.** Each PR either changes nothing visible or adds one clearly-scoped thing.
- **Test against a copy of the real DB** before deploying: Settings → Data → *Download backup* on the NAS
  (or copy `app.db`) and run the new
  build with `DATA_DIR` pointing at the copy.
- **Back up `app.db` before each update.** Rollback = put the previous image tag back in `truenas.yaml`.
- Existing installs must look identical after an update unless the PR's purpose is a visible change.

---

## Phase 0 — Cleanup (≈ 1 evening)

Prepares the repo to go public and to be released properly.

- [x] Replace personal values with placeholders (they are visible in git history anyway, but should
      not be the defaults):
  - Tailscale IP `100.99.134.99` in `docker-compose.yml`, `truenas.yaml`, `README.md`,
    `client/src/pages/Settings.svelte` (placeholder) → `<truenas-tailscale-ip>`
  - Weather default `WEATHER_LAT=47.5167` / `WEATHER_LON=7.6500` (compose files, README,
    fallback in `server/src/routes/weather.js`)
  - `KALTRACK_USER=Luca` default, `ssh luca@…` in README
- [x] `HOST` default stays `0.0.0.0` for Docker; desktop builds will set `127.0.0.1` (the app has
      no login since `auth.js` was removed).
- [x] Versioning: semver tags `v1.x.y`; images tagged with the version (and `latest`).
- [x] `release.yml`: on tag push, build the Docker image (desktop jobs are added in Phase 2).
      Decision: `latest` = newest release (main builds are tagged `main` + commit hash);
      `truenas.yaml` uses `:latest`, pin `:X.Y.Z` to update only on purpose.
- [x] KalTrack profile is a Settings field (was hardcoded default `Luca`; installs that relied
      on it keep `Luca` via a one-time migration). Weather without a location = no weather.
- [ ] Repo can then be made public (audit done 2026-11-13: no secrets in any commit; only the
      personal details above).

---

## Phase 1 — Modules (≈ 1 week of evenings) — the foundation

### Decision: the "middle path"

Considered: (a) only hiding tabs in the frontend — leaky, backend keeps polling/notifying for hidden
sections; (b) truly separate backend packages per module — overkill for a single-user app, combinatorial
builds/tests, and raises "what happens to the data" on removal.

**Chosen:** the backend is *structured* as real modules, but **all modules are always installed and
all their migrations always run**. "Enabled" only controls tab, Today widgets, API routes and
background jobs/notifications. It never creates or deletes data. Disabling and re-enabling a module
restores all its data.

### Module sets

| Module | Type | Default |
|---|---|---|
| Today | core (the shell) | always on |
| Calendar | core | always on |
| Tasks | core | always on |
| Routines | core | always on |
| Study | core | always on |
| Work | optional | off for new installs |
| ~~Health (KalTrack)~~ | removed 2026-11-30 | the bridge wasn't used enough; data and settings left untouched |
| Notes | optional | off for new installs |
| Quests (Phase 4) | core (since 2026-12-09) | always on; was optional and opt-in before |

### Structure

```
server/src/modules/<id>/index.js  → { id, core, routes, migrations, jobs, notifications }
client/src/modules/<id>/index.js  → { nav tab, Today widgets, settings panel }
```

- Disabled module → no tab, no widgets, routes return 404, jobs and notifications off.
- Cross-module links go through explicit hooks:
  - Notifications (`server/src/notify.js`): each module *provides* its due items; disabled modules
    provide nothing.
  - Today widgets come from enabled modules (`client/src/lib/widgets.js` today is one hard-wired list).
  - Study → CalDAV sync (`server/src/studysync.js`) depends on Calendar; both core, fine.
- Known gotchas:
  - `server/src/routes/index.js` registers everything in one list and its destructured variable
    names don't match the imports (harmless now, confusing when splitting).
  - `client/src/lib/nav.js` `loadNavOrder()` resets the saved tab order whenever the number of tabs
    changes. With toggles it must tolerate missing/extra ids.
  - Background pollers started in `server/src/index.js` (`startPoller`, `startNotifyPoller`) and
    KalTrack polling must respect the enabled state.

### Migration of existing installs

On first start, if the `enabled_modules` setting is missing **and the DB already has data**, enable
every module that exists → the NAS looks unchanged. Only fresh installs start with core only.

### PR plan

1. [x] **PR 1 — pure refactor:** move code into module folders, everything still enabled, no visible
       change. Deploy to NAS and verify it is identical.
2. [x] **PR 2 — toggles:** `enabled_modules` setting + migration rule above, toggles in Settings,
       first-launch "pick what you want" screen.
3. [x] **PR 3 — defaults:** fresh installs default to core only.

### Generalize personal assumptions inside modules

**Study** (today driven by `server/src/data/roadmap.js`, re-applied on every start in `db.js`):
three setup levels, chosen on first open, upgradable later without losing data:
1. *Just track my courses* (default, zero setup): courses added by hand or imported from calendar;
   tasks/exams/grades work; no planner, no requirements.
2. *Set up my degree* (one short form, all defaulted): program name, total credits (180), semesters (6),
   term system (HS/FS, Winter/Summer, Fall/Spring, …), grading scale (Swiss 1–6 best=6, German 1–5
   best=1, percent, GPA). Enables credits progress, grade average, planner with free slots.
3. *Import a program file*: full module groups + minimum credits as JSON. Luca's FHNW
   Umwelttechnologie plan becomes the first template. Export/import so classmates share one file.
   (Tip for README: Claude can turn a study-plan PDF into this JSON.)

Underneath:
- [x] The three setup levels above: chooser on first open (new installs seed no plan), "Change setup"
      and "Export program file" in Study settings, import via the chooser.
- [x] Roadmap moves from `roadmap.js` into the DB: imported once, editable, updated from a template
      only on request (no more re-sync on every start). (`study_program` setting + `data/templates/`,
      `POST /api/study/program/apply-template`.)
- [x] QSQ flag → generic **tags** + requirements like "≥ 5 courses tagged X" (covers minors,
      language requirements, seminars). (A course counts toward a group named like one of its tags;
      `qsq` column kept in sync with the "QSQ Digitalisierung" tag for rollback.)
- [x] Settings for term labels, credit unit name (CP / ECTS / credits), default credits per course.
      (Study → ⚙: term system HS/FS · WS/SS · Fall/Spring, grading scale Swiss/German/percent/GPA,
      credit unit, default credits, total credits.)
- [x] Luca's existing data migrates automatically into the FHNW template — no visible change.

**Work** (`server/src/routes/work.js`): contract is hardcoded — `DEFAULT_HOURS_PER_DAY = 8.4`,
`DEFAULT_DAYS_PER_WEEK = 2`, `LEDGER_START_WEEK = '2026-W40'`, `LEDGER_START_MONTH = '2026-10'`.
- [x] Make these settings (keep current values as Luca's migrated settings). Ledger start is a
      setting ("Counting starts" in Work settings; adjustments count from its month); new installs start
      the week they're first started with an 8 h × 5 d default.

**Other:**
- [x] Weather location as a Settings field (city search; wins over the env vars).
- [x] KalTrack/ntfy collapsed to a "Set up" row unless configured.
- [x] Friendly first-launch screen: step 2 "Set your city for weather" + "Add your calendar", all optional.

---

## Phase 2 — Desktop apps (≈ 2–3 days)

macOS and Windows, **no Apple Developer account / no paid signing**.

- [x] **Electron shell** (`desktop/`): main process starts the existing Fastify server on
      `127.0.0.1` with a random free port, opens a window on it. `DATA_DIR` = OS app-data folder
      (`~/Library/Application Support/Daydeck`, `%APPDATA%\Daydeck`). Quitting stops the server.
      Decision: the port is random on *first* launch, then kept in `desktop.json` — localStorage
      (tab order, Today layout, offline queue) is per origin and would reset with a new port.
- [x] `better-sqlite3` rebuilt for Electron (`electron-builder install-app-deps`).
- [x] **macOS:** arm64 build (all M1+ MacBooks; add Intel/universal only if needed). **Ad-hoc signed**
      (`codesign -s -`) — Apple Silicon won't run fully unsigned arm64 code. `.dmg` with
      drag-to-Applications window.
- [x] **Windows:** NSIS `.exe` installer, unsigned.
- [x] **Self-updater:** Electron's built-in updater needs a signed Mac app, so build a small custom one:
      check GitHub Releases, download in the background, "Restart to update?". Files downloaded by the
      app itself don't get the quarantine flag, so updates skip the Gatekeeper prompt.
      (`desktop/updater.mjs`. Only testable end-to-end once the repo is public and two releases exist.)
- [x] Optional: native OS notifications instead of ntfy for desktop users. (The app polls its backend's
      `GET /api/notifications/due` and shows new items natively, deduped per computer in `notified.json`;
      Settings → This computer. Same mechanism works with a remote backend.)
- [x] **Desktop app ↔ Daydeck server:** the app can use a Docker install (e.g. the NAS) as its backend
      instead of its own data — live sync with browser and phone, native reminders kept (they poll the
      backend). Settings → This computer → Data; unreachable server at launch → Try again / use this
      computer's data / Quit; menu fallback for older servers.
- [x] Add mac + windows jobs to `release.yml` (via the reusable `desktop.yml`, which also builds
      and smoke-tests the Windows app on every branch/PR; the Mac app only on releases or by hand,
      because GitHub's Mac runners are often unavailable).

**Friend install flow (document in README with screenshots / a short video):**
- macOS: direct link `…/releases/latest/download/Daydeck.dmg` → drag to Applications → open → "Done"
  on the warning → System Settings → Privacy & Security → **Open Anyway** → Open. Once only.
  Fallback if "damaged": `xattr -dr com.apple.quarantine /Applications/Daydeck.app` (not for non-techy friends).
- Windows: SmartScreen "Windows protected your PC" → **More info → Run anyway**. Once only.
- Best for non-techy friends: do the first install with them in person.

---

## Phase 2b — Settings: version & backup (≈ 1–2 evenings)

Small, self-contained, and worth having before friends run their own installs: they need to tell
which version they're on, and they own their data with no NAS backup behind it. Two PRs, version first.

- [x] **Release tag in Settings.** A small "Daydeck v1.3.0" line at the bottom of Settings showing the
      version the *backend* runs (not the client bundle), from a new `GET /api/version`
      → `{ version, commit, channel }`.
  - Docker: the image doesn't know its version today. Pass `DAYDECK_VERSION` / `DAYDECK_COMMIT` as
    build args in `release.yml` and `docker.yml` → `ENV` in the `Dockerfile`. Main builds show
    `main · <short sha>`, releases show `v1.3.0`, local dev falls back to `package.json` + "dev".
  - Desktop: the Electron main process passes `app.getVersion()` to the server via the same env var.
  - Bump the root/server `package.json` version on release (`server/package.json` still says 1.0.0)
    so the fallback is sane.
  - Optional: in Docker, a "newer release available" hint (desktop already has the updater).
- [x] **Export / import `app.db` in Settings** ("Data" card). (Snapshot via `VACUUM INTO` — consistent
      under WAL like `db.backup()`, synchronous and compact; import staged as `app.db.pending`, swapped
      at the next start, restart via `server/src/host.js`.)
  - **Export:** `GET /api/backup` streams a consistent snapshot as `daydeck-YYYY-MM-DD.db`. Use
    better-sqlite3's `db.backup()` into a temp file, *not* a raw file copy: the DB runs in WAL mode,
    so copying `app.db` alone can miss recent writes.
  - **Import:** upload a `.db`, then validate before touching anything (SQLite header,
    `PRAGMA integrity_check`, has Daydeck tables). Confirm dialog ("replaces all your data").
    Before swapping, the current DB is saved as `app.db.before-import-<timestamp>` in `DATA_DIR`
    (undo path). Swap = close the connection, replace the file, delete stale `-wal`/`-shm`,
    reopen and run migrations (an older backup gets upgraded; additive migrations make this safe).
    Simplest robust version: write the file as `app.db.pending` and swap on the next start,
    then restart the process (Docker restart policy / Electron relaunch).
  - Pollers, CalDAV sync and notifications must not write during the swap.
  - Tests: export → import round trip, rejecting a non-SQLite file and a foreign SQLite DB,
    importing an older-schema backup.
  - Note: this replaces "copy `app.db` from the NAS" in the ground rules for testing too.

---

## Phase 3 — UX polish (≈ 1 week of evenings)

Phases 1–2 added sections, setup levels, desktop apps and a server mode. Before Quest adds more,
make what's there easy to understand and less cluttered. Frontend only unless noted.

- [x] **Mode toggle (desktop app):** Settings → This computer → *Standalone* (this computer's data)
      or *Server display* (the app shows a Daydeck server, e.g. the NAS). In server display mode the
      settings that belong to the server disappear from the app (phone notifications via ntfy, KalTrack,
      backup/restore); they are managed in the server's web UI. Uses the existing desktop bridge.
- [x] **Onboarding rework** (`pages/Welcome.svelte`):
  - a short animated "How Daydeck works": sections → everything lands on Today → reminders & sync
    (`components/HowItWorks.svelte`, also reachable from Settings; respects reduced motion);
  - desktop app: Standalone or Server display as the first choice;
  - Study setup right after picking sections (skippable — the chooser still appears on first open);
  - program-file guide in the Study setup: what the `.json` contains, an example, and a prompt to copy
    into an AI chat that turns a study-plan PDF into the file.
- [x] **Sidebar opens on hover** (desktop, pointer devices): collapsed to icons, expands over the page
      while the cursor (or keyboard focus) is on it. Replaces the Minimize button. Touch-only screens
      keep the full sidebar; phone layout unchanged.
- [x] **Empty states per section** (`components/EmptyState.svelte`): icon, what the section is for, the one
      action that fills it, optional setup link — Tasks, Routines, Notes, Work, Calendar, Study (+ "Add
      course" by hand, which level 1 promised), Today's Schedule/Routines/Notes widgets ("not set up" vs
      "nothing today").
- [x] **Consistent dialogs/confirmations:** in-app confirm/prompt instead of the browser's (`lib/dialog.svelte.js`,
      `components/DialogHost.svelte`; all 10 `confirm()`/`prompt()` calls), one modal shell (`components/Modal.svelte`:
      backdrop, bottom sheet on phones, Escape for the top-most only, focus in/out) used by Work settings,
      Study settings, Calendar accounts, How Daydeck works and the repeating-event move.
- [x] **Keyboard shortcuts:** `1`–`9` tabs, `,` Settings, `N` new item on the current page, `/` search (Notes),
      `?` overview incl. the page's own keys (`lib/shortcuts.js`, `components/ShortcutsHelp.svelte`); never while
      typing or with a dialog open.
- [x] **README screenshots** of the app and the first-launch flow, taken by CI with invented demo data
      (`scripts/screenshots/capture.mjs`, `.github/workflows/screenshots.yml` → `docs/screenshots/`).
- [x] **Study onboarding for other degrees:** the setup asks only "Choose your degree from the list" (templates
      grouped by school, search from 7 on); "Degree not found?" → program-file import with an animated 4-step guide
      (`ProgramFileGuide`), by-hand setup and "just track" as fallbacks. Templates can be drop-in JSON files in
      `server/src/data/templates/` (`school`, `start`, `calendarHint`, `renames`). The timetable moved from Extras
      into the study setup (`StudyTimetable`: add the ICS feed and mark it for Study in one go, also on the Study page).
- [x] Templates for every degree of Luca's school: FHNW HLS, 10 degrees × start 2024/2025/2026 (29 JSON files +
      the original `fhnw-uiw-hs25.js`, which existing installs keep), made by `server/scripts/fhnw-studyplans/`
      from the official PDFs. The setup asks for the start of studies (picks the plan version, sets semesters and
      planner); the timetable step shows an animated "Mein Stundenplan → Abonnieren → copy" guide for FHNW.
- [x] All 30 FHNW plans checked against the official PDFs with a second, independent reader (23 Dec 2026). Fixed: UT 2024
      asked for 13 assessment modules (12 exist), PT 015 was listed twice, Technische Mechanik is FS, plan rules were
      cut off, Pflicht groups are named as such. `server/test/templates.test.mjs` guards the templates (in `test:study`).
- [x] Module requirements: assessment, Pflicht and QSQ modules have their own progress bars below the module groups
      (Overview and planner); new bar "Pflichtmodule Studienrichtung" for MT, MI and Chemie.
- [x] Planner: "Max. courses per semester" next to the semester count (10 by default, up to 12), because 20 of the 30
      official FHNW plans have a semester with 11 modules. Own setting, kept when the plan is re-applied or changed.
- [x] **Default Today layout** per device (desktop = Luca's own page; phone: tasks first), and applied once to
      every existing install (server, marker `today_layout_default_applied`); layouts arranged afterwards are kept.
- [x] Install guide for testers (24 Dec): the README is now only about installing, with an animation for Windows, macOS,
      TrueNAS and the phone (`docs/install/`, filmed from `scripts/install-videos/`; drawn, so no real machine needed).
      The self-hosted part is a section of its own below. The old README content moved to `docs/reference.md` and
      `docs/development.md`. Still worth doing: compare the drawn dialogs with a real Windows PC and a real Mac.

---

## Phase 4 — Quests section (≈ 2–3 weeks of evenings)

The `L385-glitch/quest` repo is a pixel-perfect clone of web.quest.app (design tokens copied 1:1, UI
strings extracted from their bundle). **Keep that repo private and do not ship its design or text in
Daydeck.** Reimplement the *ideas* in Daydeck's own design (React vs. Svelte, so a rewrite anyway).
Visual overview: the "Daydeck Phase 4 – Quests" whiteboard on claude.ai.

### Decisions (2026-11-30)

- **One optional section, "Quests"**, picked on the first-launch screen or in Settings like Work or
  Notes. Off for new installs, and off on existing installs too (their saved `enabled_modules` list
  doesn't contain it). One sidebar entry; its six tabs sit across the top of the page.
  **Changed 2026-12-09:** Quests is core now — always on, like Study (Luca's decision), also on existing
  installs that had it off. Nothing was deleted while it was off, so their data simply shows again.
- **Quests add a goal layer on top of Daydeck's tasks, not a second task list.** One `tasks` table;
  a task joins a quest via `tasks.quest_id`. A task finished in Quests → Home is done on Today too.
- **Work stays separate.** It's for work shifts; quest time never counts toward the Work ledger.
- **No time-blocking.** The Quests calendar is a *log* of time already spent, not a planner.
- **Not now:** `quest.db` importer (Luca doesn't use Quest any more), time estimates on tasks.
- **Switching the section off hides everything but deletes nothing** (quests and time stay).

### The six tabs

1. **Home:** today's tasks split into quest work and other; filter by quest; ▶ starts the timer;
   unfinished tasks from earlier days → "Move to today".
2. **Plan:** week board, one column per day plus a no-date column; dragging sets the due date;
   each day shows its calendar events and Study deadlines; show/hide repeating tasks.
3. **Calendar (time log):** each timer run is a block in its quest's colour; drag a block to fix it,
   click an empty slot to log forgotten time; week total vs. the hours/week target.
4. **Focus:** full-screen timer for one task. Stopwatch by default, optional Pomodoro (25/5).
   One timer at a time, stored on the server (survives reloads, syncs to the phone), reminder and
   auto-stop if forgotten. Desktop app: tray timer, global shortcut, native alerts.
5. **Quests:** a quest = title, colour, icon, optional start/end date, optional hours/week target.
   Progress = tasks done + hours this week. Ending a quest: move its open tasks to another quest,
   unassign them, or archive them with it.
6. **Review:** hours per quest vs. target + ~12-week trend; tasks finished and tasks that kept
   moving; routine streaks and Study items if those sections are on; short reflection whose top 3
   become next week's tasks; Sunday evening reminder.

### How it's built

Small PRs merged into `main`, the section switched off until it's ready. `main` builds only publish
the `:main` image; the NAS runs `:latest`, which changes only on a release tag. Testing happens with
mock data (and a NAS backup copy before the release that switches it on). Every PR that touches
Tasks gets a test that Tasks is unchanged while the section is off.

- [x] **PR 1 — database groundwork** (nothing visible): `quests` and `time_entries` tables,
      `tasks.quest_id`, `tasks.sort_order`; additive and idempotent.
- [x] **PR 2 — section + Quests tab:** register the `quests` module (server + client), quest CRUD,
      quest chips on tasks, ending a quest; mock-data seed script for testing.
- [x] **PR 3 — Home + timer + Focus:** time-entry API, ▶ on tasks, Home tab, Focus tab with
      stopwatch/Pomodoro (the tray timer became PR 6).
- [x] **PR 4 — Plan + Calendar log.** (`PUT /api/quests/plan/order`; the log is a week grid with drag to move/resize.)
- [x] **PR 5 — Review** + Sunday reminder. (`quest_reviews` table; `tasks.moved_count` counts pushes to a
      later day by hand, for "kept moving".)
- [x] **PR 6 — desktop:** tray / menu-bar timer and the Ctrl/Cmd+Alt+T shortcut (from PR 3, split out
      because it can only be tried in the real app).
- [x] **PR 7 — course titles + routines in quests:** tasks/deadlines/exams with a course show
      "Title (Course)" in Tasks and every Quests tab (computed on read as `display_title`, stored title
      unchanged; same rule as the calendar sync). Routines can belong to a quest (`routines.quest_id`,
      additive) and count toward that quest in Review.
- [ ] Try it with mock data (`npm run seed:quests`), then on a copy of the NAS backup, then release.

### Simpler Quests, Tasks and Today (v1.30, decided 2026-12-25)

New users found Quests overwhelming. Decisions (Luca): a quest holds tasks, that's all; areas are optional labels;
no goals, no weekly hours, no priorities; time is tracked only where it's worth knowing. Nothing is deleted from the
database: columns and tables that aren't used any more stay.

- [x] Today: the Quests and Notes widgets are gone (the Note checklist stays: it appears when a note is flagged).
      Tasks show their quest's name. Saved layouts that still have them skip them.
- [x] Weekly hours per quest removed (form, exam form, Home, Quests, Direction, Calendar, Review). `quests.weekly_hours`
      stays, unused. Work's weekly target is something else and stays.
- [x] Goals removed; areas are optional labels. Once per install (`goalsToAreas`, marker `quests_goals_to_areas`): quests
      under a goal move into the goal's area, a goal without an area becomes one, the exams goal's quests go to Study.
      `quest_goals` / `quests.goal_id` stay, unused. The Direction tab (and "Start from the top") is merged into Quests:
      small cards, at most five in a row, grouped by area; a click opens the quest with its tasks (`QuestWindow`).
      Shorter quest form: name, done by; area and colour under "More options". Old `#/quests/direction` links lead there.
- [x] "Track time" per quest (`quests.track_time`, default on, also for existing quests). On: ▶ on its tasks and hours on its
      card. Off: tasks are just ticked off, the card shows how many are done. A new quest starts like the last one in its
      area. Tasks without a quest are to-dos: no ▶ in lists (it's in the opened task). Rule in one place: `isTimed()`.
- [x] The Focus tab is gone, its features are in the timer card (`NowCard`, on Today and every Quests tab): Stop, Done,
      Pomodoro (25/5, 45/10, 60/15; the card stays through the break and offers the next round) and "Dim the rest", now in
      Quests too. The menu-bar panel has a Pomodoro button. Old `#/quests/focus` links lead to Home, the task or the quest.
- [x] Review = Summary (time on quests with its days, hours by quest, tasks done; the rest under "More details") and Time
      log, which replaces the Calendar tab (`#/quests/review?view=log`; old links lead there). "Log time" sits next to the
      tabs, everywhere in Quests.
- [x] Home shows quest work only: one add field, the day's tasks, today's time as a short list; "what's next" (quest tasks
      only) is folded. The first visit asks two questions (`QuestStart`: what are you working towards, first steps) and
      leads to Home with a hint at ▶; the guide no longer opens by itself.
- [x] Dates in the text (`lib/quickDate.js`, about 80 tested phrases): month names, numbers, "in two weeks", weekends, repeats,
      in English and German, wherever a task is added. `WhenLabel` shows what was understood, with "Not a date".
- [x] Tasks page: one field to add (dates in the text, or "Details"), quieter rows, Later / No date / Completed folded. A task
      opens in a window (`TaskDialog`, also from Quests) with notes, date, "More options", "Time it" and Delete with Undo.
      Priorities are gone from the UI and every ranking (`tasks.priority` stays in the database).
- [x] Clean-up: guide texts, `docs/reference.md`, screenshots and the device check (`capture.mjs --devices`), unused parts of
      `WeekGrid` and icons. Checked: a filled v1.23 install updated, a new install, six screen sizes, and v1.23 on the
      updated database (rollback).

### Focus on quests, routines (v1.32, decided 2026-12-25)

Spec: project doc "Focus and Tasks redesign". Quests are for focusing, tasks and routines for ticking off.

- [x] Server: focus on a quest without a task (`POST /api/quests/timer/start {quest_id}`); what was ticked off is listed with
      the session (`did`); quests without time tracking use a `source = 'quiet'` row that no sum counts. `{task_id}` still works
      for older desktop apps.
- [x] Quests → Home: only the quests with Focus; while focusing only that quest. Small bar on every other page.
- [x] ▶ only on quests: quest cards, Today, menu bar (panel and tray menu); "Time it" and "Dim the rest" are gone.
- [x] Tasks page: to-dos left, quests right.
- [x] Repeating tasks and routines are one thing (routines), with custom repeat; never overdue, no time, not in the calendar.
      `routines/rules.js` says when one is due; `routines/moveTasks.js` moved the old repeating tasks (originals kept in `moved_tasks`).
- [x] Review: routines next to time, per day and per quest, counted fairly (`routines/stats.js`).

### After v1.32 (decided 2026-12-25)

- [x] Only quests with "Track time" on can be focused on; the others are just ticked off (no ▶, not on Home).
- [x] The end of a Pomodoro round or break reaches the phone (ntfy) and the desktop app, also when Daydeck runs on a plain http address.
- [x] Notifications: exams and deadlines also the evening before; none for iPhone reminders (the phone has its own); "Send test" saves first and says when reminders are off.

### German (v1.31, decided 2026-12-25)

- [x] Settings → Language (also on the first-launch screen): English or Deutsch, one setting on the server (`language`), so
      every device and the notifications follow. New installs start in the computer's language; installs that never chose stay
      English and show dates as before. "du", Swiss spelling; "Quests" keeps its name; what people typed is never translated.
- [x] Client: `i18n/index.js` (`tr`, `loc`) and `i18n/de.js`, English text = key. Server: `i18n.js` with its own `de.js`; error
      messages are translated on their way out (`translateErrors`), notifications where they are made.
- [x] Study planner: planned credits large above the module groups.
- [x] Desktop app: menus, menu-bar timer, updater and dialogs (`desktop/i18n.mjs`); the page tells it the language, kept in
      `desktop.json`.

### After v1.8 (2026-11-30)

- [x] Plan as a 7-day time grid from today; list = overdue + next 7 days + no date (v1.8.1).
- [x] Time log: edit / delete entries reliably, plus an "All entries" list (v1.8.1).
- [x] Today: Tasks widget = next 7 days + no date; Focus button; Schedule widget week arrows (v1.8.1).
- [x] Health / KalTrack bridge removed (module, page, widget, settings, env vars). Old installs: a stored
      `health` id in `enabled_modules`, a `health` widget in the Today layout and `kaltrack_*` settings
      are simply ignored.
- [x] Settings: every card collapsible except the section switches.
- [x] Onboarding: a Quests step with animated slides (+ optional first quest); How Daydeck works has a
      Quests slide with "Quests in detail"; a short tour after setup (arrange Today, order the sidebar),
      replayable from Settings → Quick tour.

- [x] Exams → quests: "Make it a quest" on exams in Tasks, and suggestions on the Quests tab. The quest is
      named after the course, ends on the exam day, keeps the course (`quests.course_id`,
      `quests.exam_task_id`), the exam joins it; the course's open tasks/deadlines are offered as tasks
      to add — never as quests.
- [x] Exams in the Study area: exams that aren't quests yet show in the first area of kind `study`, as
      dashed cards in its group on the Quests tab and as "Upcoming exams" in its card on Direction, each with
      "Make it a quest" / don't suggest (the "N from exams" dropdown stays). An exam quest without a course
      counts as study too (`exam_task_id`, same rule as `course_id`).
- [x] The four layers made visible: Direction is a board — areas side by side (vertical line in the area's colour,
      scrolls sideways), goals as columns, quests as cards that grow with their tasks, tasks as small cards with ✓/▶.
      "How the layers work" (right of the Quests tabs) replays an animated briefing with one example
      (`components/quests/LayersBriefing.svelte`); it opens by itself once while there are no areas, goals or quests.
- [x] Only tasks are timed: no "just time the quest" in Focus, no ▶ on old quest-only plans, the tray restarts only
      an open task; `POST /api/quests/timer/start` needs a `task_id` (time without a task can still be logged by hand).
- [x] Plan tab removed (its components too). Plans stay in the database and the API stays: Home still lists
      what you added for today. Onboarding's Plan slide became "Pick a task, then focus".
- [x] Exam quests join the semester's "Pass all exams this semester" goal (`quest_goals.kind = 'exams'`, additive;
      in the first Study area; a new one once the last one's date has passed; its date follows the latest exam) and get a
      "Learn the course" task (with the course; "Learn for the exam" without) — the only task made automatically. The
      exam itself is no longer one of the quest's tasks (still linked by `exam_task_id`; the quest is the exam). Existing
      active exam quests: once (`quests_exam_goal_backfill`), the exam leaves the task list, unplaced ones join the goal,
      empty ones get the learn task.
- [x] While a task is timed, its quest's card (Quests tab, Direction) gets the running light.
- [x] Today widgets, less distracting:
  - ▶ in the Tasks, Quests and Next up widgets starts the timer right there (no jump to Focus); the running task
    (and in the Quests widget its quest) gets the running light.
  - A task shows in one widget only: the first of Tasks / Quests / Next up in the Today layout keeps it
    (`lib/todayClaims.svelte.js`); Next up fills up with the next ones, the Quests widget shows a quest's next task
    that isn't shown yet ("next one is in Tasks" otherwise).
  - While a task is timed, a "Now" card tops Today (task, quest › goal › area, clock, Stop, Focus) and the other
    widgets fade until pointed at ("Show everything" / "Dim the rest", remembered per device); it replaces the timer
    pill on Today.
- [x] Sunday review nudge: every Sunday at 16:00 (user's time zone) "How did your week go?" as a native notification
      (desktop app, phone via ntfy; click → Review). Opening the Review tab that Sunday settles it; otherwise the app asks
      the next time it opens ("Take me there" / "Ignore") until Review is opened or it's ignored. Settings
      `quests_review_opened` / `_ignored` / `_nudge_since` (no nudge for Sundays before the update).
- [x] Calendar time zones from Outlook/Exchange on Linux: Windows names ("W. Europe Standard Time"), display names
      and prefixed IANA names are translated to IANA (`server/src/tz.js`, CLDR windowsZones); unknown names fall back to
      the user's time zone instead of failing. Before, single events landed an hour off and recurring ones aborted the
      import on Linux/Docker (Windows hosts were fine).
- [x] "How to add a calendar": an animated briefing (`components/cal/CalendarBriefing.svelte`) on feeds (read-only:
      Google, Outlook / Microsoft 365, iCloud, timetables — where each link is) vs a CalDAV account (editable:
      openCloud, Nextcloud, any CalDAV; app token), where each is added (Calendar accounts) and the per-calendar options
      (colour, hide, 📖 Study import). Opens once by itself on a device's first Calendar visit while no calendar exists
      (then its last button opens Calendar accounts); always via the button next to "Calendar accounts". Feeds also
      accept webcal:// links (stored as https://).
- [x] Study, for new users (found in a fresh setup):
  - The study calendar is easy to miss: the book is now a labelled "Study" button; Calendar accounts hints at it while
    no calendar has it and asks "Is this your university timetable?" after a feed is added; Study itself shows
    "Import your courses from your university timetable" with your calendars to pick from (or "I'll add courses by hand").
  - "How Study works": an animated briefing (`components/StudyBriefing.svelte`) — courses, the timetable import,
    exams/deadlines/tasks, grades; with Quests on also how an exam becomes a quest. Opens once on a device's first
    Study visit, then from the ? next to Study's settings.
  - Exam suggestions were invisible on a fresh setup (no areas: Direction showed only "Start from the top"; no Study
    area: no column; no quests: only a small dropdown). Now: "Exams to plan" in Direction without areas / without a
    Study area, and exam cards in the Quests tab's empty state and its "Not in an area" group.
- [x] Exams are never timed: no ▶ / focus link on an exam (Tasks widget, Home, Focus's picker, quest lists), not in
      Next up, and `POST /api/quests/timer/start` refuses them. You study through the quest's tasks ("Learn the course").
- [x] "Next up" on Today became "Add to Study" (`studyadd`, Study module, so it's there without Quests too): the add form
      for study tasks, deadlines and exams that was folded away in the Study widget, which now only lists what's coming
      up. Saved layouts move over once: the new widget takes Next up's place, or comes after Study.
- [x] Quests → Calendar: clicking a logged block opens it for editing again (and "Log time" works again) — the entry
      dialog's form started empty and its quest picker threw on `undefined`.
- [x] Reminders: the to-dos (VTODO) of synced calendars — Apple Reminders lists on a CalDAV account, Nextcloud/openCloud
      task lists, to-dos in feeds — are read into `reminders` (`server/src/reminders.js`). They show in every Calendar view
      on their due day (☐ / ✓, never draggable; a click opens a small window) and on Today: a "Reminders" strip above
      the Schedule grid (today's + overdue) with a checkbox. Ticking off writes back to CalDAV (STATUS/COMPLETED/
      PERCENT-COMPLETE, ETag-guarded); a repeating one moves to its next due date instead; feeds are read-only.
      Reminder-only lists are calendars rows with `todos_only = 1` (labelled in Calendar accounts, never a target for
      new events or Study). Existing accounts re-discover once after the update (`caldav_reminders_discovered`).
- [x] Reminders ↔ tasks: an open reminder due today or later gets a Daydeck task (same name and date, source
      `reminder`, bell icon) — once (`reminders.task_id` / `task_made`; a deleted task stays deleted). Renamed, moved or
      ticked on the phone → the task follows; ticking the task ticks the reminder off on the server (a repeating one
      moves both to the next date); a reminder deleted on the server takes its open task along (trigger). The Calendar
      shows only open reminders (☐) — a ticked-off one leaves the calendar and sits in completed tasks (one ticked
      without a task gets a done task); Today's Reminders strip leaves out the ones with a task (they're in Tasks).
- [x] Reminders can be dragged in the Calendar like events (week/day grid and month): the due date moves on the server
      (all-day stays all-day, a TZID stays, DTSTART moves along — `setTodoDue`), and the linked task's date follows.
- [x] Simpler guides and setup (23 Dec): the animated guides had 6–8 px text, 30–60 words a slide and up to 28 slides for
      a new user, with Quests explained twice. Now one slide player and one step player (`components/guide/`): one idea
      per slide, at most about 25 words, text in pictures from 11 px, a fixed height (Next stays put), animations that
      play once. How Daydeck works 4 → 3 slides, Study 5 → 4, tour 3 → 2. `QuestsIntro` and `LayersBriefing` became one
      guide, "How Quests works" (4 slides, everyday use first, areas and goals last), shown on the first Quests visit;
      the Quests step is gone from the first launch. "How to add a calendar" asks which calendar you use and shows only
      those steps (`CalendarGuide`), then opens the right form. Calendar accounts: your calendars first, then "Add a
      calendar link" or "Connect an account". Study setup: "My degree isn't listed" offers three ways.
- Widget ideas for later (brainstorm 2026-12-02): empty widgets fold to one line; time-aware widgets (morning
  routines, Work on work days); free slots in Schedule with ▶ for Next up; exam readiness in Study (hours logged vs
  days left, "Make it a quest"); a Sunday-evening review card; Quests widget grouped by goal.
- [x] Quests Plan + Calendar grids fit their hours to the earliest/latest block (same rule and 8–18 default as
      the Calendar week view, `fitBlocks` in `lib/calLayout.js`) with a "Full day" button (one choice for both
      tabs, `daydeck.quests.fullDay` in the browser).
- [x] Plan: an "Add a task" field at the top of every day; tasks without a time are boxes with done,
      quest, ▶ timer and ⋯ → Delete. The task being timed gets a light running around its border
      (`.dd-running-ring`, reusable; still ring with reduced motion).
- [x] FHNW template rebuilt from the official Studienplan PDF (start HS 2025): plan names + codes, every module
      incl. electives, the plan's group notes, Pflichtmodule + QSQ as tag groups, Interdisziplinär modules back in
      their group. Re-applying renames plan courses from the old names (`renames`) instead of duplicating them, syncs
      group/code/semester too, and keeps the planner's semester count; nothing is deleted.
- [x] Study planner: arrows next to "Semesters" add or remove the last row (1–20; default = the plan's semesters,
      else 6, no longer at least 8). New rows continue the term labels; a row with modules can't be removed
      (`PUT /api/study/plan/semesters`).
- [x] Study planner prefills from My Courses: calendar courses (active or passed) go into their semester's row through
      their linked plan module (without a plan: the calendar course itself), next to the passed modules it already
      placed. Each course is placed once (`study_plan_autoplaced`), so one taken out by hand stays out.
      A retried module has a tile in both semesters: the plan module for the failed attempt, the retry's calendar course
      for the retry; its credits count once, in the retry's semester.
- [x] Assessment modules as a group: the FHNW template tags the plan's 12 Assessmentmodule (tag group, 12 modules);
      the AI prompt for study-plan PDFs looks for assessment / orientation courses and adds such a group if the plan has one.
- [x] Today layout in the DB: one layout for desktops and one for phones (`today_layout_desktop|phone` settings,
      `GET/PUT /api/today/layout`), so it's the same on every device of that type and in backups. Each device keeps a
      local copy for the first paint/offline; the old per-browser layout is uploaded once if the DB has none. Widgets an
      older app version doesn't know are kept when it saves. The calm-mode switch stays per device.

### Later

- Merge the time log into Daydeck's main Calendar as a layer you can show or hide.
- Then: calendar events can count toward a quest (per event or per calendar); an event and a timer
  running at the same time count once; quest end dates in the all-day row.
- A "Quest work" widget for Today.

---

## Feedback from friends (Dec 2026)

**Decision (Luca, 9 Dec):** friends' feedback goes to Luca's **Telegram**, and he answers from there. Most friends
run the standalone desktop app, so their installs can't reach the NAS: a tiny **Cloudflare Worker** (`feedback-relay/`)
sits in between and holds the bot token (a token built into the app could be pulled out of it). No usage analytics:
only what people write, plus app info (version, platform, sections, device, last failed save) that the dialog shows them.

- [x] Relay: `POST /v1/messages` → Telegram; Luca's reply to a message → that install's inbox; `/ask` → every install;
      `/questions`, `/close`. Per-install random id, dedupe on retries, rate limit. Tests in `feedback-relay/test.mjs`.
- [x] Daydeck: `feedback_messages` table (additive), sending with retry while offline, polling every 20 s (about one Worker request and one KV read; ~16 always-on installs fit the free tier),
      Feedback dialog (sidebar, phone More, Settings → Feedback with the message history), replies and questions as
      cards on Today (answer right there), and as native / ntfy notifications.
- [x] Worker deployed (10 Dec 2026): `https://daydeck-feedback.luca-dd.workers.dev`, set as `RELAY_URL`
      (`server/src/feedback.js`). Feedback shows from the release after 1.21.0. Luca's own NAS:
      `DAYDECK_FEEDBACK_URL=off` hides his own questions there.

---

## Later idea: phone app without self-hosting

**Decision (Luca, 26 Dec 2026):** not planned yet, and not before the desktop launch. But if Daydeck ever gets a phone
version for people who don't self-host, it will be this one: the phone app pairs with the user's own desktop app and
the two sync through a small encrypted relay. No accounts, and no server that holds people's data in readable form.

**The idea**

- **Pairing:** the desktop app shows a QR code with a secret key, the phone scans it. The relay never sees the key.
- **Relay:** passes on end-to-end encrypted changes in both directions, whenever an app opens. Encryption happens in
  the apps, not with WireGuard (that would need VPN permission on the phone).
- **Mailbox:** the relay keeps encrypted changes until the other device has fetched them, then deletes them. Without it,
  both devices would have to be online at the same moment.
- **Hosting:** Cloudflare rather than the NAS, like `feedback-relay/`, so sync doesn't depend on Luca's home internet.

**Suggested steps (open)**

- [ ] 1. Remote access: the phone app uses the desktop's Daydeck through the relay. While the computer is off it shows the
      last known data and queues changes (builds on the existing offline mode).
- [ ] 2. Full sync: the phone gets its own database, plus the mailbox. Only if people really use step 1.

**To solve first**

- **IDs:** tables use `INTEGER PRIMARY KEY AUTOINCREMENT`, so two offline devices would give different items the same id.
  Possible additive fix: an extra unique random id on every table that syncs, keeping the integer ids. Easier before
  many people have data.
- **Conflicts and deletions:** a rule for changes to the same item on both devices; deletions have to sync too.
- **Versions:** an older phone app must cope with data from a newer desktop app.
- **Sync is not a backup:** a mistaken deletion reaches both devices, so the normal backups stay.
- **Before a release:** outside review of the encryption, protection against abuse of the relay, the relay in the privacy
  policy (it sees IP addresses and connection times), and a demo mode for Apple's app reviewers.

---

## Repo & release layout

One repo, one version, one release — no separate repos or branches per platform.

```
daydeck/
├── server/          shared backend
├── client/          shared frontend
├── desktop/         Electron shell + electron-builder config (Phase 2)
├── Dockerfile
└── .github/workflows/
    ├── check.yml    tests on branches/PRs (exists)
    ├── docker.yml   image on push to main (exists; replaced/complemented by release.yml)
    └── release.yml  on tag vX.Y.Z → Docker (GHCR) + .dmg + .exe → one GitHub Release
```

Platform differences are config, not code: Docker = `0.0.0.0` + `/data`; desktop = `127.0.0.1` +
app-data folder.
