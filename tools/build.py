"""Generate the TXC Labs site (GitHub Pages user site).

Usage (from the repo root):  python tools/build.py

Edit APPS below to add an app or flip one to "live", then re-run.
Legal text lives in content/legal/<slug>-privacy.html and <slug>-terms.html
(HTML fragments, no <html>/<body>); a page is only generated when its file exists.
Single-language legal text gets lang="en", or the code in "legal_lang": {"privacy": "vi"} of the app JSON;
fragments with <section data-lang="en|vi"> are bilingual and get no lang attribute.
Official policy URLs: /apps/<slug>/privacy/ and /apps/<slug>/terms/. When an app changes SDKs or permissions,
update the policy text and content/legal/sdks.json, then run  python -I tools/check_legal.py
(not wired into CI yet).
Images live in assets/img/<slug>/ (icon.webp, icon-128.png, shot-1.webp ...).
"""
from __future__ import annotations

import html
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = "https://tangxuanchien.github.io"
BRAND = "TXC Labs"
EMAIL = "tangxuanchien511@gmail.com"
YEAR = 2026
DEV_URL = "https://play.google.com/store/apps/dev?id=7260813708846735372"
# Visit counting: Cloudflare Web Analytics, no cookies. The token is public (it ships in every page).
BEACON = ("<script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' "
          "data-cf-beacon='{\"token\": \"6315271c896a46daa15c119dbc402394\"}'></script>")

# App data lives in content/apps/<slug>.json (one file per app, editable in the CMS).
# status: "live" shows a Google Play button, "testing" shows "Coming soon".
# "platform": "chrome" is the same for a Chrome extension (store_url = Chrome Web Store, "version" in the facts row).
# "platform": "windows" marks a Windows desktop app: it has no "package", is listed in its own block on the home
# page and links to "store_url" (Microsoft Store) once it is there; "version" and "requires" feed the facts row.


def _pair(v):
    if not v:
        return None
    if isinstance(v, dict):
        return (v.get("en", ""), v.get("vi") or v.get("en", ""))
    return tuple(v)


def load_apps() -> list[dict]:
    import json
    apps = []
    for f in sorted((ROOT / "content" / "apps").glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if d.get("hidden"):
            continue
        slug = f.stem
        a = dict(d)
        a["slug"] = slug
        a["short"] = d.get("short") or d["name"].split(":")[0]
        a["status"] = d.get("status", "testing")
        for k in ("category", "tagline", "about", "note"):
            a[k] = _pair(d.get(k))
        a["category"] = a["category"] or ("App", "Ứng dụng")
        a["tagline"] = a["tagline"] or ("", "")
        a["features"] = [_pair(x) for x in d.get("features") or [] if x]
        a["icon"] = d.get("icon") or f"/assets/img/{slug}/icon.webp"
        a["screenshots"] = [x if isinstance(x, str) else x.get("image", "") for x in d.get("screenshots") or []]
        apps.append(a)
    apps.sort(key=lambda a: (a.get("order", 999), a["name"]))
    return apps


APPS = load_apps()

def esc(s: str) -> str:
    return html.escape(s, quote=True)


def t(pair, tag: str = "span") -> str:
    en, vi = pair
    return f'<{tag} data-lang="en">{esc(en)}</{tag}><{tag} data-lang="vi">{esc(vi)}</{tag}>'


def legal_path(app, kind: str) -> pathlib.Path:
    rel = app.get(kind) or f"content/legal/{app['slug']}-{kind}.html"
    return ROOT / rel.lstrip("/")


def legal_text(app, kind: str) -> str:
    """Policy HTML: typed in the CMS (privacy_html / terms_html) or a file in content/legal/."""
    typed = (app.get(f"{kind}_html") or "").strip()
    if typed:
        return typed
    p = legal_path(app, kind)
    return p.read_text(encoding="utf-8") if p.is_file() else ""


def has_legal(app, kind: str) -> bool:
    return bool(legal_text(app, kind))


CHROME_SVG = ('<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#fff"/>'
              '<path fill="#ea4335" d="M12 2a10 10 0 0 1 8.66 5H12a5 5 0 0 0-4.33 2.5L3.34 7A10 10 0 0 1 12 2z"/>'
              '<path fill="#fbbc04" d="M20.66 7A10 10 0 0 1 12 22l4.33-7.5A5 5 0 0 0 12 7z"/>'
              '<path fill="#34a853" d="M12 22A10 10 0 0 1 3.34 7l4.33 7.5A5 5 0 0 0 12 17z"/><circle cx="12" cy="12" r="3.6" fill="#4285f4"/></svg>')
MS_SVG = ('<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#f25022" d="M2 2h9.5v9.5H2z"/>'
    '<path fill="#7fba00" d="M12.5 2H22v9.5h-9.5z"/><path fill="#00a4ef" d="M2 12.5h9.5V22H2z"/>'
    '<path fill="#ffb900" d="M12.5 12.5H22V22h-9.5z"/></svg>')


def is_win(app) -> bool:
    return app.get("platform") == "windows"


def is_chrome(app) -> bool:
    return app.get("platform") == "chrome"


def is_android(app) -> bool:
    return not (is_win(app) or is_chrome(app))


def play_url(app) -> str:
    return f"https://play.google.com/store/apps/details?id={app['package']}"


def exists(url: str) -> bool:
    return bool(url) and (ROOT / url.lstrip("/")).exists()


def shots(app) -> list[str]:
    return [u for u in app["screenshots"] if exists(u)]


def banner(app) -> str:
    b = app.get("banner") or f"/assets/img/{app['slug']}/banner.webp"
    return b if exists(b) else ""


def shots_strip(app) -> str:
    cls = "shots shots-land rv" if app.get("landscape") else "shots rv"
    imgs = "".join(
        f'<img src="{n}" alt="{esc(app["short"])} screenshot {i}" loading="lazy">'
        for i, n in enumerate(shots(app), 1)
    )
    return f'<div class="{cls}">{imgs}</div>' if imgs else ""


PLAY_SVG = (
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">'
    '<path fill="#00d7fe" d="M3.6 2.3 13.3 12l-9.7 9.7c-.4-.2-.6-.6-.6-1.1V3.4c0-.5.2-.9.6-1.1z"/>'
    '<path fill="#ffce00" d="M16.6 15.3 13.3 12l3.3-3.3 3.8 2.2c1 .6 1 1.6 0 2.2z"/>'
    '<path fill="#ff3a44" d="M16.6 15.3 13.3 12l-9.7 9.7c.4.2.9.2 1.4-.1z"/>'
    '<path fill="#00f076" d="M16.6 8.7 5 2.4c-.5-.3-1-.3-1.4-.1l9.7 9.7z"/></svg>'
)
ARROW = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
FLAG_VN = (
    '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#DA251D"/>'
    '<path fill="#FFFF00" d="M15 4l1.76 5.41h5.69l-4.6 3.35 1.76 5.41L15 14.82l-4.61 3.35 1.76-5.41-4.6-3.35h5.69z"/></svg>'
)
FLAG_EN = (
    '<svg class="flag" viewBox="0 0 60 30" aria-hidden="true"><clipPath id="uk-c"><path d="M0 0v30h60V0z"/></clipPath>'
    '<clipPath id="uk-t"><path d="M30 15h30v15zv15H0zH0V0zV0h30z"/></clipPath><g clip-path="url(#uk-c)">'
    '<path d="M0 0v30h60V0z" fill="#012169"/><path d="M0 0l60 30m0-30L0 30" stroke="#fff" stroke-width="6"/>'
    '<path d="M0 0l60 30m0-30L0 30" clip-path="url(#uk-t)" stroke="#C8102E" stroke-width="4"/>'
    '<path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/></g></svg>'
)
MAIL = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 6h16v12H4z M4 7l8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>'


def fmt_count(n: int) -> str:
    """44 -> 44, 1234 -> 1.2K, 2500000 -> 2.5M."""
    for div, suffix in ((1_000_000_000, "B"), (1_000_000, "M"), (1_000, "K")):
        if n >= div:
            v = n / div
            return (f"{v:.1f}".rstrip("0").rstrip(".") if v < 100 else f"{v:.0f}") + suffix
    return str(n)


TRACK_LABEL = {
    "internal": ("Internal testing", "Thử nghiệm nội bộ"),
    "closed": ("Closed testing", "Thử nghiệm kín"),
    "open": ("Open testing", "Thử nghiệm mở"),
}


def count_fact(n: int, label) -> str:
    return f'<div class="fact"><strong data-count="{n}">{fmt_count(n)}</strong><span>{t(label)}</span></div>'


def app_facts(a) -> str:
    """Store facts: public installs (tools/fetch_store.py), plus track, version and
    subscribers from Play Console (tools/fetch_play_api.py). "show_stats": false hides
    the Play Console figures."""
    if is_chrome(a):
        facts = [count_fact(int(a["install_count"]), ("users", "người dùng"))] if a.get("install_count") else []
        facts += [f'<div class="fact"><strong class="fact-sm">Chrome Web Store</strong><span>{t(("store", "cửa hàng"))}</span></div>']
        if a.get("version"):
            facts.append(f'<div class="fact"><strong class="fact-sm">{esc(a["version"])}</strong><span>{t(("version", "phiên bản"))}</span></div>')
        if a.get("fact"):
            n, label = a["fact"]["value"], _pair(a["fact"]["label"])
            facts.append(f'<div class="fact"><strong class="fact-sm">{esc(str(n))}</strong><span>{t(label)}</span></div>')
        return f'<div class="facts">{"".join(facts)}</div>'
    if is_win(a):
        facts = [f'<div class="fact"><strong class="fact-sm">Microsoft Store</strong><span>{t(("store", "cửa hàng"))}</span></div>']
        if a.get("version"):
            facts.append(f'<div class="fact"><strong class="fact-sm">{esc(a["version"])}</strong><span>{t(("version", "phiên bản"))}</span></div>')
        facts.append(f'<div class="fact"><strong class="fact-sm">{esc(a.get("requires") or "Windows 10/11")}</strong><span>{t(("requires", "hệ điều hành"))}</span></div>')
        return f'<div class="facts">{"".join(facts)}</div>'
    play = a.get("play") or {}
    stats = (a.get("play_stats") or {}) if a.get("show_stats", True) else {}
    facts = []
    if a["status"] == "live":
        if a.get("install_count"):
            facts.append(count_fact(int(a["install_count"]), ("installs", "lượt cài")))
        if a.get("installs"):
            facts.append(f'<div class="fact"><strong>{esc(a["installs"])}</strong><span>{t(("on Google Play", "trên Google Play"))}</span></div>')
    else:
        if play.get("track") in TRACK_LABEL:
            facts.append(f'<div class="fact"><strong class="fact-sm">{t(TRACK_LABEL[play["track"]])}</strong><span>{t(("on Google Play", "trên Google Play"))}</span></div>')
        if stats.get("active_installs"):
            facts.append(count_fact(int(stats["active_installs"]), ("testers' devices", "máy đang thử nghiệm")))
    if stats.get("subscribers"):
        facts.append(count_fact(int(stats["subscribers"]), ("subscribers", "người đăng ký")))
    if play.get("version"):
        facts.append(f'<div class="fact"><strong class="fact-sm">{esc(play["version"])}</strong><span>{t(("version", "phiên bản"))}</span></div>')
    if not facts:
        return ""
    facts.append(f'<div class="fact"><strong class="fact-sm">{t(a["category"])}</strong><span>{t(("category", "danh mục"))}</span></div>')
    return f'<div class="facts">{"".join(facts)}</div>'


def play_button(app, big: bool = False) -> str:
    cls = "btn btn-dark" + (" btn-lg" if big else "")
    if is_chrome(app) and app.get("store_url"):
        return (f'<a class="{cls}" href="{esc(app["store_url"])}" target="_blank" rel="noopener">{CHROME_SVG}'
                f'{t(("Add to Chrome", "Thêm vào Chrome"))}</a>')
    if is_chrome(app):
        return f'<span class="btn btn-soft{" btn-lg" if big else ""}" aria-disabled="true">{t(("Coming soon", "Sắp ra mắt"))}</span>'
    if is_win(app) and app.get("store_url"):
        return (f'<a class="{cls}" href="{esc(app["store_url"])}" target="_blank" rel="noopener">{MS_SVG}'
                f'{t(("Get it from Microsoft Store", "Tải từ Microsoft Store"))}</a>')
    if is_win(app):
        return f'<span class="btn btn-soft{" btn-lg" if big else ""}" aria-disabled="true">{t(("Coming soon", "Sắp ra mắt"))}</span>'
    if app["status"] == "live":
        return (f'<a class="{cls}" href="{play_url(app)}" target="_blank" rel="noopener">{PLAY_SVG}'
                f'{t(("Get it on Google Play", "Tải trên Google Play"))}</a>')
    return f'<span class="btn btn-soft{" btn-lg" if big else ""}" aria-disabled="true">{t(("Coming soon", "Sắp ra mắt"))}</span>'


def status_pill(app) -> str:
    if is_chrome(app):
        return '<span class="pill">Chrome</span>'
    if is_win(app):
        return f'<span class="pill">{esc(app.get("requires") or "Windows 10/11")}</span>'
    if app["status"] == "live":
        return f'<span class="pill pill-live">{t(("On Google Play", "Đã lên Google Play"))}</span>'
    label = TRACK_LABEL.get((app.get("play") or {}).get("track"), ("In testing", "Đang thử nghiệm"))
    return f'<span class="pill pill-test">{t(label)}</span>'


def asset_version(rel: str) -> str:
    """Short content hash, so browsers fetch the new file as soon as it changes (Pages caches for 10 min)."""
    import hashlib
    data = (ROOT / rel).read_bytes().replace(bytes([13, 10]), bytes([10]))  # CRLF -> LF: same hash on Windows and CI
    return hashlib.sha1(data).hexdigest()[:8]


def page(title: str, desc: str, body: str, path: str, image: str = "/assets/img/og.png",
         head: str = "", scripts: str = "", bare: bool = False, langs=("en", "vi")) -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{SITE}{path}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{SITE}{path}">
<meta property="og:image" content="{SITE}{image}">
<meta name="theme-color" content="#f4f6fb">
<link rel="icon" href="/assets/img/favicon.png" type="image/png" sizes="96x96">
<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400..800;1,600..800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/site.css?v={asset_version("assets/css/site.css")}">
{head}<script>(function(){{var d=document.documentElement,a='{" ".join(langs)}'.split(' ');d.classList.add('js');try{{var l=new URLSearchParams(location.search).get('lang')||localStorage.getItem('lang')||(navigator.language||'').toLowerCase().slice(0,2);d.lang=a.indexOf(l)<0?'en':l}}catch(e){{}}}})();</script>
</head>
<body>
{"" if bare else nav()}
{body}
{"" if bare else footer()}
<script src="/assets/js/site.js?v={asset_version("assets/js/site.js")}" defer></script>
{scripts}{BEACON}
</body>
</html>
"""


def nav() -> str:
    return f"""<header class="nav"><div class="progress" aria-hidden="true"></div>
  <div class="container nav-in">
    <a class="logo" href="/" aria-label="{BRAND} home"><img class="logo-mark" src="/assets/img/logo.png" alt="" width="34" height="34"><span class="logo-word">{BRAND}</span></a>
    <nav class="nav-links" aria-label="Main">
      <a href="/#apps">{t(("Apps", "Ứng dụng"))}</a>
      <a href="/#about">{t(("About", "Giới thiệu"))}</a>
      <a href="/#contact">{t(("Contact", "Liên hệ"))}</a>
    </nav>
    <div class="lang" role="group" aria-label="Language">
      <button type="button" data-set="vi" aria-label="Tiếng Việt">{FLAG_VN}<span>VN</span></button><button type="button" data-set="en" aria-label="English">{FLAG_EN}<span>EN</span></button>
    </div>
  </div>
</header>"""


def footer() -> str:
    links = []
    for a in APPS:
        if has_legal(a, "privacy"):
            links.append(f'<a href="/apps/{a["slug"]}/privacy/">{esc(a["short"])}</a>')
    return f"""<footer class="footer">
  <div class="container footer-in">
    <div>
      <a class="logo" href="/"><img class="logo-mark" src="/assets/img/logo.png" alt="" width="34" height="34"><span class="logo-word">{BRAND}</span></a>
      <p class="muted">{t(("Independent mobile apps for people everywhere.", "Ứng dụng di động độc lập cho mọi người, ở mọi nơi."))}</p>
    </div>
    <div>
      <h3>{t(("Privacy policies", "Chính sách quyền riêng tư"))}</h3>
      <div class="footer-links">{''.join(links)}</div>
    </div>
    <div>
      <h3>{t(("Contact", "Liên hệ"))}</h3>
      <div class="footer-links"><a href="mailto:{EMAIL}">{EMAIL}</a><a href="{DEV_URL}" target="_blank" rel="noopener">{t(("TXC Labs on Google Play", "TXC Labs trên Google Play"))}</a></div>
    </div>
  </div>
  <div class="container footer-base muted">&copy; {YEAR} {BRAND}. {t(("All rights reserved.", "Bảo lưu mọi quyền."))}</div>
</footer>"""


# Home page languages. en/vi come from the call, the others from content/i18n/home.json (keyed by the English text).
# Every other page is English/Vietnamese only.
HOME_LANGS = [("en", "English"), ("vi", "Tiếng Việt"), ("es", "Español"), ("pt", "Português"), ("id", "Bahasa Indonesia"),
              ("hi", "हिन्दी"), ("ja", "日本語"), ("ko", "한국어"), ("zh", "简体中文")]
HOME_FLAGS = {
    'es': '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect x="0" y="0" width="30" height="20" fill="#aa151b"/><rect x="0" y="5" width="30" height="10" fill="#f1bf00"/></svg>',
    'pt': '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect x="0" y="0" width="30" height="20" fill="#009b3a"/><path d="M15 2.500 27 10 15 17.500 3 10z" fill="#fedf00"/><circle cx="15" cy="10" r="4.200" fill="#002776"/></svg>',
    'id': '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect x="0" y="0" width="30" height="10" fill="#ce1126"/><rect x="0" y="10" width="30" height="10" fill="#fff"/></svg>',
    'hi': '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect x="0" y="0" width="30" height="6.67" fill="#ff9933"/><rect x="0" y="6.67" width="30" height="6.66" fill="#fff"/><rect x="0" y="13.33" width="30" height="6.67" fill="#138808"/><circle cx="15" cy="10" r="2.6" fill="none" stroke="#000080" stroke-width=".7"/><circle cx="15" cy="10" r=".6" fill="#000080"/></svg>',
    'ja': '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect x="0" y="0" width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="6" fill="#bc002d"/></svg>',
    'ko': '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect x="0" y="0" width="30" height="20" fill="#fff"/><g transform="rotate(33.7 15 10)"><circle cx="15" cy="10" r="5" fill="#0047a0"/><path d="M10 10a5 5 0 0 1 10 0z" fill="#cd2e3a"/><circle cx="12.5" cy="10" r="2.5" fill="#cd2e3a"/><circle cx="17.5" cy="10" r="2.5" fill="#0047a0"/></g><path d="M4 6l4-3M5 7.5l4-3M22 15.5l4-3M23 17l4-3M22 4.500l4 3M23 3l4 3M4 14l4 3M5 12.500l4 3" stroke="#000" stroke-width=".9"/></svg>',
    'zh': '<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><rect x="0" y="0" width="30" height="20" fill="#de2910"/><path transform="translate(5 5) scale(0.3)" d="M0-10 2.35-3.09 9.51-3.09 3.58 1.18 5.88 8.09 0 3.82-5.88 8.09-3.58 1.18-9.51-3.09-2.35-3.09z" fill="#ffde00"/><path transform="translate(10 2) scale(0.1)" d="M0-10 2.35-3.09 9.51-3.09 3.58 1.18 5.88 8.09 0 3.82-5.88 8.09-3.58 1.18-9.51-3.09-2.35-3.09z" fill="#ffde00"/><path transform="translate(12 4) scale(0.1)" d="M0-10 2.35-3.09 9.51-3.09 3.58 1.18 5.88 8.09 0 3.82-5.88 8.09-3.58 1.18-9.51-3.09-2.35-3.09z" fill="#ffde00"/><path transform="translate(12 7) scale(0.1)" d="M0-10 2.35-3.09 9.51-3.09 3.58 1.18 5.88 8.09 0 3.82-5.88 8.09-3.58 1.18-9.51-3.09-2.35-3.09z" fill="#ffde00"/><path transform="translate(10 9) scale(0.1)" d="M0-10 2.35-3.09 9.51-3.09 3.58 1.18 5.88 8.09 0 3.82-5.88 8.09-3.58 1.18-9.51-3.09-2.35-3.09z" fill="#ffde00"/></svg>',
}


def th(pair, n=None) -> str:
    """t() for the home page: one span per language."""
    import json
    en, vi = pair
    other = json.loads((ROOT / "content" / "i18n" / "home.json").read_text(encoding="utf-8"))[en]
    out = ""
    for (code, _), text in zip(HOME_LANGS, [en, vi, *other]):
        if n is not None:
            text = text.replace("{n}", str(n))
        out += f'<span data-lang="{code}">{esc(text)}</span>'
    return out


def lang_menu() -> str:
    flags = {"en": FLAG_EN, "vi": FLAG_VN, **HOME_FLAGS}
    current = "".join(f'<span data-lang="{c}">{flags[c]}{name}</span>' for c, name in HOME_LANGS)
    items = "".join(f'<li><button type="button" data-set="{c}" lang="{c}">{flags[c]}{name}</button></li>' for c, name in HOME_LANGS)
    return f'<details class="lm"><summary aria-label="Language">{current}</summary><ul>{items}</ul></details>'


# Home page (approved mockup: docs/product/features/home-lusion). The coffee section shows up only once there is
# somewhere to pay: assets/img/vietqr.png (bank QR) and/or PAYPAL_URL.
PAYPAL_URL = "https://paypal.me/tangxuanchien"
VIETQR = "/assets/img/vietqr.png"
PLAT_ICON = {
    "android": '<svg class="pi" viewBox="0 0 24 24" aria-hidden="true"><path fill="#3ddc84" d="M5.5 9h13v8.2c0 .7-.6 1.3-1.3 1.3H16v3a1.4 1.4 0 0 1-2.8 0v-3h-2.4v3a1.4 1.4 0 0 1-2.8 0v-3H6.8c-.7 0-1.3-.6-1.3-1.3V9zm-2.1 0c.8 0 1.4.6 1.4 1.4v5a1.4 1.4 0 0 1-2.8 0v-5C2 9.6 2.6 9 3.4 9zm17.2 0c.8 0 1.4.6 1.4 1.4v5a1.4 1.4 0 0 1-2.8 0v-5c0-.8.6-1.4 1.4-1.4zM15.4 3l1.2-1.7a.4.4 0 0 0-.7-.4l-1.3 1.9a7 7 0 0 0-5.2 0L8.1.9a.4.4 0 0 0-.7.4L8.6 3a6 6 0 0 0-3.1 5.1h13A6 6 0 0 0 15.4 3zM9 6a.8.8 0 1 1 0-1.6A.8.8 0 0 1 9 6zm6 0a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6z"/></svg>',
    "windows": '<svg class="pi" viewBox="0 0 24 24" aria-hidden="true"><path fill="#00a4ef" d="M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM12.5 12.5H22V22h-9.5z"/></svg>',
    "chrome": '<svg class="pi" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fbbc04"/><path fill="#ea4335" d="M12 1a11 11 0 0 1 9.5 5.5H12a5.5 5.5 0 0 0-5.2 3.7L2.5 6.5A11 11 0 0 1 12 1z"/><path fill="#34a853" d="M2.5 6.5l4.7 8.2A5.5 5.5 0 0 0 13 17.4L9.5 22.7A11 11 0 0 1 2.5 6.500z"/><circle cx="12" cy="12" r="5" fill="#fff"/><circle cx="12" cy="12" r="4" fill="#4285f4"/></svg>',
}
DOWN_SVG = '<svg class="pi" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>'
PLAT_NAME = {"android": "Android", "windows": "Windows", "chrome": "Chrome"}


def plat(a) -> str:
    return "windows" if is_win(a) else "chrome" if is_chrome(a) else "android"


def home_card(a) -> str:
    art = banner(a)
    media = (f'<img class="lu-ban" src="{art}" alt="" loading="lazy" width="1024" height="500">' if art
             else f'<span class="lu-noban"><img src="{a["icon"]}" alt="" loading="lazy"></span>')
    n = int(a.get("install_count") or 0)
    badge = ""
    if is_android(a) and a["status"] != "live":
        badge = f'<span class="lu-n wait">{th(("In testing", "Đang thử"))}</span>'
    elif not is_android(a) and not a.get("store_url"):
        badge = f'<span class="lu-n wait">{th(("Coming soon", "Sắp ra mắt"))}</span>'
    elif n:
        badge = f'<span class="lu-n">{DOWN_SVG}{fmt_count(n)} <span class="sr">{th(("installs", "lượt cài"))}</span></span>'
    return (f'<li class="rv" data-p="{plat(a)}"><a href="/apps/{a["slug"]}/"><span class="lu-media">{media}</span>'
            f'<span class="lu-line"><img src="{a["icon"]}" alt="" width="44" height="44" loading="lazy">'
            f'<strong>{esc(a["short"])}</strong><span title="{PLAT_NAME[plat(a)]}">{PLAT_ICON[plat(a)]}</span>{badge}</span></a></li>')


# Coffee supporters shown on the home page, newest first. Only add a name the sender asked to show:
# [{"name": "Minh", "cups": 3, "message": "..."}]  in content/supporters.json
CUPS = (1, 3, 5)  # one cup = 1 USD
CUP_SVG = (
    '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="#ffc439"/>'
    '<path d="M17 28h25v11a10 10 0 0 1-10 10h-5a10 10 0 0 1-10-10z" fill="#fff" stroke="#171a2b" stroke-width="3" stroke-linejoin="round"/>'
    '<path d="M42 31h3a6 6 0 0 1 0 12h-4M24 13c-3 4 3 5 0 9M34 13c-3 4 3 5 0 9" fill="none" stroke="#171a2b" stroke-width="3" stroke-linecap="round"/></svg>')


def supporters() -> str:
    import json
    f = ROOT / "content" / "supporters.json"
    people = json.loads(f.read_text(encoding="utf-8")) if f.exists() else []
    if not people:
        return f'<p class="lu-first">{th(("Be the first one.", "Hãy là người đầu tiên."))}</p>'
    rows = ""
    for p in people:
        n = int(p.get("cups") or 1)
        msg = f'<p>{esc(p["message"])}</p>' if p.get("message") else ""
        rows += (f'<li><i>{esc(p["name"][:1].upper())}</i><div><b>{esc(p["name"])}</b> '
                 f'{th(("bought {n} cups" if n > 1 else "bought {n} cup", "mời {n} ly"), n=n)}{msg}</div></li>')
    return f"<ul>{rows}</ul>"


def home_coffee() -> str:
    qr, paypal = exists(VIETQR), PAYPAL_URL
    if not (qr or paypal):
        return ""
    cards = ""
    if paypal:
        def cup_label(n):
            return th(("{n} cups" if n > 1 else "{n} cup", "{n} ly"), n=n)

        chips = "".join(f'<button type="button" data-v="{n}" aria-pressed="{"true" if n == CUPS[0] else "false"}">'
                        f'☕ {cup_label(n)}<em>${n}</em></button>' for n in CUPS)
        buttons = "".join(
            f'<a class="cf-pay" data-v="{n}" href="{esc(paypal)}/{n}USD" target="_blank" rel="noopener"{"" if n == CUPS[0] else " hidden"}>'
            f'{th(("Send ${n} with PayPal", "Mời {n} ly (${n}) qua PayPal"), n=n)}</a>' for n in CUPS)
        cards += (f'<div class="cf"><div class="cf-head">{CUP_SVG}<div><h3>{th(("Support TXC Labs", "Ủng hộ TXC Labs"))}</h3>'
                  f'<p>{th(("Sent through PayPal", "Gửi qua PayPal"))}</p></div></div>'
                  f'<div class="cf-amt" role="group" aria-label="Cups">{chips}</div>{buttons}</div>')
    if qr:
        cards += (f'<div class="cf cf-bank"><h3>{th(("Bank transfer (Vietnam)", "Chuyển khoản (Việt Nam)"))}</h3>'
                  f'<img class="lu-qr" src="{VIETQR}?v={asset_version(VIETQR.lstrip("/"))}" alt="VietQR" width="220" height="220" loading="lazy">'
                  f'<small>{th(("Scan with your banking app", "Quét bằng app ngân hàng"))}</small></div>')
    hint = th(("Want your name here? Add it with a message to your payment, or email us.",
              "Muốn hiện tên? Ghi tên và lời nhắn khi gửi tiền, hoặc email cho chúng tôi."))
    return (f'<section class="lu-coffee rv" id="coffee"><h2>{th(("Buy us a coffee", "Mời chúng tôi ly cà phê"))}</h2>'
            f'<p>{th(("Enjoying an app? Help us keep building.", "Thích app nào đó? Tiếp sức để chúng tôi làm tiếp."))}</p>'
            f'<div class="lu-ways">{cards}</div>'
            f'<div class="cf sp"><h3>{th(("Coffee supporters", "Người đã mời cà phê"))}</h3>{supporters()}<small>{hint}</small></div></section>')


def home() -> str:
    import json
    live = sorted((a for a in APPS if is_android(a) and a["status"] == "live"), key=lambda a: -int(a.get("install_count") or 0))
    rest = [a for a in APPS if is_android(a) and a["status"] != "live"]
    others = [a for a in APPS if is_win(a)] + [a for a in APPS if is_chrome(a)]
    apps = live + rest + others
    installs = sum(int(a.get("install_count") or 0) for a in live + others)
    blocks = json.dumps([{"name": a["short"], "img": a["icon"], "url": f"/apps/{a['slug']}/"} for a in apps],
                        ensure_ascii=False).replace("<", "\\u003c")
    flat = "".join(f'<a href="/apps/{a["slug"]}/"><img src="{a["icon"]}" alt="{esc(a["short"])}" loading="lazy"></a>' for a in apps)
    plats = [p for p in PLAT_NAME if any(plat(a) == p for a in apps)]
    chips = "".join(f'<span class="p">{PLAT_ICON[p]}{PLAT_NAME[p]}</span>' for p in plats)
    filters = (f'<button type="button" class="lu-pill" data-f="all" aria-pressed="true">{th(("All", "Tất cả"))}</button>'
               + "".join(f'<button type="button" class="lu-pill" data-f="{p}" aria-pressed="false">{PLAT_ICON[p]}{PLAT_NAME[p]}</button>' for p in plats))
    facts = [(len(apps), ("apps and games", "ứng dụng và game")), (len(live), ("on Google Play", "đang trên Google Play"))]
    if installs:
        facts.append((installs, ("installs", "lượt cài")))
    facts = "".join(f'<span><b data-count="{n}">{fmt_count(n)}</b>{th(label)}</span>' for n, label in facts)
    big = next((a for a in live if banner(a)), None)
    big_html = (f'<a class="lu-big rv" href="/apps/{big["slug"]}/"><img class="zoom" src="{banner(big)}" alt="" width="1024" height="500">'
                f'<span>{esc(big["short"])}</span></a>') if big else ""
    privacy = "".join(f'<a href="/apps/{a["slug"]}/privacy/">{esc(a["short"])}</a>' for a in APPS if has_legal(a, "privacy"))
    plus = "<i>+</i>"
    lang = lang_menu()
    body = f"""<div class="lu-bar" aria-hidden="true"></div>
<div class="lu">
<header class="lu-head">
  <a class="lu-logo" href="/"><img src="/assets/img/logo.png" alt="" width="34" height="34">{BRAND}</a>
  <p class="lu-tag">{th(("Official home of TXC Labs apps.", "Trang chính thức của TXC Labs."))}</p>
  <div class="lu-pills">{lang}<a class="lu-pill dark" href="#contact">{th(("Contact", "Liên hệ"))}</a><a class="lu-pill" href="#apps">{th(("Apps", "Ứng dụng"))}</a></div>
</header>
<main>
<div class="lu-stage">
  <canvas aria-hidden="true"></canvas>
  <div class="lu-flat">{flat}</div>
  <div class="lu-tip"><span class="m">{th(("Move to push the blocks, click one to open the app", "Di chuột để đẩy khối, bấm vào khối để mở app"))}</span><span class="tp">{th(("Tap to push the blocks, tap one to open the app", "Chạm để đẩy khối, chạm vào khối để mở app"))}</span></div>
</div>
<div class="lu-marks">{plus}{plus}<span>{th(("Scroll to explore", "Cuộn để xem"))}</span>{plus}{plus}</div>
<section class="lu-state rv" id="about">
  <h1><span class="l1">{th(("One place for", "Một nơi cho"))}</span> <em>{th(("everything we make", "mọi thứ chúng tôi làm"))}</em></h1>
  <div class="lu-two"><div>
    <div class="lu-plats">{chips}</div>
    <p>{th(("Independent studio: apps, games and extensions.", "Studio độc lập: ứng dụng, game và tiện ích."))}</p>
    <div class="lu-facts">{facts}</div>
  </div></div>
</section>
{big_html}
<div class="lu-work rv" id="apps">
  <h2>{th(("Our apps", "Ứng dụng"))}</h2>
  <div class="lu-filter" role="group" aria-label="Filter apps">{filters}</div>
</div>
<ul class="lu-grid">{"".join(home_card(a) for a in apps)}</ul>
{home_coffee()}
<section class="lu-cta rv" id="contact">
  <p>{th(("Bugs, ideas or questions about your data", "Báo lỗi, góp ý hoặc hỏi về dữ liệu của bạn"))}</p>
  <h2>{th(("Write to us", "Viết cho chúng tôi"))}</h2>
  <a class="lu-pill dark" href="mailto:{EMAIL}">{MAIL}{th(("Send an email", "Gửi email"))}</a>
</section>
</main>
<footer class="lu-foot">
  <div><h3>{BRAND}</h3><a href="{DEV_URL}" target="_blank" rel="noopener">{th(("TXC Labs on Google Play", "TXC Labs trên Google Play"))}</a><p>&copy; {YEAR} {BRAND}</p></div>
  <div><h3>{th(("Contact", "Liên hệ"))}</h3><a href="mailto:{EMAIL}">{EMAIL}</a></div>
  <div><h3>{th(("Privacy policies", "Chính sách quyền riêng tư"))}</h3><div class="lu-legal">{privacy}</div></div>
</footer>
</div>
<script type="application/json" id="lu-data">{blocks}</script>"""
    return page(f"{BRAND} — Apps, games and extensions",
                f"Official home of {BRAND} apps for Android, Windows and Chrome: {', '.join(a['short'] for a in apps)}.",
                body, "/", bare=True, langs=[c for c, _ in HOME_LANGS],
                head=f'<link rel="stylesheet" href="/assets/css/home.css?v={asset_version("assets/css/home.css")}">\n',
                scripts=(f'<script src="/assets/js/home.js?v={asset_version("assets/js/home.js")}" defer></script>\n'
                         f'<script type="module" src="/assets/js/hero3d.js?v={asset_version("assets/js/hero3d.js")}"></script>\n'))


def app_page(a) -> str:
    gallery = ""
    strip = shots_strip(a)
    if strip:
        gallery = f'<section class="section container sec-tight"><h2 class="h-sm">{t(("Screenshots", "Ảnh màn hình"))}</h2>{strip}</section>'
    b = banner(a)
    cover = f'<div class="app-banner rv"><img class="zoom" src="{b}" alt="{esc(a["short"])} feature graphic" width="1024" height="500"></div>' if b else ""
    about = f'<p class="about">{t(a["about"])}</p>' if a.get("about") else ""
    note = f'<p class="muted small note">{t(a["note"])}</p>' if a.get("note") else ""
    feats = "".join(f"<li>{t(f)}</li>" for f in a["features"])
    legal = []
    if has_legal(a, "privacy"):
        legal.append(f'<a class="legal-link" href="/apps/{a["slug"]}/privacy/">{t(("Privacy Policy", "Chính sách quyền riêng tư"))} {ARROW}</a>')
    if has_legal(a, "terms"):
        legal.append(f'<a class="legal-link" href="/apps/{a["slug"]}/terms/">{t(("Terms of Use", "Điều khoản sử dụng"))} {ARROW}</a>')
    if legal:
        legal_html = "".join(legal)
    elif a["status"] == "live":
        # live app without a policy: never promise "before release"; check_legal.py reports it as an error
        legal_html = f'<p class="muted"><a href="mailto:{EMAIL}?subject={esc(a["short"])}%20privacy">{t(("Privacy questions: email us", "Câu hỏi về quyền riêng tư: gửi email cho chúng tôi"))}</a></p>'
    else:
        legal_html = f'<p class="muted">{t(("Policies will be published before release.", "Chính sách sẽ được đăng trước khi phát hành."))}</p>'
    pkg = f'<p class="muted small">Package: <code>{esc(a["package"])}</code></p>' if a.get("package") else ""
    body = f"""<main>
<section class="container app-hero">
  <a class="crumb" href="/#apps">← {t(("All apps", "Tất cả ứng dụng"))}</a>
  {cover}
  <div class="app-hero-in">
    <img class="app-icon app-icon-lg" src="{a["icon"]}" alt="{esc(a["short"])} icon" width="144" height="144">
    <div>
      <div class="card-top"><span class="chip">{t(a["category"])}</span>{status_pill(a)}</div>
      <h1 class="h-app">{esc(a["name"])}</h1>
      <p class="lead">{t(a["tagline"])}</p>
      {app_facts(a)}
      <div class="hero-cta">{play_button(a, big=True)}<a class="link link-underline" href="mailto:{EMAIL}?subject={esc(a["short"])}">{t(("Send feedback", "Gửi góp ý"))} {ARROW}</a></div>
    </div>
  </div>
</section>
{gallery}
<section class="section container two-col">
  <div class="card rv"><h2 class="h-sm">{t(("About this app", "Về ứng dụng"))}</h2>{about}<ul class="ticks">{feats}</ul>{note}</div>
  <div class="card rv"><h2 class="h-sm">{t(("Legal & support", "Pháp lý & hỗ trợ"))}</h2>{legal_html}<a class="legal-link" href="mailto:{EMAIL}">{t(("Contact support", "Liên hệ hỗ trợ"))} {ARROW}</a>{pkg}</div>
</section>
</main>"""
    return page(f"{a['name']} — {BRAND}", a["tagline"][0], body, f"/apps/{a['slug']}/",
                image=(a["icon"].rsplit("/", 1)[0] + "/icon-128.png") if exists(a["icon"].rsplit("/", 1)[0] + "/icon-128.png") else a["icon"])


def legal_page(a, kind: str) -> str:
    content = legal_text(a, kind)
    label = ("Privacy Policy", "Chính sách quyền riêng tư") if kind == "privacy" else ("Terms of Use", "Điều khoản sử dụng")
    # bilingual fragments (data-lang sections) are switched by CSS; single-language text declares its own lang
    lang = "" if 'data-lang="' in content else f' lang="{esc((a.get("legal_lang") or {}).get(kind) or "en")}"'
    body = f"""<main class="container legal-wrap">
  <a class="crumb" href="/apps/{a["slug"]}/">← {esc(a["short"])}</a>
  <article class="legal card"{lang}>
{content}
  </article>
</main>"""
    return page(f"{label[0]} — {a['name']}", f"{label[0]} for the {a['name']} Android app.", body,
                f"/apps/{a['slug']}/{kind}/")


def not_found() -> str:
    body = f"""<main class="container nf">
  <h1><em>404</em></h1>
  <p class="lead">{t(("This page doesn't exist.", "Trang này không tồn tại."))}</p>
  <a class="btn btn-dark btn-lg" href="/">{t(("Back home", "Về trang chủ"))}</a>
</main>"""
    return page(f"Not found — {BRAND}", "Page not found.", body, "/404.html")


def write(rel: str, text: str) -> None:
    p = ROOT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8", newline="\n")
    print("wrote", rel)


def main() -> None:
    write("index.html", home())
    write("404.html", not_found())
    urls = ["/"]
    for a in APPS:
        write(f"apps/{a['slug']}/index.html", app_page(a))
        urls.append(f"/apps/{a['slug']}/")
        for kind in ("privacy", "terms"):
            if has_legal(a, kind):
                write(f"apps/{a['slug']}/{kind}/index.html", legal_page(a, kind))
                urls.append(f"/apps/{a['slug']}/{kind}/")
    import json
    # names and icons /monet shows for the apps AdMob returns; /monet itself is hand-written and not in the sitemap
    write("monet/apps.json", json.dumps({a["package"]: {"short": a["short"], "icon": a["icon"]} for a in APPS if a.get("package")},
                                        ensure_ascii=False, indent=2) + chr(10))
    write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "".join(f"  <url><loc>{SITE}{u}</loc></url>\n" for u in urls) + "</urlset>\n")


if __name__ == "__main__":
    main()
