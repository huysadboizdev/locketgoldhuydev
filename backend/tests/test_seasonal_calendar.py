"""Calendar fixtures use Vietnam (UTC+7), never a Chinese lunar calendar.

References: https://www.aamlich.com/ngay-le/tet-nguyen-dan/
https://govietnam.travel/events/le-hoi-tet-trung-thu/
https://amlich.org/dem-nguoc-tet (Vietnam/China day differences).
"""
from datetime import datetime
import os
import unittest

os.environ["PYTHON_DOTENV_DISABLED"] = "1"

from locket import seasonal


class SeasonalCalendarTests(unittest.TestCase):
    def resolve(self, stamp, patch=None):
        config = seasonal.validate_config(patch or {})
        return seasonal.resolve(config, datetime.fromisoformat(stamp))

    def test_known_vietnam_tet_dates_including_timezone_difference(self):
        fixtures = {2007: "2007-02-17", 2023: "2023-01-22", 2024: "2024-02-10",
                    2025: "2025-01-29", 2026: "2026-02-17", 2027: "2027-02-06",
                    2028: "2028-01-26", 2029: "2029-02-13", 2030: "2030-02-02",
                    2031: "2031-01-23", 2032: "2032-02-11", 2033: "2033-01-31",
                    2034: "2034-02-19", 2035: "2035-02-08"}
        for year, expected in fixtures.items():
            with self.subTest(year=year):
                self.assertEqual(seasonal.lunar_to_solar(1, 1, year).isoformat(), expected)

    def test_mid_autumn_regular_month_in_leap_years(self):
        fixtures = {2023: "2023-09-29", 2024: "2024-09-17", 2025: "2025-10-06",
                    2026: "2026-09-25", 2027: "2027-09-15", 2028: "2028-10-03"}
        for year, expected in fixtures.items():
            with self.subTest(year=year):
                self.assertEqual(seasonal.lunar_to_solar(15, 8, year).isoformat(), expected)

    def test_christmas_boundaries_are_vietnam_midnight(self):
        self.assertIsNone(self.resolve("2026-11-30T16:59:59+00:00")["active_theme"])
        result = self.resolve("2026-11-30T17:00:00+00:00")
        self.assertEqual(result["active_theme"], "christmas")
        self.assertEqual(result["active_until"], "2026-12-27T00:00:00+07:00")
        self.assertEqual(result["next_transition_at"], result["active_until"])
        self.assertEqual(self.resolve("2026-12-26T23:59:59+07:00")["active_theme"], "christmas")
        self.assertIsNone(self.resolve("2026-12-27T00:00:00+07:00")["active_theme"])

    def test_resolver_rejects_ambiguous_naive_clock(self):
        with self.assertRaises(ValueError):
            seasonal.resolve(seasonal.default_config(), datetime(2026, 12, 1))

    def test_tet_includes_seventh_day_and_can_cross_solar_year(self):
        self.assertEqual(self.resolve("2031-01-09T00:00:00+07:00")["active_theme"], "tet")
        self.assertEqual(self.resolve("2031-01-29T23:59:59+07:00")["active_theme"], "tet")
        self.assertIsNone(self.resolve("2031-01-30T00:00:00+07:00")["active_theme"])
        result = self.resolve("2030-12-30T12:00:00+07:00", {
            "events": [{"id": "tet", "days_before": 30}]})
        self.assertEqual(result["active_theme"], "tet")

    def test_overlap_has_deterministic_priority_and_future_winner_transition(self):
        result = self.resolve("2026-10-20T12:00:00+07:00")
        self.assertEqual(result["active_theme"], "vietnam_women")
        self.assertEqual(result["next_transition_at"], "2026-10-22T00:00:00+07:00")
        self.assertEqual(self.resolve("2026-10-22T00:00:00+07:00")["active_theme"], "halloween")
        # A lower-priority event's start must not shorten the current winner.
        self.assertEqual(self.resolve("2026-10-19T00:00:00+07:00")["next_transition_at"],
                         "2026-10-22T00:00:00+07:00")
        equal = {"events": [{"id": "halloween", "priority": 90},
                            {"id": "vietnam_women", "priority": 90}]}
        self.assertEqual(self.resolve("2026-10-20T12:00:00+07:00", equal)["active_theme"], "vietnam_women")

    def test_manual_override_expires_into_auto_without_mutating_saved_mode(self):
        patch = {"mode": "manual", "manual_theme": "tet", "override_until": "2026-12-09T05:00:00Z"}
        result = self.resolve("2026-12-08T00:00:00+07:00", patch)
        self.assertEqual(result["active_theme"], "tet")
        self.assertEqual(result["active_until"], "2026-12-09T12:00:00+07:00")
        result = self.resolve("2026-12-09T12:00:00+07:00", patch)
        self.assertEqual(result["mode"], "manual")
        self.assertEqual(result["active_theme"], "christmas")

    def test_off_manual_permanent_and_disabled_events(self):
        result = self.resolve("2026-12-08T00:00:00+07:00", {"mode": "off"})
        self.assertIsNone(result["active_theme"])
        self.assertIsNone(result["next_transition_at"])
        result = self.resolve("2026-12-08T00:00:00+07:00", {"mode": "manual", "manual_theme": "tet"})
        self.assertEqual(result["active_theme"], "tet")
        self.assertIsNone(result["active_until"])
        self.assertIsNone(result["next_transition_at"])
        result = self.resolve("2026-12-08T00:00:00+07:00", {"events": [{"id": "christmas", "enabled": False}]})
        self.assertIsNone(result["active_theme"])
        self.assertEqual(result["upcoming"]["id"], "tet")
        self.assertEqual(result["timezone"], "Asia/Ho_Chi_Minh")

    def test_validation_is_strict_and_bounded_and_does_not_mutate_defaults(self):
        invalid = [{"mode": "x"}, {"effects": "snow"}, {"manual_theme": "unknown"},
                   {"override_until": "2026-12-09T00:00:00"}, {"override_until": True},
                   {"events": [{"id": "tet", "enabled": 1}]},
                   {"events": [{"id": "tet", "days_before": True}]},
                   {"events": [{"id": "tet", "days_after": 1.5}]},
                   {"events": [{"id": "tet", "days_before": -1}]},
                   {"events": [{"id": "tet", "days_before": 61}]},
                   {"events": [{"id": "tet", "priority": 1001}]},
                   {"events": [{"id": "tet", "greeting": "x" * 161}]},
                   {"events": [{"id": "tet", "greeting": 123}]},
                   {"events": [{"id": "tet", "anchor_at": "2027-01-01"}]},
                   {"events": [{"id": "unknown"}]},
                   {"events": [{"id": "tet"}, {"id": "tet"}]},
                   {"active_theme": "tet"}, {"events": {}}, [], None]
        for payload in invalid:
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                seasonal.validate_config(payload)
        config = seasonal.validate_config({"events": [{"id": "tet", "greeting": "test"}]})
        self.assertEqual(len(config["events"]), 7)
        self.assertNotEqual(seasonal.default_config()["events"][-1]["greeting"], "test")

    def test_upcoming_and_active_until_stop_at_preempting_event(self):
        patch = {"events": [{"id": "national_day", "days_after": 20, "priority": 10},
                            {"id": "mid_autumn", "priority": 20}]}
        result = self.resolve("2026-09-01T12:00:00+07:00", patch)
        self.assertEqual(result["active_until"], "2026-09-15T00:00:00+07:00")
        self.assertEqual(result["upcoming"]["id"], "mid_autumn")

    def test_occurrences_keep_expired_current_year_anchor_for_admin_drafts(self):
        config = seasonal.default_config()
        result = seasonal.resolve(config, datetime.fromisoformat("2026-10-22T00:00:00+07:00"))
        event = next(event for event in result["events"] if event["id"] == "vietnam_women")
        self.assertEqual(event["anchor_at"], "2027-10-20T00:00:00+07:00")
        self.assertEqual([item["anchor_at"][:4] for item in event["occurrences"]],
                         ["2025", "2026", "2027", "2028"])
        self.assertEqual(event["occurrences"][1], {
            "anchor_at": "2026-10-20T00:00:00+07:00",
            "start_at": "2026-10-14T00:00:00+07:00",
            "end_at": "2026-10-22T00:00:00+07:00",
        })
        self.assertNotIn("occurrences", config["events"][2])
        with self.assertRaises(ValueError):
            seasonal.validate_config({"events": [{"id": "vietnam_women", "occurrences": []}]})
