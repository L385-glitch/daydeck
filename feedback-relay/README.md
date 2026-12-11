# Daydeck feedback relay

Feedback from the Daydeck apps (Settings → Feedback, sidebar → Feedback) arrives in your Telegram,
and you can answer from Telegram:

- **Reply** to a feedback message → that person sees your answer on their Today page.
- **`/ask How do you use Study?`** → every app shows the question on Today; answers arrive in Telegram.
- **`/questions`** lists the open questions, **`/close <id>`** stops asking one.

```
Daydeck app ──► its own Daydeck server ──► this Worker ──► Telegram bot ──► you
                (stores, retries,      ◄── /v1/inbox  ◄── webhook     ◄── your replies, /ask
                 polls every 20 s)
```

The bot token lives only in the Worker. The apps only know the Worker's address, so nobody can pull
the token out of the desktop app. Each install sends a random install id. That id is also how its
replies are addressed: only that install can fetch them.

Free tier: a check (every 20 seconds per running app) is one Worker request and about one KV read (the open
questions are kept in memory for 30 s), so 4 320 a day for an app running around the clock. About 16
such installs fit under the free 100 000 requests and reads a day; most desktop apps run far less. A message
costs about five KV writes (free: 100 000 reads
and 1 000 writes a day).

## Setup (once, ~15 minutes)

You need a Cloudflare account (free) and Node.js. Run the commands in this folder.

1. **Make the bot.** In Telegram, open `@BotFather` → `/newbot` → pick a name (e.g. "Daydeck feedback")
   and a username. Copy the token it gives you.
2. **Log in and create the storage.**
   ```sh
   npx wrangler login
   npx wrangler kv namespace create FEEDBACK
   ```
   Put the printed `id` into `wrangler.toml` (`REPLACE_WITH_KV_NAMESPACE_ID`).
3. **Secrets.**
   ```sh
   npx wrangler secret put BOT_TOKEN        # paste the BotFather token
   npx wrangler secret put WEBHOOK_SECRET   # any long random string, e.g. from: openssl rand -hex 24
   ```
4. **Deploy.** `npx wrangler deploy` prints the address, e.g. `https://daydeck-feedback.<you>.workers.dev`.
5. **Connect Telegram to the Worker** (use the token and the secret from step 3):
   ```sh
   curl "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://daydeck-feedback.<you>.workers.dev/telegram&secret_token=<WEBHOOK_SECRET>"
   ```
6. **Find your chat id.** Send `/start` to your bot. It answers with your chat id. Put it into
   `OWNER_CHAT_ID` in `wrangler.toml` and run `npx wrangler deploy` again. From now on the bot only
   listens to you.
7. **Point Daydeck at it.** Put the Worker's address into `RELAY_URL` in
   `server/src/feedback.js` and make a release. Desktop apps and Docker images from that release
   show Feedback. (Before that, Feedback stays hidden.) A Docker install can also set or override it with
   the `DAYDECK_FEEDBACK_URL` environment variable (`off` hides Feedback).

Check: `https://daydeck-feedback.<you>.workers.dev/` should say `"ready": true`.

## API (what the Daydeck server calls)

`POST /v1/messages`
```json
{ "install": "<uuid>", "clientId": "<id of this message, for retries>", "kind": "bug|idea|other|answer|reply",
  "text": "…", "name": "Anna", "question": "<the question, for answers>", "quote": "<what is replied to>",
  "diag": { "version": "v1.14.0 (desktop)", "platform": "macOS" } }
```
→ `{ "id": "<uuid>" }`. Sending the same `clientId` again returns the same id and doesn't post twice.
At most 20 messages per install and 40 per IP address per hour (`429` after that).

`GET /v1/inbox?install=<uuid>`
→ `{ "owner": "Luca", "messages": [{ "id", "kind": "reply", "text", "replyTo": "<message id>", "at" }],
"questions": [{ "id", "text", "at" }] }`. Replies stay for 120 days after the last one (newest 50).

## Tests

`node test.mjs` in this folder (plain Node, fakes KV and Telegram).
