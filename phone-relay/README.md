# Daydeck phone relay (test version)

Connects a phone with its own computer over the internet, so Daydeck works on the phone without anyone
hosting the data. Plan and decisions: "Launch decisions" in the Daydeck project.

```
Phone ◄──── encrypted ────► relay (this Worker) ◄──── encrypted ────► computer with the data
```

- **The key** is made on the computer and goes to the phone in the QR code. The relay never gets it.
- **The relay** passes messages on and stores nothing. It sees IP addresses, times and message sizes.
- **Test only:** the encryption (`public/channel.js`) hasn't been reviewed by an expert. Example data only,
  and no other testers until it has. There's no protection against strangers using up the free quota yet.

So far there's the relay and a **connection check page**. The page isn't Daydeck: it has three example tasks,
measures the speed and logs lost connections.

## Put it online (once, about 5 minutes)

You need Node.js 22 or newer and the Cloudflare account that already runs the feedback relay. In this folder:

```sh
npm install
npx wrangler login      # opens Cloudflare in the browser
npx wrangler deploy     # prints the address, e.g. https://daydeck-phone.<you>.workers.dev
```

It's a separate Worker (`daydeck-phone`), so the feedback relay isn't touched.
To remove it again: `npx wrangler delete`.

## Try it

1. Open the address on the computer. A QR code appears.
2. Scan it with the phone, or copy the link and open it there. **Wifi off on the phone** makes it a real test.
3. Tick a task on one device: it changes on the other.
4. Note the speed, and "Can show Daydeck" under "This phone".
5. Close the laptop for a few minutes, open it again and see in the log how long the reconnect takes.
   Do the same with the phone's screen off.

## Free plan

Durable Objects on Cloudflare's free plan: 100,000 requests a day, and 20 incoming messages count as one.
Keep-alive pings are answered without waking the relay. The page's files are free.

## Tests

`npm install && npm test`: runs the real relay locally, no Cloudflare account needed.

## Next

1. The desktop app's side: a hidden "Connect phone", which passes the phone's requests on to the local server.
2. The phone view through the relay. Requests to connect: `client/src/lib/api.js`, `offline.js` (replay),
   `refresh.js`, `live.js`, and in the pages Notes, Settings and Shell.
3. Keep `/api/backup` and similar out of the phone's reach.
