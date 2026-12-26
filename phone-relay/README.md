# Daydeck on the phone, without a server (test version)

The phone shows the Daydeck that runs on the person's own computer. A small relay on Cloudflare passes the
messages on, because the two can't reach each other directly. Nobody hosts anyone's data.

```
Phone app ◄──── encrypted ────► relay (Cloudflare) ◄──── encrypted ────► Daydeck on the computer
```

## Branches

- **`phone-app`** holds all of it until it works on Android. `main` isn't touched.
- Each step is one commit or a small pull request **into `phone-app`**.
- Every push to `main` is merged into `phone-app` automatically (`.github/workflows/sync-phone-app.yml`). If both
  changed the same lines, nothing happens except an e-mail from GitHub, and someone merges by hand.
- Every push runs `.github/workflows/phone.yml`: all tests, the whole chain, and **Daydeck Test** for
  Windows, Mac and Android (Actions → the run → Artifacts).
- It's all switched off unless `DAYDECK_PHONE=1`, so the later merge changes nothing for existing installs.

## Steps

- [x] 1. Relay with end-to-end encryption
- [x] 2. Computer: Settings → Phone → Connect phone (QR code), only in Daydeck Test
- [x] 3. Phone: the real Daydeck as a web app, also while the computer is off
- [x] 4. Web app tried on a real Android phone with a Mac: changes arrive within 1–2 s both ways (Luca, 26 Dec 2026)
- [x] 5. Android app (APK), with its own QR scanner
- [x] 5b. Android app on a real phone, also when one side loses the connection (Luca, 26 Dec 2026)
- [ ] 5c. Full sync: phone and computer both have all the data. Plan and rules: "Full sync" in the Daydeck project
  - [x] Merging two databases by the rules (`server/src/sync/`, not connected to anything yet)
  - [ ] The phone runs its own Daydeck with a full copy
  - [ ] Changes in both directions, then the mailbox in the relay
- [ ] 6. Review of the encryption, protection of the relay, privacy policy
- [ ] 7. Merge into `main`, still switched off
- [ ] 8. iPhone app, from the same code

## Where things are

| | |
|---|---|
| `phone-relay/src/worker.js` | The relay. Stores nothing |
| `server/src/phone/channel.js` | The encryption and connection. Same file in `client/src/lib/phone/` |
| `server/src/phone/link.js` | Computer: pairing, answers the phone's requests. Keys in `phones.json` in the data folder |
| `server/src/sync/` | Full sync: `tables.js` says what syncs, `engine.js` merges. `npm run test:sync --workspace server` |
| `client/src/lib/net.js` | Decides whether requests go to the server or through the relay |
| `client/src/lib/phone/link.js`, `client/src/components/phone/` | The phone's side |
| `phone-app/` | The Android app (Capacitor): shows the phone app packed into it. Needs Android 7 and a WebView from 2023 or newer |
| `desktop/scripts/prepare.mjs` | `DAYDECK_TEST_APP=1` builds Daydeck Test |

## Security, for the review

- The QR code holds a random 256-bit key that works for 10 minutes and one phone. The first phone gets its own key
  over that connection. The relay sees neither.
- Keys per connection: HKDF-SHA-256 over the pairing key and a random number from each side. Messages: AES-256-GCM
  with a counter, so nothing can be replayed, dropped or reordered unnoticed.
- The relay sees IP addresses, when devices are connected and how big messages are.
- A phone can't download or restore backups or manage phones. Otherwise it can do what a browser on the computer can.
- No forward secrecy: whoever recorded the traffic and later gets the phone's key can read it.
- The web app loads its code from the relay's address each time, so whoever controls that address could change it.
  The Android app has its code with it, so it doesn't have that problem.
- The Android test app is signed with a public key (`phone-app/android/test-key.jks`), so updates keep the
  connection. Only install it from this repo. The real app needs a secret key and another app id.
- Android's backup and phone-to-phone transfer leave the app's data out.
- Not solved yet: strangers could use up the relay's free quota.

## Put the relay online

Needs Node.js 22 or newer and the Cloudflare account that runs the feedback relay. It's a separate Worker
(`daydeck-phone`), so feedback isn't touched. The free 100,000 Worker requests a day are shared by the whole
account, but a phone needs only one per connection: its messages go through the open connection. In the main folder, on this branch:

```sh
npm run phone:deploy    # the first time, it opens Cloudflare in the browser to log in
```

The address has to match the one in `server/src/phone/link.js` (`https://daydeck-phone.luca-dd.workers.dev`).
Run the same command again after changes to the web app or the relay. (The Android app is updated by installing the
new APK.) Remove it with `npx wrangler delete`.

## Android app

`Daydeck-Test.apk` from Actions → the run → Artifacts → `daydeck-test-android`. On the phone, allow the installation
once. A newer version installs over the old one and stays connected.

Building it needs the Android SDK and Java 21: `cd phone-app && npm ci && npm run apk`. On GitHub, every push builds it
and uses it on an emulator (`phone-app/e2e-android.mjs`).

## Try it without Cloudflare

```sh
npm ci && npm run build && npm run build:phone
cd phone-relay && npm ci && npm test
npm i --no-save playwright && npx playwright install chromium && node e2e.mjs screenshots
```
