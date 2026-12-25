# Daydeck reference

How the sections work in detail, and every server setting. To install Daydeck, start with the [README](../README.md).

- [Sections](#sections) · [Study](#study-setup) · [Calendars](#calendars) · [Notes](#notes) · [Weather](#weather)
- For your own server: [Phone reminders](#phone-reminders-ntfy) · [Settings of the container](#configuration-environment-variables) · [Backups](#backups) · [Security](#security-notes)

## Sections

| Module | What it does |
|---|---|
| **Today** | One-glance overview: today's calendar events (with per-day weather icons), open tasks, routines due today, open study deadlines |
| **Calendar** | Month view fed by **multiple ICS calendar feeds** (Google & friends, no OAuth), per-calendar colors + filters |
| **Tasks** | To-dos by date on the left, the tasks of your quests on the right. Write the date with the task, in English or German: "Call the dentist fri 14:00", "Miete zahlen am 1. Februar". With a repeat ("Water the plants every Monday") it becomes a routine. The same works in Quick add (**Ctrl/Cmd+K**), in the Tasks widget on Today and in quests |
| **Routines** | Everything you do again and again: every day, on weekdays, on certain weekdays, monthly, every n days, weeks or months, or n times per week or month ("Joggen 3x pro Woche"). Tick them off per day; a missed day just passes, nothing is ever overdue. They have no time and aren't in the calendar. One can belong to a quest |
| **Notes** | Markdown notes with pin, preview mode, and a small renderer |
| **Study** | Study tracker: courses, deadlines/exams per course, grades with a credit-weighted average. Three setup levels (just courses · your degree · a full study plan from a program file), any term system and grading scale |
| **Quests** | Things you work towards for a few weeks (an exam, a thesis, getting fit), each with its tasks and routines. **Home**: pick the quest you're working on. While you focus on it, only that quest is left, with today's routines and its open tasks to tick off, a clock and Pomodoro (25/5, 45/10 or 60/15 minutes); a small bar shows it on every other page. ▶ is also on the quest cards, on the Tasks page and on Today. **Quests**: your quests as cards, grouped by area if you like (areas are optional, each with one line for what you're aiming for); upcoming exams can become quests that end on the exam day and keep their course. **Review**: the week's focus time and routines, per day and per quest, and the time log (edit, move, resize or delete time; "Log time" adds what you forgot), with a nudge on Sunday afternoon. "Track time" is a switch per quest: off, there is nothing to focus on, its tasks and routines are only ticked off. One quest at a time, kept on the server; a reminder after 3 h and an automatic stop after 12 h. In the desktop app it sits in the menu bar / tray, and **Ctrl/Cmd+Alt+T** stops it or starts the last quest again |
| **Notifications** | Push reminders to your iPhone (via ntfy) for tasks & study deadlines that are due today, due soon or overdue, and when a Pomodoro round or break ends |

**Sections.** Today, Calendar, Tasks, Routines, Study and Quests are always on. **Work** and **Notes** are
optional: a new install asks on first launch which ones you want, and you can switch them any time in
**Settings → Sections**. Switching a section off only hides it (tab, Today widgets, API, reminders); its data
stays in the database and is back when you switch it on again. Existing installs keep every section on.

**Language.** English or German, in **Settings → Language** and on the first-launch screen. It's one setting for all your
devices and also covers reminders, error messages and the desktop app's menus; dates and times follow it. A new install starts
in the language of the computer or browser it's opened on; an install from before v1.31 stays in English until you switch.
What you typed yourself is never translated.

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

How to add a degree to the list: [development.md](development.md#adding-a-degree-to-the-list).

## Calendars

Open **Calendar → How to add a calendar** and pick yours: Daydeck shows the steps for Google, Outlook, iCloud, university
timetables and Nextcloud / openCloud. Any ICS link works. Linked calendars are read-only and checked every 5 minutes.

**Calendar → Calendar accounts** has, per calendar, a colour, **show/hide**, a **Study** button (press it on your
university timetable and Study creates your courses from it), **Sync** and **Remove**.

> Recurring events are expanded server-side (no client-side ICS engine needed). Timezones are converted to UTC and rendered in the browser's local timezone.
>
> On the **Calendar** page, each calendar's events are colored and the legend chips let you hide/show individual calendars. Your existing single `calendar_url` is migrated automatically to a calendar row on first start.

### Editable calendar (openCloud CalDAV)

ICS feeds are read-only. To create, edit and delete events from Daydeck, connect a CalDAV account — openCloud with its Radicale calendar service, or any other CalDAV server.

1. On the openCloud server, enable the Radicale integration (`radicale/radicale.yml` in the compose deployment). openCloud then serves calendars under `https://<your-domain>/caldav/`.
2. In openCloud, open your account settings → **App Tokens** and create a token for Daydeck. Your login password won't work for CalDAV.
3. In Daydeck, open **Calendar → Calendar accounts → Connect an account**, enter the server address (just `https://<your-domain>`), your openCloud username and the app token, then **Connect**. Calendars are discovered via `/.well-known/caldav`; task-only lists and address books are skipped.

Changes show up within about 10 seconds while Daydeck is open in a browser (it checks for calendar changes every 10 s and pulls them from the CalDAV server), and within 30 s otherwise. How quickly your phone shows Daydeck's changes is up to the phone's own calendar refresh.

Events can repeat (every day, weekday, week, 2 weeks, month or year, or a custom cycle such as every 3 days or every 2 weeks on Tuesday and Thursday; ending never, on a date or after a number of times). Repeating events are written in your browser's timezone, so they stay at the same local time across daylight-saving changes. A location shows a map preview and an "Open in Google Maps" link in the event dialog.

**Study entries in the calendar.** Tasks, deadlines and exams added in the Study widget with a date are also created as events in a CalDAV calendar, so they show on your phone. The calendar is chosen below the widget's form ("Entries with a date go to…"); by default it's one whose name sounds like university (Uni, Study, ETH, …), otherwise the first one. Entries with a time become timed events (exams default to 2 hours), others are all-day. Editing or deleting the task updates or removes the event; completing it keeps the event. Choosing a calendar also adds your upcoming study entries that aren't in a calendar yet.

The Calendar page has Day, Week and Month views (keys: ← → to move, T today, D / W / M to switch, N new event). Day and Week show only the hours from the earliest to the latest event, stretched to fit the screen; **Full day** shows all 24 hours (e.g. to create or drop an event in the evening). Click an empty time slot to create an event there. Drag an event to move it: in Day and Week views to another time or day (snaps to 15 minutes), in Month view to another day; on touch screens press and hold first. Events can have their own colour (stored as the standard iCalendar COLOR property; Apple Calendar on iPhone shows only the calendar's colour).

Edits only touch title, time, location and notes — alarms, attendees and anything else other apps set are kept. Recurring events ask whether a change applies to **this event** or **all events**. If an event was changed on another device since the last sync, Daydeck refuses to overwrite it, reloads, and asks you to redo the change.

## Notes

Notes work like Apple Notes: the first line is the title, everything saves automatically, and deleted notes stay in **Recently Deleted** for 30 days. The toolbar has text styles (Title, Heading, Subheading, Body, Monostyled, lists, quote), checklists, tables, bold/italic/underline/strikethrough and links. Shortcuts: ⇧⌘L checklist, ⌥⌘T table, ⇧⌘T/H/J/B title/heading/subheading/body, ⌘⌥N new note, ⌘-click opens a link. Notes are stored as Markdown, so the Today widgets keep working.

## Weather

The **Schedule** widget on the Today page shows a small
weather icon for each day (hover for label + temperature range). Forecasts come
from [Open-Meteo](https://open-meteo.com) (free, no API key) for the city picked in
**Settings → Weather** (or on the first-launch screen). Without a city the
`WEATHER_LAT` / `WEATHER_LON` environment variables are used; no location at all =
no weather shown. Forecasts are cached for an hour. If the service is unreachable
the icons simply don't show.

## Phone reminders (ntfy)

Daydeck pushes a reminder to your phone for every **task** and **study deadline** that is *due today*, *due within the
next hour* or *overdue*, once per item; exams and deadlines also the evening before, from 18:00. To-dos from a calendar
account (iPhone reminders) are left out, the phone announces those itself, unless you made one an exam or a deadline. It goes
through [ntfy](https://ntfy.sh), a small open-source push server that runs as a second container next to Daydeck. The
setup is in the [README](../README.md#reminders-on-your-phone-optional). The end of a Pomodoro round or break comes the same
way, to the second and also when no Daydeck page is open.

The address of ntfy is `http://ntfy:2020` (the container name) by default; change it in **Settings → Notifications
(phone)** if you run ntfy elsewhere. If ntfy can't be reached, the error shows up there and Daydeck tries again at the
next check. Checks run every 15 minutes (`NOTIFY_CHECK_MINUTES`).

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

## Security notes

- The app has **no built-in authentication** — it trusts its network boundary. Keep it reachable only from Tailscale (or another trusted private network); don't publish port 3000 to your LAN or the internet.
- The ICS feed URL contains a secret token — treat the DB as sensitive (it stores it).
