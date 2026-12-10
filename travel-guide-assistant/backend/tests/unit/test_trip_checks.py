import unittest
from datetime import date

from app.models.schemas import Itinerary
from app.services.trip_checks import check_trip
from app.services.trips import TripStore


def itinerary(date="2026-12-27", time="17:45", name="大阪城天守阁"):
    return Itinerary.model_validate({
        "destination": "大阪", "days": 1, "start_date": date,
        "adult_count": 2, "attraction_cap_jpy": 2000,
        "day_plans": [{"day": 1, "title": "大阪一日", "transport": "地铁",
                       "stops": [{"name": name, "visit_time": time, "category": "ticket"}]}],
    })


def review(plan):
    return check_trip(plan, today=date(2026, 11, 27))


class TripChecksTests(unittest.TestCase):
    def test_last_admission_and_group_ticket_budget(self):
        result = review(itinerary())
        self.assertEqual(result["known_ticket_total_jpy"], 2400)
        self.assertIn("ticket_budget_exceeded", {x["code"] for x in result["issues"]})
        self.assertIn("outside_admission", {x["code"] for x in result["issues"]})
        self.assertTrue(result["stops"][0]["source_url"].startswith("https://"))

    def test_annual_closure_and_missing_details(self):
        self.assertIn("closed", {x["code"] for x in review(itinerary("2026-12-28"))["issues"]})
        result = review(itinerary(name="未录入景点"))
        self.assertEqual(result["unchecked_ticket_stops"], 1)
        self.assertEqual(result["stops"][0]["status"], "unverified")
        self.assertNotIn("ticket_budget_exceeded", {x["code"] for x in result["issues"]})

    def test_stale_facts_are_not_counted(self):
        result = check_trip(itinerary(), today=date(2028, 1, 1))
        self.assertIsNone(result["known_ticket_total_jpy"])
        self.assertEqual(result["stops"][0]["status"], "unverified")
        self.assertIn("source_stale", {x["code"] for x in result["issues"]})

    def test_boundary_and_park_are_distinct(self):
        self.assertEqual(review(itinerary(time="17:30"))["stops"][0]["status"], "within_published_hours")
        self.assertEqual(review(itinerary(name="大阪城公园"))["stops"][0]["status"], "unverified")
        self.assertEqual(review(itinerary(date=None, time=None))["stops"][0]["status"], "unverified")

    def test_old_and_new_trips_round_trip(self):
        store = TripStore(":memory:")
        try:
            trip = store.create(itinerary())
            self.assertEqual(store.get(trip.id).day_plans[0].stops[0].visit_time, "17:45")
            self.assertEqual(store.get(trip.id).day_plans[0].transport, "地铁")
            old = Itinerary.model_validate({"destination": "京都", "days": 1,
                "day_plans": [{"day": 1, "title": "一天", "activities": ["金阁寺"]}]})
            self.assertEqual(store.create(old).day_plans[0].activities, ["金阁寺"])
        finally:
            store.close()

    def test_outdoor_option_is_only_for_dated_verified_museum_conflicts(self):
        for plan in [itinerary(), itinerary("2026-12-28", "11:00")]:
            stop = review(plan)["stops"][0]
            self.assertEqual(stop["alternative"]["name"], "大阪城公园（天守阁外观）")
            self.assertIn("google.com/maps/search/", stop["alternative"]["map_url"])
        for plan in [itinerary(time="17:30"), itinerary(date=None),
                     itinerary(name="大阪城公园"), itinerary("2025-03-31")]:
            self.assertNotIn("alternative", review(plan)["stops"][0])
        self.assertNotIn("alternative", check_trip(itinerary(), today=date(2028, 1, 1))["stops"][0])

    def test_exact_outdoor_stop_counts_as_free_and_does_not_include_facilities(self):
        outcome = review(itinerary(name="大阪城公园（天守阁外观）", date="2026-12-28"))
        self.assertEqual(outcome["known_ticket_total_jpy"], 0)
        self.assertEqual(outcome["unchecked_ticket_stops"], 0)
        self.assertTrue(outcome["stops"][0]["outdoor"])
        self.assertEqual(outcome["stops"][0]["status"], "within_published_hours")
        self.assertEqual(outcome["issues"], [])
        self.assertEqual(review(itinerary(name="大阪城公园（天守阁外观）", time=None))["stops"][0]["status"], "unverified")
