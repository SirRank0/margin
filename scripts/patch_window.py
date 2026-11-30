"""Choose the match window shared by the snapshots.

The window starts at the latest big balance patch when the median hero has
at least 2,400 games since then (a 50% record has a Wilson 95% half-width
of 2 percentage points at that count). Otherwise the API default, the last
30 days, is kept.

Each run looks up official Valve patch notes on the Deadlock API's
unified feed (`GET /v2/patches`, Steam news plus the forum changelog).
Steam posts titled as a gameplay or minor update, shop or map rework, or
a dated "Update" are candidates. Posts shorter than MIN_BALANCE_CHARS of
plain text are treated as hotfixes and do not start a new window (the
November 27, 2026 Baba/Apollo pass is about 650 characters; the
November 4, 2026 balance pass is about 2,500). Technical-only Steam
builds with no patch notes, such as build 6883 on November 28, 2026,
never appear in this feed and are ignored.

The label uses the date in the Steam title when there is one, so a post
titled "Minor Update - 11-04-2026" and published early on November 5 UTC
is still "November 4, 2026". Otherwise the publish time is shown in
America/Chicago.

If the feed cannot be read, or it has no later qualifying patch, the
window falls back to the November 26, 2026 patch, published at
2026-11-26 17:21:48 UTC per the Steam community announcement
"Minor Update - 11-26-2026"
(https://store.steampowered.com/news/app/1422450/view/680768104678032838).
"""

from __future__ import annotations

import re
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

# Verified from the Steam announcement above. Used when detection fails
# or the feed has not yet caught up to this patch.
FALLBACK_AT = datetime(2026, 11, 26, 17, 21, 48, tzinfo=timezone.utc)
FALLBACK_LABEL = "Since the November 26, 2026 patch"
ENOUGH = 2400
MIN_BALANCE_CHARS = 2000
SITE_TZ = ZoneInfo("America/Chicago")

_PATCH_TITLE = re.compile(
    r"(?i)(?:minor\s+update|gameplay\s+update|shop\s+rework\s+update|"
    r"map\s+rework\s+update|\d{1,2}-\d{1,2}-\d{4}\s+update)"
)
_TITLE_DATE = re.compile(r"(?<!\d)(\d{1,2})-(\d{1,2})-(\d{4})(?!\d)")
_MONTHS = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)


def _plain_text(html: str) -> str:
    text = re.sub(r"<[^>]+>", " ", html or "")
    return re.sub(r"\s+", " ", text).strip()


def _parse_pub_date(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _format_label(year: int, month: int, day: int) -> str:
    return f"Since the {_MONTHS[month - 1]} {day}, {year} patch"


def _label_for(title: str, published: datetime) -> str:
    match = _TITLE_DATE.search(title or "")
    if match:
        month, day, year = (int(part) for part in match.groups())
        if 1 <= month <= 12 and 1 <= day <= 31:
            return _format_label(year, month, day)
    local = published.astimezone(SITE_TZ)
    return _format_label(local.year, local.month, local.day)


def latest_balance_patch(items, fallback_at=FALLBACK_AT, fallback_label=FALLBACK_LABEL):
    """Return (published, label) for the newest qualifying Steam patch."""
    best_at = None
    best_label = None
    for item in items or []:
        if (item or {}).get("source") != "steam":
            continue
        title = (item.get("title") or "").strip()
        if not _PATCH_TITLE.search(title):
            continue
        text = _plain_text(item.get("content") or "")
        if len(text) < MIN_BALANCE_CHARS:
            continue
        published = _parse_pub_date(item.get("pub_date"))
        if published is None:
            continue
        if best_at is None or published > best_at:
            best_at = published
            best_label = _label_for(title, published)
    if best_at is None or best_at < fallback_at:
        return fallback_at, fallback_label
    return best_at, best_label


def detect(get):
    """Look up the latest big balance patch, or the hardcoded fallback."""
    try:
        items = get("/v2/patches")
        if not isinstance(items, list):
            raise TypeError(f"expected a list of patches, got {type(items).__name__}")
        return latest_balance_patch(items)
    except Exception as exc:
        print(
            f"patch_window: detection failed ({exc}); using fallback {FALLBACK_LABEL}",
            file=sys.stderr,
        )
        return FALLBACK_AT, FALLBACK_LABEL


def resolve(get):
    patch_at, patch_label = detect(get)
    patch_unix = int(patch_at.timestamp())
    heroes = get("/v1/assets/heroes")
    playable = {
        hero["id"]
        for hero in heroes
        if hero.get("id", 0) < 500
        and not hero.get("disabled")
        and (hero.get("items") or {}).get("signature1")
    }
    rows = get("/v1/analytics/hero-stats", {"min_unix_timestamp": patch_unix})
    counts = sorted(
        row["matches"] for row in rows if row["hero_id"] in playable and row["matches"] > 0
    )
    median = counts[len(counts) // 2] if counts else 0
    info = {
        "since": patch_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "label": patch_label if median >= ENOUGH else "Last 30 days",
        "switched": median >= ENOUGH,
        "medianMatches": median,
        "enough": ENOUGH,
    }
    params = {"min_unix_timestamp": patch_unix} if info["switched"] else {}
    return params, info
