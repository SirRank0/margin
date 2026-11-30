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

Rank slices writes the chosen window to src/data/data-window.ts as soon as it
is resolved. Ability orders reuse that file so both snapshots share one
window.

API reads go through request_json, which retries 429, 5xx, and timeouts at
most three times, with exponential backoff starting at 30 seconds, and
honors a Retry-After header when one is present.

resolve() probes hero-stats at most three times and keeps the highest
median. A low median only falls back to the last 30 days when the patch
is still too new for 2,400 games to have piled up (using a conservative
2,000 games per hero per day). If the patch is old enough that the sample
should already be large, or a saved window for the same patch already had
a much larger sample, the probe is treated as partial: keep the patch
window, or the saved window, and do not silently switch to 30 days.
"""

from __future__ import annotations

import json
import re
import socket
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

# Verified from the Steam announcement above. Used when detection fails
# or the feed has not yet caught up to this patch.
FALLBACK_AT = datetime(2026, 11, 26, 17, 21, 48, tzinfo=timezone.utc)
FALLBACK_LABEL = "Since the November 26, 2026 patch"
ENOUGH = 2400
MIN_BALANCE_CHARS = 2000
# A median this small after a successful-looking response is treated as a
# broken or partial hero-stats result, not a real "not enough games yet."
SUSPICIOUS_MEDIAN = 10
# Conservative scale used to tell "the patch is too new" from "this probe
# is a partial result." Observed medians are much higher (~14,000–50,000
# games per hero per day); this floor is meant to stay well below that.
GAMES_PER_HERO_PER_DAY = 2000
PROBE_ATTEMPTS = 3
HTTP_ATTEMPTS = 3
BACKOFF_START = 30
MAX_RETRY_AFTER = 180
USER_AGENT = "margin/0.1"
WINDOW_PATH = Path(__file__).resolve().parents[1] / "src" / "data" / "data-window.ts"
WINDOW_HEADER = (
    "/** Match window shared by the comp rates, lanes, and ability orders. */\n"
)
SITE_TZ = ZoneInfo("America/Chicago")

RETRYABLE_STATUS = {429, 500, 502, 503, 504}


def _retry_after_seconds(exc, fallback):
    headers = getattr(exc, "headers", None)
    if headers is not None:
        value = headers.get("Retry-After")
        if value:
            try:
                return min(max(int(str(value).strip()), 0), MAX_RETRY_AFTER)
            except ValueError:
                pass
    return fallback


def _is_retryable(exc):
    if isinstance(exc, urllib.error.HTTPError):
        return exc.code in RETRYABLE_STATUS
    return isinstance(exc, (TimeoutError, socket.timeout, urllib.error.URLError))


def request_json(url, timeout=90, attempts=HTTP_ATTEMPTS, sleep=time.sleep):
    """GET JSON, retrying 429, 5xx, and timeouts a few times, politely."""
    last = None
    for attempt in range(max(1, attempts)):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.load(resp)
        except Exception as exc:
            last = exc
            if not _is_retryable(exc) or attempt >= attempts - 1:
                raise
            wait = _retry_after_seconds(exc, BACKOFF_START * (2 ** attempt))
            print(
                f"patch_window: request failed ({exc}); retrying in {wait}s",
                file=sys.stderr,
            )
            sleep(wait)
    raise last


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


def write_window(info, path=WINDOW_PATH):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        WINDOW_HEADER + f"export const dataWindow = {json.dumps(info, indent=2)} as const;\n"
    )
    return path


def read_window(path=WINDOW_PATH):
    text = path.read_text()
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end < start:
        raise ValueError(f"{path} has no JSON object")
    info = json.loads(text[start : end + 1])
    if not isinstance(info, dict) or "since" not in info or "switched" not in info:
        raise ValueError(f"{path} is missing since/switched")
    return info


def params_from_info(info):
    if not info.get("switched"):
        return {}
    published = datetime.fromisoformat(info["since"].replace("Z", "+00:00"))
    if published.tzinfo is None:
        published = published.replace(tzinfo=timezone.utc)
    return {"min_unix_timestamp": int(published.timestamp())}


def load_or_resolve(get, path=WINDOW_PATH):
    """Reuse a window already written by rank slices, or resolve a new one."""
    try:
        info = read_window(path)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"patch_window: could not reuse {path} ({exc}); resolving", file=sys.stderr)
        return resolve(get)
    print(
        f"patch_window: reusing {info.get('label')} median {info.get('medianMatches')}",
        flush=True,
    )
    return params_from_info(info), info


def _playable_ids(heroes):
    return {
        hero["id"]
        for hero in heroes
        if hero.get("id", 0) < 500
        and not hero.get("disabled")
        and (hero.get("items") or {}).get("signature1")
    }


def _counts_and_median(rows, playable):
    if not isinstance(rows, list):
        raise TypeError(f"hero-stats expected a list, got {type(rows).__name__}")
    counts = sorted(
        row["matches"]
        for row in rows
        if isinstance(row, dict)
        and row.get("hero_id") in playable
        and row.get("matches", 0) > 0
    )
    median = counts[len(counts) // 2] if counts else 0
    return counts, median


def _since_text(patch_at):
    return patch_at.strftime("%Y-%m-%dT%H:%M:%SZ")


def _try_saved(path=WINDOW_PATH):
    try:
        return read_window(path)
    except (OSError, ValueError, json.JSONDecodeError):
        return None


def _expected_median(patch_at, now):
    days = max(0.0, (now - patch_at).total_seconds() / 86400.0)
    return GAMES_PER_HERO_PER_DAY * days


def _looks_partial(counts, median, playable, patch_at, saved, now):
    if 0 < median <= SUSPICIOUS_MEDIAN:
        return f"median {median} is too small to be a real sample"
    if len(playable) >= 12 and counts and len(counts) < len(playable) // 3:
        return f"only {len(counts)} of {len(playable)} heroes had games"
    if saved and saved.get("since") == _since_text(patch_at) and saved.get("switched"):
        saved_median = int(saved.get("medianMatches") or 0)
        if saved_median >= ENOUGH and median < saved_median / 2:
            return f"median {median} is far below the saved {saved_median} for this patch"
    expected = _expected_median(patch_at, now)
    if expected >= ENOUGH and median < ENOUGH:
        return (
            f"median {median} is far below the ~{int(expected)} games expected "
            f"this long after the patch"
        )
    return None


def _info_for(patch_at, patch_label, median, switched=None):
    if switched is None:
        switched = median >= ENOUGH
    info = {
        "since": _since_text(patch_at),
        "label": patch_label if switched else "Last 30 days",
        "switched": switched,
        "medianMatches": median,
        "enough": ENOUGH,
    }
    params = {"min_unix_timestamp": int(patch_at.timestamp())} if switched else {}
    return params, info


def _keep_patch_window(median, patch_at, saved, now):
    if saved and saved.get("since") == _since_text(patch_at) and saved.get("switched"):
        return True
    return _expected_median(patch_at, now) >= ENOUGH and median < ENOUGH


def _reuse_saved_or_raise(patch_at, last_error, path=WINDOW_PATH):
    saved = _try_saved(path)
    if saved and saved.get("since") == _since_text(patch_at) and saved.get("switched"):
        print(
            f"patch_window: hero-stats looked broken ({last_error}); "
            f"keeping saved {saved.get('label')} median {saved.get('medianMatches')}",
            file=sys.stderr,
        )
        return params_from_info(saved), saved
    raise RuntimeError(
        f"hero-stats looked broken ({last_error}); not falling back to the last 30 days"
    )


def _call_get(get, path, params=None, attempts=1):
    try:
        return get(path, params, attempts=attempts)
    except TypeError:
        return get(path, params)


def resolve(get, sleep=time.sleep, path=WINDOW_PATH, now=None):
    now = now or datetime.now(timezone.utc)
    patch_at, patch_label = detect(get)
    patch_unix = int(patch_at.timestamp())
    heroes = get("/v1/assets/heroes")
    playable = _playable_ids(heroes)
    saved = _try_saved(path)
    best_counts, best_median = None, None
    last_error = None
    for attempt in range(PROBE_ATTEMPTS):
        try:
            rows = _call_get(
                get,
                "/v1/analytics/hero-stats",
                {"min_unix_timestamp": patch_unix},
                attempts=1,
            )
            counts, median = _counts_and_median(rows, playable)
        except Exception as exc:
            last_error = str(exc)
            if attempt < PROBE_ATTEMPTS - 1:
                wait = BACKOFF_START * (2 ** attempt)
                print(
                    f"patch_window: hero-stats attempt {attempt + 1} failed ({last_error}); "
                    f"retrying in {wait}s",
                    file=sys.stderr,
                )
                sleep(wait)
            continue
        if best_median is None or median > best_median:
            best_counts, best_median = counts, median
        problem = _looks_partial(best_counts, best_median, playable, patch_at, saved, now)
        if problem is None:
            return _info_for(patch_at, patch_label, best_median)
        last_error = problem
        if attempt < PROBE_ATTEMPTS - 1:
            wait = BACKOFF_START * (2 ** attempt)
            print(
                f"patch_window: hero-stats attempt {attempt + 1} looked partial ({problem}); "
                f"retrying in {wait}s",
                file=sys.stderr,
            )
            sleep(wait)
    if best_median is None:
        return _reuse_saved_or_raise(patch_at, last_error, path=path)
    if _keep_patch_window(best_median, patch_at, saved, now):
        if saved and saved.get("since") == _since_text(patch_at) and saved.get("switched"):
            print(
                f"patch_window: probe median {best_median} looked partial ({last_error}); "
                f"keeping saved {saved.get('label')} median {saved.get('medianMatches')}",
                file=sys.stderr,
            )
            return params_from_info(saved), saved
        print(
            f"patch_window: probe median {best_median} looked partial ({last_error}); "
            f"keeping the {patch_label} window",
            file=sys.stderr,
        )
        return _info_for(patch_at, patch_label, best_median, switched=True)
    return _info_for(patch_at, patch_label, best_median)
