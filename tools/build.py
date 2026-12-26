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
        facts = [f'<div class="fact"><strong class="fact-sm">Chrome Web Store</strong><span>{t(("store", "cửa hàng"))}</span></div>']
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
         head: str = "", scripts: str = "") -> str:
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
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400..800;1,600..800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/site.css?v={asset_version("assets/css/site.css")}">
{head}<script>(function(){{document.documentElement.classList.add('js');try{{var l=new URLSearchParams(location.search).get('lang')||localStorage.getItem('lang');if(!l)l=(navigator.language||'').toLowerCase().indexOf('vi')===0?'vi':'en';document.documentElement.lang=l}}catch(e){{}}}})();</script>
</head>
<body>
{nav()}
{body}
{footer()}
<script src="/assets/js/site.js?v={asset_version("assets/js/site.js")}" defer></script>
{scripts}</body>
</html>
"""


def nav() -> str:
    return f"""<header class="nav"><div class="progress" aria-hidden="true"></div>
  <div class="container nav-in">
    <a class="logo" href="/" aria-label="{BRAND} home"><span class="logo-mark">tx</span><span class="logo-word">{BRAND}</span></a>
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
      <a class="logo" href="/"><span class="logo-mark">tx</span><span class="logo-word">{BRAND}</span></a>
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


def cat_slug(name: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def status_tag(a) -> str:
    if is_chrome(a):
        if a.get("store_url"):
            return f'<span class="hm-tag hm-ok">{t(("On Chrome Web Store", "Trên Chrome Web Store"))}</span>'
        return f'<span class="hm-tag hm-wait">{t(("Coming soon", "Sắp ra mắt"))}</span>'
    if is_win(a):
        if a.get("store_url"):
            return f'<span class="hm-tag hm-ok">{t(("On Microsoft Store", "Trên Microsoft Store"))}</span>'
        return f'<span class="hm-tag hm-wait">{t(("Coming soon", "Sắp ra mắt"))}</span>'
    if a["status"] == "live":
        return f'<span class="hm-tag hm-ok">{t(("On Google Play", "Đã lên Google Play"))}</span>'
    return f'<span class="hm-tag hm-wait">{t(("In testing", "Đang thử nghiệm"))}</span>'


def home_item(a, big: bool = False) -> str:
    """One app on the home page: a banner card when big, else a compact row."""
    n = int(a.get("install_count") or 0)
    tags = status_tag(a) + ('<span class="hm-tag">Windows</span>' if is_win(a) else '<span class="hm-tag">Chrome</span>' if is_chrome(a) else "") + f'<span class="hm-tag">{t(a["category"])}</span>'
    if a["status"] == "live" and n:
        tags += f'<span class="hm-tag">{fmt_count(n)} {t(("installs", "lượt cài"))}</span>'
    text = (f'<div class="hm-txt"><h3>{esc(a["short"])}</h3><div class="hm-desc">{t(a["tagline"])}</div>'
            f'<div class="hm-tags">{tags}</div></div>')
    art = banner(a) if big else ""
    if art:
        inner = (f'<div class="hm-art"><img src="{art}" alt="" loading="lazy" width="1024" height="500"></div>'
                 f'<div class="hm-foot"><img class="hm-icon" src="{a["icon"]}" alt="" width="64" height="64" loading="lazy">{text}</div>')
    else:
        inner = f'<img class="hm-icon" src="{a["icon"]}" alt="" width="72" height="72" loading="lazy">{text}'
    get = ""
    if is_win(a) and a.get("store_url"):
        get = (f'<a class="hm-get" href="{esc(a["store_url"])}" target="_blank" rel="noopener" '
               f'aria-label="Get {esc(a["short"])} on Microsoft Store">{MS_SVG}</a>')
    elif is_chrome(a) and a.get("store_url"):
        get = (f'<a class="hm-get" href="{esc(a["store_url"])}" target="_blank" rel="noopener" '
               f'aria-label="Add {esc(a["short"])} to Chrome">{CHROME_SVG}</a>')
    elif a["status"] == "live" and is_android(a):
        get = (f'<a class="hm-get" href="{play_url(a)}" target="_blank" rel="noopener" '
               f'aria-label="Get {esc(a["short"])} on Google Play">{PLAY_SVG}</a>')
    return (f'<li class="hm-item{" hm-big" if art else ""}" data-st="{"windows" if is_win(a) else "chrome" if is_chrome(a) else "live" if a["status"] == "live" else "testing"}" '
            f'data-cat="{cat_slug(a["category"][0])}"><a class="hm-main" href="/apps/{a["slug"]}/">{inner}</a>{get}</li>')


def home() -> str:
    android = [a for a in APPS if is_android(a)]
    windows = [a for a in APPS if is_win(a)]
    chrome = [a for a in APPS if is_chrome(a)]
    live = sorted((a for a in android if a["status"] == "live"), key=lambda a: -int(a.get("install_count") or 0))
    rest = [a for a in android if a["status"] != "live"]
    featured, more = live[:4], live[4:] + rest
    total_installs = sum(int(a.get("install_count") or 0) for a in live)

    # Icons around the title; on wide screens with a mouse hero3d.js turns them into 3D blocks.
    spots = [(4, 18), (13, 52), (3, 76), (18, 8), (82, 10), (90, 44), (79, 70), (93, 80)]
    floats = "".join(
        f'<span class="hm-fl" style="left:{x}%;top:{y}%;--z:{i % 3 + 1}"><img src="{a["icon"]}" alt="" style="--d:{i * -0.9:.1f}s"></span>'
        for i, (a, (x, y)) in enumerate(zip(live + rest, spots))
    )
    facts = [f'<span>{len(APPS)} {t(("apps and games", "ứng dụng và game"))}</span>',
             f'<span>{len(live)} {t(("on Google Play", "đã lên Google Play"))}</span>']
    if total_installs:
        facts.append(f'<span>{fmt_count(total_installs)} {t(("installs", "lượt cài"))}</span>')
    # "App" is the fallback for apps without a category, so it gets no filter.
    cats = sorted({a["category"] for a in android if a["category"][0] != "App"})
    filters = [("all", ("All", "Tất cả")), ("live", ("On Google Play", "Đã lên Google Play")),
               ("testing", ("In testing", "Đang thử nghiệm"))] + [(cat_slug(c[0]), c) for c in cats]
    chips = "".join(
        f'<button type="button" class="hm-chip" data-f="{key}" aria-pressed="{"true" if key == "all" else "false"}">{t(label)}</button>'
        for key, label in filters
    )

    def block(key: str, title, apps, big: bool = False) -> str:
        if not apps:
            return ""
        items = "".join(home_item(a, big) for a in apps)
        cls = ' class="hm-featured"' if big else ""
        return f'<section id="hm-{key}"{cls}><h2>{t(title)}</h2><ul class="hm-list">{items}</ul></section>'

    values = "".join(
        f'<div><h3>{t(title)}</h3><p class="muted">{t(text)}</p></div>'
        for title, text in [
            (("Privacy first", "Quyền riêng tư trước tiên"), ("Your photos and progress stay on your device.", "Ảnh và tiến độ của bạn nằm trên máy bạn.")),
            (("Works offline", "Chạy được offline"), ("Wherever we can, apps run fully on-device.", "Khi có thể, app chạy hoàn toàn trên máy.")),
            (("Small & polished", "Nhỏ gọn & chỉn chu"), ("Fewer features, done well.", "Ít tính năng nhưng làm kỹ.")),
        ]
    )
    body = f"""<main class="hm">
<section class="hm-hero">
  <div class="hm-float" aria-hidden="true">{floats}</div>
  <div class="hm-intro">
    <h1>{t(("Small apps,", "Ứng dụng nhỏ,"))} <em>{t(("made with care", "làm bằng tâm huyết"))}</em></h1>
    <p class="hm-lead">{t(("TXC Labs is an independent studio building camera, creative and game apps for users around the world.", "TXC Labs là studio độc lập làm ứng dụng camera, sáng tạo và game cho người dùng trên toàn thế giới."))}</p>
    <p class="hm-facts">{"".join(facts)}</p>
    <div class="hm-chips" role="group" aria-label="Filter apps">{chips}</div>
  </div>
</section>
<div class="hm-wrap" id="apps">
{block("feat", ("Featured", "Nổi bật"), featured, big=True)}
{block("more", ("More apps", "Ứng dụng khác"), more, big=True)}
{block("win", ("Windows apps", "Ứng dụng Windows"), windows)}
{block("chr", ("Chrome extensions", "Tiện ích Chrome"), chrome)}
<section id="hm-res" aria-live="polite" hidden><h2></h2><ul class="hm-list"></ul></section>
<section class="hm-vals" id="about">{values}</section>
<section class="hm-cta" id="contact"><h2>{t(("Let's talk", "Hãy trò chuyện"))}</h2><a class="btn btn-dark btn-lg" href="mailto:{EMAIL}">{MAIL}{t(("Email us", "Gửi email"))}</a></section>
</div>
</main>"""
    return page(f"{BRAND} — Independent mobile apps",
                f"{BRAND} builds camera, creative and game apps for Android: {', '.join(a['short'] for a in live or APPS)}.",
                body, "/",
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
