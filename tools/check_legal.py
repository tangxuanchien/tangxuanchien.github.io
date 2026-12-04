"""Check that legal pages match the SDKs declared in content/legal/sdks.json.

Usage (repo root):  python -I tools/check_legal.py
Exit 0 when every check passes; otherwise prints one "slug: reason" per error and exits 1.
No network and no access to the app repos. Update sdks.json by hand when an app changes SDKs.
"""
from __future__ import annotations

import html
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import build  # noqa: E402  (main() is guarded, import writes nothing)

ROOT = build.ROOT

KEYWORDS = {
    "admob": r"AdMob",
    "ump": r"User Messaging Platform|UMP",
    "billing": r"Google Play Billing|Play Billing",
    "analytics": r"Analytics",
    "crashlytics": r"Crashlytics",
    "remote_config": r"Remote Config",
    "camera": r"camera",
    "microphone": r"microphone|micr[oô]|âm thanh",
    "overlay": r"over other apps|SYSTEM_ALERT_WINDOW",
    "accessibility": r"Accessibility",
}

# forbidden phrase -> SDK that makes the phrase false (admob implies internet)
FORBIDDEN = [
    (r"no analytics", "analytics"),
    (r"do not use analytics", "analytics"),
    (r"không dùng (SDK|công cụ) phân tích", "analytics"),
    (r"does not request internet", "admob"),
    (r"works entirely offline", "admob"),
    (r"hoạt động hoàn toàn offline", "admob"),
]


def sections(text: str) -> list[str]:
    parts = re.findall(r'<section data-lang="[a-z]+">(.*?)</section>', text, re.S)
    return parts or [text]


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    errors: list[str] = []
    sdks = json.loads((ROOT / "content" / "legal" / "sdks.json").read_text(encoding="utf-8"))
    slugs = {a["slug"] for a in build.APPS}
    for s in sorted(set(sdks) - slugs):
        errors.append(f"{s}: có trong sdks.json nhưng không có content/apps/{s}.json")
    for s in sorted(slugs - set(sdks)):
        errors.append(f"{s}: app không ẩn nhưng thiếu trong sdks.json")
    built = (ROOT / "apps").is_dir()
    for a in build.APPS:
        slug, declared = a["slug"], sdks.get(a["slug"], [])
        priv = html.unescape(build.legal_text(a, "privacy"))  # some files use numeric entities
        if a["status"] in ("live", "testing") and not priv:
            errors.append(f"{slug}: thiếu privacy")
        if "billing" in declared and not build.has_legal(a, "terms"):
            errors.append(f"{slug}: có billing nhưng thiếu terms")
        if priv:
            if a["short"].lower() not in re.sub(r"<[^>]+>", " ", priv).lower():
                errors.append(f"{slug}: privacy không chứa tên '{a['short']}'")
            parts = sections(priv)
            for i, part in enumerate(parts):
                lang = "" if len(parts) == 1 else f" [{'en' if i == 0 else 'vi'}]"
                for sdk in declared:
                    pat = re.escape(sdk[4:]) if sdk.startswith("cdn:") else KEYWORDS.get(sdk)
                    if pat and not re.search(pat, part, re.I):
                        errors.append(f"{slug}: privacy{lang} thiếu từ khoá cho '{sdk}'")
            for pat, need in FORBIDDEN:
                if need in declared and re.search(pat, priv, re.I):
                    errors.append(f"{slug}: privacy chứa câu cấm /{pat}/ trong khi app có '{need}'")
        if built:
            if priv and not (ROOT / "apps" / slug / "privacy" / "index.html").is_file():
                errors.append(f"{slug}: chưa sinh apps/{slug}/privacy/index.html")
            pg = ROOT / "apps" / slug / "index.html"
            if pg.is_file():
                h = pg.read_text(encoding="utf-8")
                if priv and f'href="/apps/{slug}/privacy/"' not in h:
                    errors.append(f"{slug}: trang app thiếu link privacy")
                if a["status"] == "live" and "Policies will be published" in h:
                    errors.append(f"{slug}: app live còn dòng 'Policies will be published'")
    for e in errors:
        print(e)
    print(f"{len(errors)} lỗi" if errors else "OK")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
