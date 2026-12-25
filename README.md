<p align="center">
  <img src="client/public/logo.svg" alt="" width="88">
</p>

<h1 align="center">Daydeck</h1>

<p align="center">Your calendar, tasks, routines and studies on one page.</p>

<p align="center">
  <a href="https://github.com/L385-glitch/daydeck/releases/latest/download/Daydeck-Setup.exe"><img src="docs/install/button-windows.svg" alt="Download for Windows" height="64"></a>
  <a href="https://github.com/L385-glitch/daydeck/releases/latest/download/Daydeck.dmg"><img src="docs/install/button-mac.svg" alt="Download for Mac" height="64"></a>
</p>

<p align="center">
  Then follow the steps for <a href="#install-on-windows"><b>Windows</b></a> or <a href="#install-on-a-mac"><b>Mac</b></a>. It takes about two minutes.
</p>

![The Today page: this week's schedule with weather, routines, tasks, a study quick-add and notes](docs/screenshots/today.png)

> [!NOTE]
> **Your computer will warn you about Daydeck. That's expected.** Windows and macOS do this for every app whose maker
> hasn't paid for a certificate, and Daydeck doesn't have one yet. The steps below show how to get past it. You only do
> this once. Only do it for a Daydeck you downloaded from this page.

## Install on Windows

For Windows 10 and 11.

<img src="docs/install/windows.gif" alt="Animation: download Daydeck, keep the file, click More info, then Run anyway" width="100%">

Too fast? [Watch it as a video you can pause](docs/install/windows.mp4). The windows are simplified drawings, so yours will look a bit different.

1. Click **[Download for Windows](https://github.com/L385-glitch/daydeck/releases/latest/download/Daydeck-Setup.exe)**.
2. Does your browser say the file "isn't commonly downloaded"? Point at it, click **···** and choose **Keep**. No warning? Go to step 4.
3. Click **Show more**, then **Keep anyway**.
4. Open the downloaded file, **Daydeck-Setup.exe**.
5. Windows says "Windows protected your PC". Click **More info**.
6. Click **Run anyway**.
7. Wait a moment. Daydeck installs itself and opens. From now on you'll find it in the Start menu.

Next: [the first start](#the-first-start)

## Install on a Mac

For Macs with an Apple chip (M1 or newer) and macOS 13 or newer. To check, open the Apple menu → **About This Mac**. If it
says "Intel", Daydeck doesn't run on that Mac yet.

<img src="docs/install/macos.gif" alt="Animation: drag Daydeck onto Applications, open it, click Done, then Open Anyway in Privacy and Security" width="100%">

Too fast? [Watch it as a video you can pause](docs/install/macos.mp4). The windows are simplified drawings, so yours will look a bit different.

1. Click **[Download for Mac](https://github.com/L385-glitch/daydeck/releases/latest/download/Daydeck.dmg)**.
2. Open **Daydeck.dmg** in your Downloads.
3. Drag **Daydeck** onto **Applications**.
4. Open Daydeck from your **Applications** folder.
5. Your Mac says it couldn't check Daydeck. Click **Done**, not "Move to Trash".
6. Open **System Settings** and click **Privacy & Security**.
7. Scroll down to **Security**. Next to "Daydeck was blocked", click **Open Anyway**.
8. Click **Open Anyway** again (on some versions it's called **Open**) and enter your password or use Touch ID.

Do steps 5 to 7 in one go: the **Open Anyway** button disappears about an hour after your Mac blocked the app. If it's gone,
open Daydeck again and it comes back.

## The first start

Daydeck asks a few questions. You can skip most of them and change everything later in Settings.

- **English or Deutsch?** Daydeck starts in your computer's language. You can change it here or later in Settings.
- **Where is your data?** Keep **Standalone**. Everything then stays on your computer, and you don't need an account.
- **What do you study?** Pick your degree, or skip it if you're not a student.
- **Add your timetable:** Daydeck shows you where to find the link.

<p align="center">
  <img src="docs/screenshots/calendar-week.png" alt="Calendar, week view" width="49%">
  <img src="docs/screenshots/study.png" alt="Study: credits, grade average, this semester's courses and module groups" width="49%">
</p>

**Updates** come by themselves. When Daydeck asks "Restart to update?", click yes. The warnings don't come back.

**Found a bug or have an idea?** Click the speech bubble (**Feedback**) at the bottom left in Daydeck. It goes straight to Luca, and his answer
shows up on your Today page.

## Something doesn't work?

<details>
<summary><b>Windows:</b> there's no "Run anyway" button</summary>

<br>

Click **More info** first, the button only shows after that. On a work or school computer, the IT department may have
switched it off.

If the message mentions **Smart App Control**, Windows 11 blocks every app without a certificate and can't make an exception
for a single one. Please don't switch that protection off just for Daydeck. Tell Luca instead.
</details>

<details>
<summary><b>Windows:</b> the download disappeared</summary>

<br>

Open your browser's downloads (**Ctrl + J**). Daydeck-Setup.exe is probably waiting there for you to choose **Keep**. In
Chrome or Firefox the wording is slightly different, for example "Download suspicious file" or "Allow download".
</details>

<details>
<summary><b>Mac:</b> I can't find "Open Anyway"</summary>

<br>

It's only there after your Mac has blocked Daydeck. Open Daydeck once from Applications, click **Done**, then look in
**System Settings → Privacy & Security** again, all the way down.
</details>

<details>
<summary><b>Mac:</b> it says Daydeck is "damaged"</summary>

<br>

Delete Daydeck, download it again and repeat the steps. If it still says so, open the **Terminal** app, paste this line, press
Enter and open Daydeck again. It removes the "downloaded from the internet" mark from Daydeck only:

```bash
xattr -dr com.apple.quarantine /Applications/Daydeck.app
```
</details>

<details>
<summary><b>Where is my data, and how do I uninstall Daydeck?</b></summary>

<br>

Your data is in one file on your computer. **Settings → Data → Download backup** saves a copy.

To uninstall, remove Daydeck in **Settings → Apps** (Windows) or drag it from Applications to the Trash (Mac). Your data stays
on the computer, so it's back if you install Daydeck again. More in the [desktop app details](desktop/INSTALL.md).
</details>

<br>

---

# Self-hosted version

> [!IMPORTANT]
> **Did you install the app above? Then you're done and don't need this part.**
>
> It's for people who run their own server, for example a NAS or a Raspberry Pi at home. Daydeck then runs there, and you
> open the same data on your phone and all your computers.

**You need** a 64-bit computer or NAS that's always on and has Docker (TrueNAS 24.10 or newer has it built in).

> [!WARNING]
> **Daydeck has no login.** Anyone who can open its address can read and change everything. Keep it in your home network and
> use [Tailscale](https://tailscale.com) from outside. Never open port 3000 on your router.

1. Install it: [on TrueNAS](#install-on-truenas) or [with Docker](#install-with-docker)
2. [Open it on your phone](#open-it-on-your-phone)
3. [Use the Windows or Mac app with it](#use-the-windows-or-mac-app-with-your-server) (optional)
4. [Get reminders on your phone](#reminders-on-your-phone-optional) (optional)
5. Later: [update](#update-your-server) and [back up](#back-up-your-server)

## Install on TrueNAS

<img src="docs/install/truenas.gif" alt="Animation: add a dataset, open Discover Apps, choose Install via YAML, paste the text and save" width="100%">

Too fast? [Watch it as a video you can pause](docs/install/truenas.mp4).

1. Go to **Datasets**, select your pool, click **Add Dataset** and name it `daydeck`. Your data will be stored there.
2. Go to **Apps** and click **Discover Apps**.
3. Click **⋮** next to *Custom App* and choose **Install via YAML**.
4. Enter `daydeck` as the name and paste this text. Change `tank` to the name of your pool, then click **Save**.

   ```yaml
   services:
     daydeck:
       image: ghcr.io/l385-glitch/daydeck:latest
       restart: unless-stopped
       ports:
         - "3000:3000"
       volumes:
         - /mnt/tank/daydeck:/data
   ```

5. Wait until **Apps** shows daydeck as **Running**. The first time takes a minute or two.
6. Open `http://` + your server's address + `:3000` in a browser, for example `http://192.168.1.50:3000`. It's the same
   address you use for TrueNAS itself, with `:3000` at the end.

## Install with Docker

For any other server. You need Docker with Compose ([how to install it](https://docs.docker.com/engine/install/)).

1. Open a terminal on the server and make a folder for Daydeck:

   ```bash
   mkdir daydeck && cd daydeck
   ```

2. In that folder, create a file called `compose.yaml` with this text:

   ```yaml
   services:
     daydeck:
       image: ghcr.io/l385-glitch/daydeck:latest
       restart: unless-stopped
       ports:
         - "3000:3000"
       volumes:
         - ./data:/data
   ```

3. Start it:

   ```bash
   docker compose up -d
   ```

4. Open `http://` + your server's address + `:3000` in a browser, for example `http://192.168.1.50:3000`.

Your data is in the `data` folder next to `compose.yaml`. Daydeck starts again by itself when the server restarts.

## Open it on your phone

[Tailscale](https://tailscale.com) connects your phone and your server privately, wherever you are. It's free for personal use.

<img src="docs/install/phone.gif" alt="Animation: sign in to Tailscale, open the server's address and add Daydeck to the home screen" width="100%">

Too fast? [Watch it as a video you can pause](docs/install/phone.mp4).

**Once, on the server:** install Tailscale and sign in. On TrueNAS it's in **Apps → Discover Apps**; for everything else see
[tailscale.com/download](https://tailscale.com/download).

**On the phone:**

1. Install the **Tailscale** app and sign in with the same account.
2. In the Tailscale app, copy your server's address (it starts with `100.`). In Safari or Chrome, open `http://` + that
   address + `:3000`.
3. Tap **Share → Add to Home Screen**. On Android: **⋮ → Add to Home screen**.

<details>
<summary><b>Make it open without internet too</b> (for example on the train)</summary>

<br>

Phones only keep a page for offline use if its address starts with `https://`. Tailscale can do that for you:

1. In the [Tailscale admin console](https://login.tailscale.com/admin/dns), switch on **MagicDNS** and **HTTPS Certificates**.
2. On the server, run:

   ```bash
   tailscale serve --bg 3000
   ```

3. It prints an address like `https://my-server.tail1234.ts.net`. Open that one on your phone and add it to the home screen
   instead of the old one.

This needs Tailscale installed directly on the server. If it runs as an app or container, the command has to run inside that
container and may not reach Daydeck without extra setup.
</details>

## Use the Windows or Mac app with your server

1. Install the app: [Windows](#install-on-windows) or [Mac](#install-on-a-mac).
2. When it asks **Where is your data?**, pick **Server display**. Already using the app? It's in **Settings → This computer**.
3. Enter the address you use in the browser, for example `http://192.168.1.50:3000`. Click **Test**, then **Connect**.

Daydeck restarts and shows the data from your server. Nothing gets copied or deleted. To move data from the app to the server,
see [the desktop app details](desktop/INSTALL.md#use-your-daydeck-server-eg-the-nas).

## Reminders on your phone (optional)

Daydeck can send tasks and deadlines that are due to your phone, through the free app **ntfy**.

1. Replace your YAML with this one. Change the data folder to the one you already use, and `100.x.y.z` to your server's
   Tailscale address. On TrueNAS: **Apps → daydeck → Edit**. With Docker: edit `compose.yaml`, then run
   `docker compose up -d`.

   ```yaml
   services:
     daydeck:
       image: ghcr.io/l385-glitch/daydeck:latest
       restart: unless-stopped
       ports:
         - "3000:3000"
       volumes:
         - /mnt/tank/daydeck:/data
     ntfy:
       image: binwiederhier/ntfy:v2.28.0
       command: ["serve", "--listen-http", ":2020"]
       restart: unless-stopped
       ports:
         - "2020:2020"
       environment:
         - NTFY_BASE_URL=http://100.x.y.z:2020
         - NTFY_UPSTREAM_BASE_URL=https://ntfy.sh
   ```

2. In Daydeck, open **Settings → Notifications (phone)** and click **Set up**. Copy the topic, tick **Enabled** and click **Save**.
3. On your phone, install **ntfy**, add a subscription with that topic, and choose *Use another server*:
   `http://100.x.y.z:2020`.
4. Back in Daydeck, click **Send test**. If your phone shows a message, it works.

`ntfy.sh` only gets a signal that wakes up an iPhone, not the text of your reminders.

## Update your server

Settings in Daydeck shows which version you have. The newest one is on the
[releases page](https://github.com/L385-glitch/daydeck/releases/latest).

- **TrueNAS:** **Apps → daydeck → Update**. TrueNAS doesn't always notice new versions. If there's no **Update** button, open
  **Apps → Configuration → Manage Container Images → Pull Image**, enter `ghcr.io/l385-glitch/daydeck` with the tag
  `latest`, then stop and start daydeck.
- **Docker:** in the folder with `compose.yaml`, run `docker compose pull && docker compose up -d`.

Your data stays as it is.

## Back up your server

**Settings → Data → Download backup** saves everything in one file, and **Restore** brings it back. Keep the file somewhere
safe: it isn't encrypted and contains your calendar links and passwords.

## Server problems?

<details>
<summary><b>The page doesn't open</b></summary>

<br>

- Is it running? TrueNAS: **Apps** should say *Running*. Docker: `docker compose ps`.
- Did you type `http://` (not `https://`) and `:3000` at the end?
- On your phone: is Tailscale switched on, and signed in with the same account as the server?
- Still nothing? Look at the log: on TrueNAS click the app and then the logs icon, with Docker run `docker compose logs daydeck`.
</details>

<details>
<summary><b>It says port 3000 is already in use</b></summary>

<br>

Another app uses that number. Change the **first** 3000 in the YAML, for example `"3100:3000"`, and open Daydeck with `:3100`.
</details>

---

**More:** [how everything works in detail, and all server settings](docs/reference.md) · [desktop app details](desktop/INSTALL.md) · [for developers](docs/development.md) · [roadmap](ROADMAP.md)

Screenshots with invented demo data.
