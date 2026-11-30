"""Unit tests for patch_window detection. Run with: python3 -m unittest scripts/test_patch_window.py"""

from __future__ import annotations

import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))

import patch_window
from patch_window import (
    ENOUGH,
    FALLBACK_AT,
    FALLBACK_LABEL,
    detect,
    latest_balance_patch,
    load_or_resolve,
    params_from_info,
    read_window,
    resolve,
    write_window,
)


def steam(title, pub_date, content, source="steam"):
    return {
        "source": source,
        "title": title,
        "pub_date": pub_date,
        "content": content,
    }


def notes(chars: int, prefix="- Hero change: ") -> str:
    # Changelog-style body of roughly `chars` plain-text characters.
    line = prefix + "x" * 40 + "\n"
    body = line * (max(chars, len(line)) // len(line) + 1)
    return f"<div>{body}</div>"


NOV26 = steam(
    " Minor Update - 11-26-2026",
    "2026-11-26T17:21:48Z",
    notes(27000),
)
NOV27 = steam(
    " Minor Update - 11-27-2026",
    "2026-11-28T02:33:46Z",
    notes(644, prefix="- Baba: Threadsap cooldown reduced. "),
)
NOV4 = steam(
    " Minor Update - 11-04-2026",
    "2026-11-05T05:02:30Z",
    notes(2485),
)
HALLOWEEN = steam(
    "Halloween 2026 + Gameplay Update",
    "2026-10-30T20:51:49Z",
    notes(21000),
)
SEASON2 = steam(
    "Ranked - Beta Season 2",
    "2026-11-05T19:58:14Z",
    notes(4385),
)
MATCHMAKING = steam(
    "Matchmaking Update",
    "2026-07-30T19:14:37Z",
    notes(9875),
)
FORUM = steam(
    "11-26-2026 Update",
    "2026-11-27T00:00:00Z",
    notes(8000),
    source="forum",
)


class LatestBalancePatchTest(unittest.TestCase):
    def test_picks_nov_26_over_later_hotfix_and_earlier_medium_patch(self):
        published, label = latest_balance_patch(
            [NOV27, NOV26, SEASON2, NOV4, HALLOWEEN, MATCHMAKING, FORUM]
        )
        self.assertEqual(published, datetime(2026, 11, 26, 17, 21, 48, tzinfo=timezone.utc))
        self.assertEqual(label, "Since the November 26, 2026 patch")

    def test_picks_a_later_big_patch(self):
        future = steam("Minor Update - 12-10-2026", "2026-12-10T18:00:00Z", notes(9000))
        published, label = latest_balance_patch([future, NOV27, NOV26])
        self.assertEqual(published, datetime(2026, 12, 10, 18, 0, 0, tzinfo=timezone.utc))
        self.assertEqual(label, "Since the December 10, 2026 patch")

    def test_uses_fallback_when_only_hotfixes_are_newer(self):
        published, label = latest_balance_patch([NOV27, NOV4])
        self.assertEqual(published, FALLBACK_AT)
        self.assertEqual(label, FALLBACK_LABEL)

    def test_uses_fallback_on_empty_feed(self):
        published, label = latest_balance_patch([])
        self.assertEqual(published, FALLBACK_AT)
        self.assertEqual(label, FALLBACK_LABEL)

    def test_label_uses_title_date_not_utc_date(self):
        # Published 12:02am EST on Nov 5, but titled November 4.
        published, label = latest_balance_patch(
            [NOV4],
            fallback_at=datetime(2026, 10, 1, tzinfo=timezone.utc),
            fallback_label="unused",
        )
        self.assertEqual(published, datetime(2026, 11, 5, 5, 2, 30, tzinfo=timezone.utc))
        self.assertEqual(label, "Since the November 4, 2026 patch")

    def test_label_without_title_date_uses_chicago_time(self):
        published, label = latest_balance_patch(
            [HALLOWEEN],
            fallback_at=datetime(2026, 10, 1, tzinfo=timezone.utc),
            fallback_label="unused",
        )
        self.assertEqual(published, datetime(2026, 10, 30, 20, 51, 49, tzinfo=timezone.utc))
        self.assertEqual(label, "Since the October 30, 2026 patch")

    def test_ignores_forum_posts_even_when_long(self):
        # A long forum thread dated after Nov 26 must not start a new window.
        published, label = latest_balance_patch([FORUM])
        self.assertEqual(published, FALLBACK_AT)
        self.assertEqual(label, FALLBACK_LABEL)


class DetectAndResolveTest(unittest.TestCase):
    def test_detect_falls_back_when_get_raises(self):
        def boom(_path, _params=None):
            raise TimeoutError("feed down")

        published, label = detect(boom)
        self.assertEqual(published, FALLBACK_AT)
        self.assertEqual(label, FALLBACK_LABEL)

    def test_detect_falls_back_when_payload_is_not_a_list(self):
        published, label = detect(lambda *_a, **_k: {"error": "nope"})
        self.assertEqual(published, FALLBACK_AT)
        self.assertEqual(label, FALLBACK_LABEL)

    def test_resolve_switches_when_median_is_high_enough(self):
        heroes = [
            {"id": 1, "disabled": False, "items": {"signature1": "a"}},
            {"id": 2, "disabled": False, "items": {"signature1": "b"}},
            {"id": 3, "disabled": False, "items": {"signature1": "c"}},
        ]
        rows = [
            {"hero_id": 1, "matches": 50000},
            {"hero_id": 2, "matches": 40000},
            {"hero_id": 3, "matches": 30000},
        ]

        def get(path, params=None):
            if path == "/v2/patches":
                return [NOV27, NOV26, NOV4]
            if path == "/v1/assets/heroes":
                return heroes
            if path == "/v1/analytics/hero-stats":
                self.assertEqual(params, {"min_unix_timestamp": int(FALLBACK_AT.timestamp())})
                return rows
            self.fail(f"unexpected path {path}")

        params, info = resolve(get)
        self.assertEqual(params, {"min_unix_timestamp": int(FALLBACK_AT.timestamp())})
        self.assertEqual(info["since"], "2026-11-26T17:21:48Z")
        self.assertEqual(info["label"], FALLBACK_LABEL)
        self.assertTrue(info["switched"])
        self.assertEqual(info["medianMatches"], 40000)
        self.assertEqual(info["enough"], ENOUGH)

    def test_resolve_keeps_last_30_days_when_sample_is_thin(self):
        heroes = [{"id": 1, "disabled": False, "items": {"signature1": "a"}}]
        rows = [{"hero_id": 1, "matches": 100}]

        def get(path, params=None):
            if path == "/v2/patches":
                return [NOV26]
            if path == "/v1/assets/heroes":
                return heroes
            if path == "/v1/analytics/hero-stats":
                return rows
            self.fail(f"unexpected path {path}")

        params, info = resolve(get)
        self.assertEqual(params, {})
        self.assertEqual(info["label"], "Last 30 days")
        self.assertFalse(info["switched"])
        self.assertEqual(info["medianMatches"], 100)
        self.assertEqual(info["since"], "2026-11-26T17:21:48Z")


    def test_resolve_retries_suspicious_median_then_succeeds(self):
        heroes = [
            {"id": 1, "disabled": False, "items": {"signature1": "a"}},
            {"id": 2, "disabled": False, "items": {"signature1": "b"}},
            {"id": 3, "disabled": False, "items": {"signature1": "c"}},
        ]
        good = [
            {"hero_id": 1, "matches": 50000},
            {"hero_id": 2, "matches": 40000},
            {"hero_id": 3, "matches": 30000},
        ]
        calls = {"stats": 0}
        waits = []

        def get(path, params=None):
            if path == "/v2/patches":
                return [NOV26]
            if path == "/v1/assets/heroes":
                return heroes
            if path == "/v1/analytics/hero-stats":
                calls["stats"] += 1
                if calls["stats"] < 3:
                    return [{"hero_id": 1, "matches": 1}, {"hero_id": 2, "matches": 1}]
                return good
            self.fail(f"unexpected path {path}")

        params, info = resolve(get, sleep=waits.append)
        self.assertEqual(calls["stats"], 3)
        self.assertEqual(waits, [2, 8])
        self.assertTrue(info["switched"])
        self.assertEqual(info["medianMatches"], 40000)
        self.assertEqual(params, {"min_unix_timestamp": int(FALLBACK_AT.timestamp())})

    def test_resolve_does_not_treat_a_real_thin_sample_as_broken(self):
        heroes = [
            {"id": 1, "disabled": False, "items": {"signature1": "a"}},
            {"id": 2, "disabled": False, "items": {"signature1": "b"}},
            {"id": 3, "disabled": False, "items": {"signature1": "c"}},
        ]
        rows = [
            {"hero_id": 1, "matches": 200},
            {"hero_id": 2, "matches": 100},
            {"hero_id": 3, "matches": 80},
        ]

        def get(path, params=None):
            if path == "/v2/patches":
                return [NOV26]
            if path == "/v1/assets/heroes":
                return heroes
            if path == "/v1/analytics/hero-stats":
                return rows
            self.fail(f"unexpected path {path}")

        params, info = resolve(get, sleep=lambda _s: self.fail("should not retry"))
        self.assertEqual(params, {})
        self.assertEqual(info["label"], "Last 30 days")
        self.assertEqual(info["medianMatches"], 100)

    def test_resolve_reuses_saved_window_for_the_same_patch_when_stats_stay_broken(self):
        heroes = [
            {"id": 1, "disabled": False, "items": {"signature1": "a"}},
            {"id": 2, "disabled": False, "items": {"signature1": "b"}},
            {"id": 3, "disabled": False, "items": {"signature1": "c"}},
        ]
        saved = {
            "since": "2026-11-26T17:21:48Z",
            "label": FALLBACK_LABEL,
            "switched": True,
            "medianMatches": 182585,
            "enough": ENOUGH,
        }

        def get(path, params=None):
            if path == "/v2/patches":
                return [NOV26]
            if path == "/v1/assets/heroes":
                return heroes
            if path == "/v1/analytics/hero-stats":
                return [{"hero_id": 1, "matches": 1}]
            self.fail(f"unexpected path {path}")

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "data-window.ts"
            write_window(saved, path)
            params, info = resolve(get, sleep=lambda _s: None, path=path)
        self.assertEqual(info["medianMatches"], 182585)
        self.assertTrue(info["switched"])
        self.assertEqual(params, {"min_unix_timestamp": int(FALLBACK_AT.timestamp())})

    def test_resolve_raises_when_stats_stay_broken_and_saved_window_is_a_different_patch(self):
        heroes = [{"id": 1, "disabled": False, "items": {"signature1": "a"}}]
        saved = {
            "since": "2026-11-05T05:02:00Z",
            "label": "Since the November 4, 2026 patch",
            "switched": True,
            "medianMatches": 352013,
            "enough": ENOUGH,
        }

        def get(path, params=None):
            if path == "/v2/patches":
                return [NOV26]
            if path == "/v1/assets/heroes":
                return heroes
            if path == "/v1/analytics/hero-stats":
                raise TimeoutError("503 Service Unavailable")
            self.fail(f"unexpected path {path}")

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "data-window.ts"
            write_window(saved, path)
            with self.assertRaisesRegex(RuntimeError, "not falling back to the last 30 days"):
                resolve(get, sleep=lambda _s: None, path=path)


class WindowFileTest(unittest.TestCase):
    def test_write_and_read_round_trip(self):
        info = {
            "since": "2026-11-26T17:21:48Z",
            "label": FALLBACK_LABEL,
            "switched": True,
            "medianMatches": 182585,
            "enough": ENOUGH,
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "data-window.ts"
            write_window(info, path)
            text = path.read_text()
            self.assertIn("export const dataWindow", text)
            self.assertEqual(read_window(path), info)
            self.assertEqual(
                params_from_info(info),
                {"min_unix_timestamp": int(FALLBACK_AT.timestamp())},
            )

    def test_load_or_resolve_reuses_the_written_window_without_calling_the_api(self):
        info = {
            "since": "2026-11-26T17:21:48Z",
            "label": FALLBACK_LABEL,
            "switched": True,
            "medianMatches": 182585,
            "enough": ENOUGH,
        }

        def boom(*_a, **_k):
            self.fail("should not resolve when a window file exists")

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "data-window.ts"
            write_window(info, path)
            params, loaded = load_or_resolve(boom, path=path)
        self.assertEqual(loaded, info)
        self.assertEqual(params, {"min_unix_timestamp": int(FALLBACK_AT.timestamp())})

    def test_load_or_resolve_resolves_when_the_file_is_missing(self):
        heroes = [
            {"id": 1, "disabled": False, "items": {"signature1": "a"}},
            {"id": 2, "disabled": False, "items": {"signature1": "b"}},
            {"id": 3, "disabled": False, "items": {"signature1": "c"}},
        ]
        rows = [
            {"hero_id": 1, "matches": 50000},
            {"hero_id": 2, "matches": 40000},
            {"hero_id": 3, "matches": 30000},
        ]

        def get(path, params=None):
            if path == "/v2/patches":
                return [NOV26]
            if path == "/v1/assets/heroes":
                return heroes
            if path == "/v1/analytics/hero-stats":
                return rows
            self.fail(f"unexpected path {path}")

        with tempfile.TemporaryDirectory() as tmp:
            params, info = load_or_resolve(get, path=Path(tmp) / "missing.ts")
        self.assertTrue(info["switched"])
        self.assertEqual(info["medianMatches"], 40000)
        self.assertEqual(params, {"min_unix_timestamp": int(FALLBACK_AT.timestamp())})


if __name__ == "__main__":
    unittest.main()
