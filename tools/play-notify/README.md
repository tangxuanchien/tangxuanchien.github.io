# Play notifications to Discord

One Discord channel per app. Subscriptions arrive in real time; new reviews are polled every 15 minutes. Free tiers only.

```
Google Play --RTDN--> Pub/Sub topic --push--> this Worker --> #<app> channel
Play reviews API <--cron every 15 min-- this Worker (KV "SEEN" remembers what was already posted)
```

## Setup
```
cd tools/play-notify
npx wrangler login
npx wrangler kv namespace create SEEN      # put the id into wrangler.toml
npx wrangler deploy
npx wrangler secret put PUSH_KEY           # any long random string
powershell -ExecutionPolicy Bypass -File .\set-secrets.ps1   # paste each app channel's webhook URL
Get-Content ..\..\.secrets\play-service-account.json -Raw | npx wrangler secret put PLAY_SA_JSON   # for reviews
npx wrangler secret put DISCORD_WEBHOOK    # optional fallback channel (test notifications, apps without a channel)
```

Pub/Sub push subscription endpoint: `https://txc-play-notify.<account>.workers.dev/?key=<PUSH_KEY>`.
Play Console → app → Monetise → Monetisation setup → Real-time developer notifications → topic name → "Send test notification".

Adding an app: add it to `APPS` in `worker.mjs` (package, name, secret suffix, Play Console app id), create its channel + webhook, set `DISCORD_<KEY>`.

## Store-wide news (#chung): policy, review results
Play only emails these, there is no API. `gmail-to-discord.gs` is an Apps Script for the Gmail account that receives them:
1. script.google.com -> New project -> paste the file.
2. Project settings -> Script properties -> add `DISCORD_WEBHOOK` = the #chung webhook URL.
3. Run `installTrigger` once and allow Gmail access. It checks every 10 minutes; the first run only marks existing mails.

## Notes
- Webhook URLs, `PUSH_KEY` and the service account JSON are secrets. They live only in Cloudflare, never in this repo.
- The first review poll only records existing reviews so old ones do not flood the channels.
- Play's API only returns reviews with text from the last 7 days; star-only ratings are not available.

Tests: `node tools/play-notify/test.mjs`.

## Crash / ANR alerts (Android vitals)

Once a day (first cron run after 03:00 UTC) the Worker reads the Play Developer Reporting API and posts in the app's
channel when the 7-day user-perceived **crash rate is above 1.09%** or the **ANR rate above 0.47%** (Play's "bad
behavior" thresholds). It needs the *Google Play Developer Reporting API* enabled in the Cloud project of the service
account, and the same `PLAY_SA_JSON` secret (no new secret). Apps with fewer than 20 users in the data are skipped, and
the same data day is never reported twice. Play's data is a few days old, so this is a trend alert, not a live one.
