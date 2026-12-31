"""Pull public Chrome Web Store figures for every app with "platform": "chrome" and a "store_url".

Usage (from the repo root):  python tools/fetch_chrome.py && python tools/build.py

Saves "install_count" (the store's user count) and "version" into content/apps/<slug>.json. The store has no public API,
so this reads the listing page; it shows no count at all while an extension has no users yet. When the page cannot be
read or does not look like the listing, the old figures are kept.
"""
from __future__ import annotations

import html
import json
import pathlib
import re
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      "Accept-Language": "en"}


def parse(page: str) -> dict | None:
    """Listing HTML -> {"users": int or None, "version": str}, or None when it is not a listing."""
    body = re.sub(r"<(script|style)\b.*?</\1>", " ", page, flags=re.S)
    text = [x for x in (html.unescape(s).strip() for s in re.split(r"<[^>]+>", body)) if x]
    version = next((b for a, b in zip(text, text[1:]) if a == "Version" and re.fullmatch(r"\d+(\.\d+)*", b)), None)
    if not version:
        return None
    # the count sits in the header, before the Overview tab; similar items further down have their own
    head = " ".join(text[:text.index("Overview")] if "Overview" in text else [])
    # "187 users", and rounded from a thousand up: "1.5K users", "4M users"
    m = re.search(r"(?<![\d,.])(\d[\d,]*(?:\.\d+)?)([KMB]?)\+? users?\b", head)
    users = round(float(m.group(1).replace(",", "")) * {"": 1, "K": 1e3, "M": 1e6, "B": 1e9}[m.group(2)]) if m else None
    return {"users": users, "version": version}


def main() -> None:
    for path in sorted((ROOT / "content" / "apps").glob("*.json")):
        d = json.loads(path.read_text(encoding="utf-8"))
        if d.get("platform") != "chrome" or not d.get("store_url"):
            continue
        try:
            req = urllib.request.Request(d["store_url"] + "?hl=en", headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                found = parse(r.read().decode("utf-8"))
        except OSError as e:
            print(f"skip {path.stem}: {e}")
            continue
        if not found:
            print(f"skip {path.stem}: page not recognised")
            continue
        if found["users"] is not None:
            d["install_count"] = found["users"]
        d["version"] = found["version"]
        path.write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        print(f"ok   {path.stem}: {found['users']} users, {found['version']}")


if __name__ == "__main__":
    main()
