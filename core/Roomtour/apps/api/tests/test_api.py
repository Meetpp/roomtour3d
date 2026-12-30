"""F4 to F8. Run: npm run test:api"""

import unittest
from unittest.mock import patch

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.security import limiter
from app.routers.conditions import _place, _sky, _tile, monthly_averages
from app.store import saved_answer

STATE = {
    "floors": 1, "unitFloor": 0, "northDeg": 0, "closed": [],
    "place": {"name": "London", "lat": 51.5, "lon": -0.12, "timezone": "Europe/London"},
    "wallColours": {"a:top": "#aabbcc", "a:left": "#aabbcc"}, "finishes": {"a": "wood"},
    "items": [{"id": "1", "type": "sofa", "name": "Sofa of Jane", "roomId": "a", "x": 1, "y": 1,
               "w": 2, "d": 0.9, "h": 0.8, "rot": 0, "added": True}],
}  # fmt: skip


class ApiTest(unittest.TestCase):
    def setUp(self):
        settings.builder_key = "test-key"
        limiter.reset()
        self.client = TestClient(app)

    def test_last_answer_is_used_when_the_service_fails(self):
        def broken():
            raise httpx.ConnectError("down")

        with self.assertRaises(HTTPException) as caught:
            saved_answer("k", 0, broken, "test")
        self.assertEqual(caught.exception.status_code, 503)
        saved_answer("k", 0, lambda: 7, "test")
        answer = saved_answer("k", 0, broken, "test")
        self.assertEqual((answer["data"], answer["stale"]), (7, True))

    def test_only_the_owner_changes_a_copy(self):
        made = self.client.post("/homes/h/copies", json={"state": STATE, "consent": False}).json()
        url = f"/homes/h/copies/{made['id']}"
        changed = {"state": {**STATE, "floors": 3}, "consent": True}
        self.assertEqual(self.client.put(url, json={**changed, "editKey": "x"}).status_code, 403)
        self.assertEqual(self.client.get(url).json()["state"]["floors"], 1)
        self.assertEqual(self.client.put(url, json={**changed, "editKey": made["editKey"]}).status_code, 200)
        self.assertEqual(self.client.get(url).json()["state"]["floors"], 3)
        self.assertNotIn("editKey", self.client.get(url).text)
        self.assertEqual(self.client.get(f"/homes/other/copies/{made['id']}").status_code, 404)

    def test_totals_need_consent_and_show_no_names(self):
        for consent in (True, True, False):
            self.client.post("/homes/h/copies", json={"state": STATE, "consent": consent})
        self.assertEqual(self.client.post("/homes/h/choices", json={"builderKey": "x"}).status_code, 403)
        answer = self.client.post("/homes/h/choices", json={"builderKey": "test-key"})
        self.assertEqual(answer.json()["buyers"], 2)
        self.assertEqual(answer.json()["colours"], [{"value": "#aabbcc", "buyers": 2}])
        self.assertNotIn("Jane", answer.text)

    def test_builder_key(self):
        self.assertEqual(self.client.put("/homes/h/settings", json={"vastuHidden": True, "builderKey": "x"}).status_code, 403)
        self.client.put("/homes/h/settings", json={"vastuHidden": True, "builderKey": "test-key"})
        self.assertTrue(self.client.get("/homes/h/settings").json()["vastuHidden"])
        settings.builder_key = ""
        self.assertEqual(self.client.post("/homes/h/choices", json={"builderKey": ""}).status_code, 403)

    def test_wrong_input_is_refused(self):
        bad = {"state": {**STATE, "wallColours": {"a": "red;}"}}, "consent": True}
        self.assertEqual(self.client.post("/homes/h/copies", json=bad).status_code, 400)
        self.assertEqual(self.client.get("/conditions/weather?lat=99&lon=0").status_code, 400)
        self.assertEqual(self.client.get("/conditions/rates?base=../x").status_code, 400)

        extra = self.client.post("/homes/h/copies", json={"state": STATE, "consent": True, "admin": True})
        self.assertEqual((extra.status_code, extra.json()), (400, {"message": "Check these fields: admin"}))

    def test_wrong_answer_of_a_service_is_refused(self):
        def answer(url, **_):
            return httpx.Response(200, json={"tiles": ["https://evil.example/{z}/{x}/{y}.pbf"]}, request=httpx.Request("GET", url))

        with patch("app.routers.conditions.httpx.get", side_effect=answer) as get:
            self.assertEqual(self.client.get("/conditions/area?lat=1&lon=1").status_code, 503)
            self.assertEqual(self.client.get("/conditions/weather?lat=1&lon=1").status_code, 503)
            self.assertNotIn("evil", str(get.call_args_list))

    def test_address_service_failure_gives_a_message(self):
        with patch("app.routers.conditions.httpx.get", side_effect=httpx.ConnectError("down")):
            answer = self.client.get("/conditions/address?q=London")
        self.assertEqual(answer.status_code, 503)
        self.assertIn("address", answer.json()["message"])

    def test_rules(self):
        lat, lon = _place(*_tile(-33.8688, 151.2093))
        self.assertAlmostEqual(lat, -33.8688, 6)
        self.assertAlmostEqual(lon, 151.2093, 6)
        self.assertEqual([_sky(c) for c in (0, 3, 61, 96)], ["sunny", "cloudy", "rain", "rain"])
        days = {"time": [f"{y}-{m:02}-01" for y in (2024, 2025) for m in range(1, 13)]}
        days |= {"temperature_2m_max": [20] * 24, "temperature_2m_min": [None] + [10] * 23, "precipitation_sum": [5] * 24}
        self.assertEqual(monthly_averages(days)[0], {"month": 1, "highC": 20, "lowC": 10, "rainMm": 5})
