# Installing the Daydeck desktop app

Daydeck for macOS and Windows is the same app as the Docker version, in one window. Everything stays
on your computer: there is no account and nothing is sent anywhere unless you set it up (calendar
feeds, ntfy, weather).

The apps aren't signed with a paid Apple / Microsoft certificate, so the first launch shows a
warning once. After that Daydeck opens normally and updates itself.

> **Tip for non-techy friends:** do the first install together — it takes two minutes.

## macOS (Apple Silicon: M1 and newer)

1. Download **[Daydeck.dmg](https://github.com/L385-glitch/daydeck/releases/latest/download/Daydeck.dmg)**.
2. Open it and drag **Daydeck** onto **Applications**.
3. Open Daydeck from Applications. macOS says it can't check the app for malware → click **Done**.
4. Open **System Settings → Privacy & Security**, scroll down to *"Daydeck" was blocked…* and click
   **Open Anyway**. Confirm with **Open** (and your password / Touch ID).

That's the only time. Later versions are downloaded by Daydeck itself and don't show the warning.

**If macOS says the app is "damaged"** (rare; happens if the download was modified on the way),
run this once in Terminal, then open Daydeck again:

```bash
xattr -dr com.apple.quarantine /Applications/Daydeck.app
```

Intel Macs aren't built yet — ask if you need one.

## Windows 10 / 11

1. Download **[Daydeck-Setup.exe](https://github.com/L385-glitch/daydeck/releases/latest/download/Daydeck-Setup.exe)**.
2. Run it. Windows shows *"Windows protected your PC"* → click **More info → Run anyway**.
3. Daydeck installs for your user (no admin needed) and opens. It's in the Start menu from now on.

## First launch

Daydeck starts with a short tour and a few choices — all of them can be changed later in Settings.

<p align="center">
  <img src="../docs/screenshots/welcome-how-it-works.png" alt="Welcome: how Daydeck works" width="32%">
  <img src="../docs/screenshots/welcome-sections.png" alt="Welcome: pick the sections you want" width="32%">
  <img src="../docs/screenshots/welcome-study.png" alt="Welcome: choose your degree" width="32%">
</p>

1. **How it works** — three short slides (skip them if you like).
2. **Mode** — *Standalone* (data on this computer) or *Server display* (show your Daydeck server, e.g.
   the NAS; see below).
3. **Sections** — Today, Calendar, Tasks, Routines, Study and Quests are always there; switch on Work and
   Notes if you want them.
4. **Study** — choose your degree, or pick another way if it isn't listed (just your courses, the basics, or
   your study plan PDF with the help of an AI chat). Then add your timetable. Skip it if you're not studying.
5. **Weather** — your city, if you want the forecast.

Calendar, Study and Quests each show a short guide the first time you open them.

Press **?** any time for the keyboard shortcuts.

## Updates

Daydeck checks for a new version shortly after starting and every few hours (or via
**Daydeck → Check for Updates…** on macOS, **Help → Check for Updates…** on Windows). It downloads in
the background and asks **"Restart to update?"**. Choose *Later* and it updates the next time you quit.

On macOS this only works when Daydeck runs from the Applications folder (not from the disk image).

## Use your Daydeck server (e.g. the NAS)

By default the app keeps its own data on this computer. To see **the same data as in the browser and on
your phone, live**, connect it to a Daydeck server — e.g. the Docker install on your NAS — in
**Settings → This computer → Data**: enter the server's address (e.g. `http://<nas-tailscale-ip>:3000`),
**Test**, **Connect**. Daydeck restarts and shows the server. Reminders still appear as notifications on
this computer.

- If the server can't be reached when Daydeck starts, it asks: *Try again*, *Use this computer's data*
  (for this time) or *Quit*.
- Switch back via **Settings → This computer** or the menu (**Help → Use This Computer's Data** on macOS,
  **File** on Windows). Nothing is copied or deleted either way.
- To move this computer's data to the server: **Settings → Data → Download backup** in the app (before
  connecting), then **Restore** it in the server's Settings. Restoring replaces the server's data.
- Desktop reminders need the server on Daydeck 1.5 or newer.

## Reminders

Daydeck shows tasks and deadlines that are due today, within the hour or overdue as **notifications of
your computer** (once each, while Daydeck runs). Switch them off or send a test in
**Settings → This computer**. macOS asks once whether Daydeck may send notifications — allow it (or later
in System Settings → Notifications → Daydeck). Phone reminders via ntfy are separate and optional.

## Where is my data?

| | Folder |
|---|---|
| macOS | `~/Library/Application Support/Daydeck/` |
| Windows | `%APPDATA%\Daydeck\` |

Everything is in `app.db` in that folder (open it via **Open Data Folder** in the menu). To back up,
use **Settings → Data → Download backup** (or quit Daydeck and copy `app.db`). Uninstalling or updating the app never deletes this folder.

On macOS, closing the window keeps Daydeck running in the Dock (so reminders keep coming);
quit with **⌘Q**. On Windows, closing the window quits.

---

## For developers

```
desktop/
├── main.mjs        Electron main: starts server/src/index.js in-process on 127.0.0.1, opens the window
├── updater.mjs     custom self-updater (GitHub Releases; no signing required)
├── package.json    Electron + electron-builder config; "dependencies" must equal server/package.json
└── scripts/
    ├── prepare.mjs     copies server/src + client/dist into desktop/bundle/, checks deps, sets version
    ├── after-pack.cjs  ad-hoc signs the macOS app (codesign -s -)
    └── smoke.mjs       runs the packaged app in smoke-test mode (CI)
```

```bash
npm ci && npm run build          # repo root: build the client
cd desktop
npm install                      # also rebuilds better-sqlite3 for Electron
npm start                        # run from source (uses your real Daydeck data folder)
npm run dist:mac                 # → dist/Daydeck.dmg + dist/Daydeck-mac-arm64.zip (on a Mac)
npm run dist:win                 # → dist/Daydeck-Setup.exe (on Windows)
npm run smoke                    # test the packaged app on a throwaway data folder
```

- The server doesn't know it runs in Electron. The shell only sets `HOST=127.0.0.1`, `PORT`,
  `DATA_DIR` and `PUBLIC_DIR`. Other env vars from the Docker setup (`NTFY_URL`, `WEATHER_LAT`, …)
  work too if set, but everything is meant to be configured in Settings.
- The port is random on first launch and then kept in `desktop.json` (data folder), because
  localStorage (tab order, Today layout, offline queue) is per origin.
- One instance at a time (single-instance lock): two servers on one SQLite file would be bad.
- `DAYDECK_NO_UPDATE=1` switches the updater off.
- The updater reads `https://api.github.com/repos/L385-glitch/daydeck/releases/latest`, so it (and
  the download links above) only work once the repo is public.
- Releases: `release.yml` builds the desktop apps through `desktop.yml` and attaches
  `Daydeck.dmg`, `Daydeck-mac-arm64.zip` and `Daydeck-Setup.exe`. The updater depends on these
  exact names. Branch builds (Windows only) are kept as workflow artifacts for 7 days.
  To try a Mac build before a release: Actions → **Desktop build** → Run workflow → pick the branch.
