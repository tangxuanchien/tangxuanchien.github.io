# tangxuanchien.github.io — TXC Labs

Developer website for the TXC Labs Android apps, served by GitHub Pages at
https://tangxuanchien.github.io/

## Layout

| Path | What |
|---|---|
| `index.html` | Home: hero, app grid, about, contact |
| `apps/<slug>/` | App page (screenshots, highlights, legal links) |
| `apps/<slug>/privacy/`, `apps/<slug>/terms/` | Official privacy policy / terms URLs (use these in Play Console and in the app); this site is the single source of legal text |
| `app-ads.txt` | AdMob authorised sellers (`pub-2978360902369190`) — must stay at the site root |
| `content/legal/<slug>-privacy.html`, `<slug>-terms.html` | Source text of each policy (HTML fragment; bilingual files wrap `<section data-lang="en">` / `"vi"`) |
| `content/legal/sdks.json` | SDKs/permissions each app declares; checked against the policies by `tools/check_legal.py` |
| `assets/` | CSS, JS, icons, screenshots |
| `content/apps/<slug>.json` | One file per app: names, texts (EN/VI), status, images, order |
| `.pages.yml` | Pages CMS config (edit apps in the browser) |
| `.github/workflows/build.yml` | Rebuilds on every push, daily, or on demand |
| `tools/build.py` | Generator: all HTML above is produced from it |
| `tools/check_legal.py` | Checks policies against `sdks.json` (not wired into CI yet, run it by hand) |

## Ways to update

1. **CMS (browser):** open https://app.pagescms.org, sign in with GitHub, open this repo. Add or edit an app,
   upload icon/header/screenshots, save. The save is a commit; the "Build site" Action rebuilds the HTML and
   GitHub Pages redeploys within a few minutes.
2. **Claude:** type `/update-site` in Claude Code in `D:\AndroidProject`. It finds new app projects, adds them,
   pulls store data, rebuilds, previews and pushes.
3. **By hand:** edit `content/apps/*.json`, run the commands below, commit and push.

Every 3 hours the Action also pulls Google Play data, so an app that goes public switches to "live" by itself.

## New apps are added automatically

`tools/discover_apps.py` (first step of the Action) adds any app of the developer account that has no file in
`content/apps/` yet: published ones from the public developer page, testing ones from the Play reports bucket.
A brand-new testing app that has no report yet can be added at once with `python tools/discover_apps.py <package>`.
Set `"hidden": true` to keep one off the site. New apps still need a privacy policy and a `content/legal/sdks.json` entry.

## Pull data from Google Play

For apps with a public Play page, `tools/fetch_store.py` (uses
[google-play-scraper](https://pypi.org/project/google-play-scraper/)) downloads the store icon, feature graphic,
screenshots and EN/VI descriptions into `assets/img/<slug>/` and `content/apps/<slug>.json`, and marks the app live.
Set `"sync_store": false` on an app to keep your own text. Apps in internal/closed testing have no public page and are skipped.

```bash
pip install google-play-scraper pillow
python tools/fetch_store.py
python tools/build.py
```

## Pull private data from Play Console (Developer API)

`tools/fetch_play_api.py` reads what the public page can't show: the track each app is on
(internal / closed / open / production) and its version, the store listing of apps that are **not public yet**
(text, icon, feature graphic, screenshots, so changes made in Play Console reach the site without the local
project), and, from the Play Console reports bucket, active installs and active subscribers (`play_stats`).
It also warns when an app's contact website in Play Console isn't this site (AdMob needs it for `app-ads.txt`).
Untick "Show Play Console figures" (`"show_stats": false`) to keep subscriber/tester counts off an app's page.

One-time setup:

1. Google Cloud Console: create a project, enable **Google Play Android Developer API**, create a service account,
   add a JSON key.
2. Play Console → Users and permissions → invite the service account email with *View app information*
   (add *View financial data* for subscriber figures).
3. Play Console → Download reports → copy the Cloud Storage URI (`gs://pubsite_prod_…`).
4. GitHub repo → Settings → Secrets and variables → Actions: secret `PLAY_SERVICE_ACCOUNT` = the whole JSON key,
   variable `PLAY_REPORTS_BUCKET` = the bucket name.

Locally: put the key at `.secrets/play-service-account.json` (git-ignored) or set `PLAY_SERVICE_ACCOUNT_FILE`, then

```bash
pip install google-auth requests google-play-scraper pillow
python tools/fetch_play_api.py
```

Without a key the script skips itself and the site uses public data only. Report figures lag about a day.

## Edit & rebuild

1. Change app data in `content/apps/<slug>.json` (`"status": "live"` turns "Coming soon" into a Google Play button).
2. Put images in `assets/img/<slug>/` (`icon.webp` 256px, `icon-128.png`, `shot-1.webp` …).
3. Put policy text in `content/legal/<slug>-privacy.html` / `<slug>-terms.html` and point to it from the app JSON
   (`"privacy"`, `"terms"`). Single-language text is tagged `lang="en"`; set `"legal_lang": {"privacy": "vi"}` in the
   app JSON for another language, or use `<section data-lang="en|vi">` blocks for bilingual text.
4. Run `python -I tools/build.py`, then `python -I tools/check_legal.py` (exit 0 = policies match `sdks.json`), and commit the result.

### When an app changes SDKs or permissions

Update the policy text, update that app's entry in `content/legal/sdks.json`, then run `python -I tools/check_legal.py`.
`check_legal.py` is **not** part of the CI workflow yet, so a failing check does not block deploys: run it by hand.

Preview locally: `python -m http.server 8765` then open http://localhost:8765.

## Publish

The repository must be named exactly `tangxuanchien.github.io` (a user site), otherwise `app-ads.txt` is not at the
domain root. Settings → Pages → Deploy from branch `main`, folder `/ (root)`.

## /monet (AdMob dashboard)

`monet/` is a hand-written static page (not in the sitemap, `noindex`). It signs in with Google in the browser
(`admob.readonly`, `analytics.readonly`) and calls the AdMob and Google Analytics APIs directly; no figure or token
is stored in this repo. Thresholds, the monthly goal and "marked as fixed" notes stay in the browser's localStorage.

It needs `window.MONET_CLIENT_ID` in `monet/config.js`: in Google Cloud enable the AdMob API, the Google Analytics
Data API and the Google Analytics Admin API, create an OAuth client ID of type Web application with JavaScript origin
`https://tangxuanchien.github.io`, and add the AdMob Gmail as a test user. Without Analytics access the AdMob parts
still work. Firebase apps are matched to AdMob apps by Android package name.

Files: `calc.js` (calculations), `picker.js` (date range), `ga.js` (Analytics), `app.js` (pages).
`monet/apps.json` is generated by `tools/build.py`. Tests: `node tools/test_monet.js`.
On each release bump the version label and the `?v=` numbers in `monet/index.html`.
