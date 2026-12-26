# Daydeck — notes for Claude sessions

Personal daily dashboard: Fastify + better-sqlite3 backend (`server/`), Svelte 5 + Vite + Tailwind
frontend (`client/`), single SQLite file in `DATA_DIR`. One Node process serves API + built client.

**Read `ROADMAP.md` before planning or starting feature work.** It holds the agreed plan
(Phase 0 cleanup → 1 modules → 2 desktop apps → 3 UX polish → 4 Quest features) and the decisions behind it.
Tick its checkboxes when a step is done.

## Production safety (non-negotiable)

A production instance runs on Luca's TrueNAS (`truenas.yaml`, image pinned to a tag).
- Migrations are additive and idempotent: never drop or destructively rename tables/columns.
- Existing installs must look unchanged after an update unless the change is the point of the PR.
- Prefer small PRs; a refactor PR changes no behaviour.
- Don't push to `main` without being asked — every push to `main` builds and publishes a Docker image.

## Texts (English and German)

Every text people see goes through `tr('…')` in English; the German one goes into `client/src/i18n/de.js`,
`server/src/i18n/de.js` or `desktop/i18n/de.mjs` ("du", Swiss spelling without ß, « »). Whole sentences with `{names}`, never
glued pieces or `count === 1 ? '' : 's'`. Dates: pass `loc` to `toLocale…String()`. The i18n tests fail when a text is missing,
left over or was forgotten.

## Tests

`npm run test:caldav|test:notify|test:tasks|test:work|test:study|test:modules|test:backup|test:static|test:feedback|test:quests --workspace server` (each uses a temp `DATA_DIR`).
`npm run test:offline --workspace client` (offline queue, quick-add dates; no browser needed).
CI: tests run on every PR, on `main` and before a release; the Mac app is only built for releases or by hand (Actions → Desktop build).
`desktop/package-lock.json` pins Electron: after changing `desktop/package.json`, run `npm install --package-lock-only --ignore-scripts` in `desktop/`.
