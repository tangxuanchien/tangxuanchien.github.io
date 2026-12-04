"""Find apps of the TXC Labs developer account that the site doesn't list yet.

Usage (from the repo root):
    python tools/discover_apps.py                  # look in both sources below
    python tools/discover_apps.py com.example.app  # also add these packages by hand
Then: python tools/fetch_store.py ; python tools/fetch_play_api.py ; python tools/build.py

Sources:
  * the public developer page on Google Play (published apps);
  * with a service account and PLAY_REPORTS_BUCKET (see fetch_play_api.py): the packages that
    have install reports, which includes apps still in testing. An app only shows up there once
    Play has written a report for it, so add a brand-new one by passing its package name.
An app is added only if it is public under this developer, or has a release on some track.
It gets a minimal content/apps/<slug>.json; the fetch scripts fill in text and images.
To keep a discovered app off the site set "hidden": true in its file (don't delete the file,
or it will be added again).
"""
from __future__ import annotations

import json
import pathlib
import re
import sys
import unicodedata
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build import DEV_URL, ROOT  # noqa: E402
import fetch_play_api as api  # noqa: E402

DEV_ID = DEV_URL.split("id=")[-1]
CONTENT = ROOT / "content" / "apps"


def known() -> tuple[set[str], int]:
    """Packages already in content/apps (hidden ones included) and the highest order used."""
    packages, order = set(), 0
    for f in CONTENT.glob("*.json"):
        d = json.loads(f.read_text(encoding="utf-8"))
        packages.add(d.get("package"))
        order = max(order, int(d.get("order") or 0))
    return packages, order


def public_packages() -> set[str]:
    req = urllib.request.Request(DEV_URL + "&hl=en&gl=us", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        page = r.read().decode("utf-8", "replace")
    return set(re.findall(r"details\?id=([A-Za-z][\w.]+)", page))


def report_packages(s, bucket: str) -> set[str]:
    url = f"{api.GCS}/{bucket}/o?prefix=stats%2Finstalls%2Finstalls_&fields=items(name),nextPageToken"
    found, token = set(), None
    while True:
        page = api.get_json(s, url + (f"&pageToken={token}" if token else ""))
        for item in page.get("items") or []:
            m = re.search(r"installs_(.+?)_\d{6}_", item["name"])
            if m:
                found.add(m.group(1))
        token = page.get("nextPageToken")
        if not token:
            return found


def public_info(pkg: str) -> dict | None:
    """Store data if the app is public and belongs to this developer."""
    from google_play_scraper import app as play_app
    from google_play_scraper.exceptions import NotFoundError
    try:
        info = play_app(pkg, lang="en", country="us")
    except NotFoundError:
        return None
    mine = str(info.get("developerId") or "") in (DEV_ID, "TXC+Labs", "TXC Labs") or info.get("developer") == "TXC Labs"
    return info if mine else None


def testing_info(s, pkg: str) -> dict | None:
    """Title and release of an app that isn't public, through the Developer API."""
    r = s.post(f"{api.API}/{pkg}/edits", json={}, timeout=60)
    if r.status_code in (403, 404):
        return None
    r.raise_for_status()
    base = f"{api.API}/{pkg}/edits/{r.json()['id']}"
    try:
        if not api.best_release(api.get_json(s, f"{base}/tracks").get("tracks") or []):
            return None
        listings = api.get_json(s, f"{base}/listings").get("listings") or []
        en = api.pick_listing(listings, "en-US") or (listings[0] if listings else None)
        return {"title": en["title"]} if en and en.get("title") else None
    finally:
        s.delete(base, timeout=60)  # read-only


def slugify(text: str) -> str:
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-")


def add(pkg: str, title: str, order: int) -> str:
    short = re.split(r"\s*[:\-–|]\s+|:", title)[0].strip() or title
    slug = slugify(short) or slugify(pkg)
    if (CONTENT / f"{slug}.json").exists():
        slug = f"{slug}-{slugify(pkg.split('.')[-1])}"
    data = {"name": title, "short": short, "package": pkg, "status": "testing", "order": order}
    (CONTENT / f"{slug}.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return slug


def main(extra: list[str]) -> None:
    packages, order = known()
    candidates = set(extra)
    try:
        candidates |= public_packages()
    except OSError as e:
        print(f"WARN: could not read the developer page ({e})")
    s = None
    info = api.credentials_info()
    if info:
        s = api.session(info)
        if api.bucket_name():
            try:
                candidates |= report_packages(s, api.bucket_name())
            except Exception as e:  # noqa: BLE001 - discovery is best effort
                print(f"WARN: could not list the reports bucket ({e})")
    new = sorted(candidates - packages)
    if not new:
        print("no new apps")
    for pkg in new:
        try:
            found = public_info(pkg) or (testing_info(s, pkg) if s else None)
        except Exception as e:  # noqa: BLE001 - one app failing must not stop the others
            print(f"WARN {pkg}: {e}")
            continue
        if not found:
            print(f"skip {pkg}: not public under this developer and no release visible to the API")
            continue
        order += 10
        print(f"new  {add(pkg, found['title'], order)}: {pkg} ({found['title']})")


if __name__ == "__main__":
    main(sys.argv[1:])
