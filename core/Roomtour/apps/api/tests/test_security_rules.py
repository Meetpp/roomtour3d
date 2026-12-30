"""SECURITY.md as tests. The first test reads the API itself, so it also checks each new endpoint."""

import json
import unittest
from unittest.mock import patch

import httpx
import mapbox_vector_tile
from fastapi.testclient import TestClient

from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import HomeCopy
from app.routers import conditions
from app.security import limiter
from tests.test_api import STATE

GET = "app.routers.conditions.httpx.get"
COPY = "/homes/h/copies/00000000-0000-4000-8000-000000000000"
OUTSIDE = ["address?q=London", "weather?lat=1&lon=1", "climate?lat=1&lon=1", "rates?base=INR", "area?lat=1&lon=1"]


def loose(schema, name, models):
    """Yield each input that has no limit (rules 1 to 3)."""
    if "$ref" in schema:
        name = schema["$ref"].split("/")[-1]
        schema = models[name]
    for option in schema.get("anyOf", []):
        yield from loose(option, name, models)
    kind = schema.get("type")
    if kind == "string" and not {"maxLength", "pattern", "enum", "const", "format"} & schema.keys():
        yield f"{name}: text without a maximum length"
    if kind in ("integer", "number") and "enum" not in schema:
        if not ({"minimum", "exclusiveMinimum"} & schema.keys() and {"maximum", "exclusiveMaximum"} & schema.keys()):
            yield f"{name}: number without a range"
    if kind == "array":
        if "maxItems" not in schema:
            yield f"{name}: list without a maximum size"
        # A pair, such as a corner, has "prefixItems" and not "items".
        for item in schema.get("prefixItems") or [schema["items"]]:
            yield from loose(item, f"{name}[]", models)
    if kind == "object" and "properties" in schema:
        if schema.get("additionalProperties") is not False:
            yield f"{name}: unknown fields are accepted"
        for field, inner in schema["properties"].items():
            yield from loose(inner, f"{name}.{field}", models)
    elif kind == "object":
        if "maxProperties" not in schema:
            yield f"{name}: map without a maximum size"
        values = schema.get("additionalProperties")
        yield from loose(values if isinstance(values, dict) else {}, f"{name}{{}}", models)
    if not kind and not {"anyOf", "enum", "const"} & schema.keys():
        yield f"{name}: any value is accepted"


def service(body):
    """A stand-in for httpx.get that gives this answer."""
    content = body if isinstance(body, bytes) else json.dumps(body).encode()
    return lambda url, **_: httpx.Response(200, content=content, request=httpx.Request("GET", url))


class SecurityRulesTest(unittest.TestCase):
    def setUp(self):
        settings.builder_key = "test-key"
        limiter.reset()
        self.client = TestClient(app)

    def refused(self, answer, status=400):
        self.assertEqual(answer.status_code, status, answer.text)
        self.assertEqual(list(answer.json()), ["message"])
        return answer.json()["message"]

    def test_every_input_has_a_limit(self):
        api = app.openapi()
        found = []
        for path, calls in api["paths"].items():
            for method, call in calls.items():
                for one in call.get("parameters", []):
                    if one["in"] == "cookie":
                        continue  # Only hashed and compared. The server limits the size of all headers.
                    found += [f"{method} {path} {x}" for x in loose(one["schema"], one["name"], api["components"]["schemas"])]
                for body in call.get("requestBody", {}).get("content", {}).values():
                    found += [f"{method} {path} {x}" for x in loose(body["schema"], "body", api["components"]["schemas"])]
        self.assertEqual(found, [])

    def test_wrong_query_gives_400_with_the_field_name(self):
        for path, field in {
            "address": "q", "address?q=ab": "q", f"address?q={'a' * 201}": "q", "address?q=%20%20%20": "q", "address?q=abc%00": "q",
            "weather?lat=abc&lon=0": "lat", "weather?lat=nan&lon=0": "lat", "climate?lat=0&lon=181": "lon",
            "rates?base=inr": "base", "rates?base=RUPEE": "base",
            "area?lat=0&lon=0&radius=601": "radius", "area?lat=-86&lon=0": "lat",
        }.items():  # fmt: skip
            with self.subTest(path), patch(GET) as get:
                self.assertIn(field, self.refused(self.client.get(f"/conditions/{path}")))
                get.assert_not_called()

    def test_wrong_copy_gives_400_and_is_not_saved(self):
        item = STATE["items"][0]
        for change in (
            {"floors": 0}, {"floors": 61}, {"northDeg": 360}, {"unknown": 1},
            {"finishes": {"a": "gold"}}, {"wallColours": {"a": "url(x)"}}, {"closed": ["x" * 81]},
            {"items": [{**item, "w": 0}]}, {"items": [{**item, "rot": 45}]}, {"items": [{**item, "type": "Call Jane 555"}]}, {"items": [{**item, "style": "gold"}]}, {"items": [{**item, "fabric": "red"}]},
            {"walls": {"a:top": {"design": "gold"}}}, {"rooms": {"a": {"look": "warm", "feature": "up"}}}, {"rooms": {"a": {"look": "warm", "feature": "top", "extra": 1}}}, {"items": [item] * 601},
        ):  # fmt: skip
            with self.subTest(str(change)[:60]):
                self.refused(self.client.post("/homes/h/copies", json={"state": {**STATE, **change}, "consent": True}))
        self.refused(self.client.post("/homes/h/copies", content="{broken", headers={"Content-Type": "application/json"}))
        self.assertEqual(self.client.post("/homes/h/choices", json={"builderKey": "test-key"}).json()["buyers"], 0)

    def test_new_designs_can_be_saved(self):
        state = {
            **STATE, "finishes": {"a": "terrazzo"}, "walls": {"a:top": {"design": "lattice", "art": "shelves"}},
            "rooms": {"a": {"look": "indian", "feature": "top"}}, "items": [{**STATE["items"][0], "type": "rug", "style": "pattern"}],
        }  # fmt: skip
        self.assertEqual(self.client.post("/homes/h/copies", json={"state": state, "consent": False}).status_code, 201)

    def test_wrong_ids(self):
        self.refused(self.client.get("/homes/h'%20or%201=1/settings"))
        self.refused(self.client.get("/homes/h/copies/not-an-id"))
        self.refused(self.client.get(COPY), 404)
        self.refused(self.client.put(COPY, json={"state": STATE, "consent": True, "editKey": "x"}), 404)

    def test_a_missing_or_wrong_key_changes_nothing(self):
        self.refused(self.client.post("/homes/h/choices", json={}))
        self.refused(self.client.put("/homes/h/settings", json={"vastuHidden": True}))
        for key in ("", "x", "test-key ", "é"):
            self.refused(self.client.put("/homes/h/settings", json={"vastuHidden": True, "builderKey": key}), 403)
        self.assertFalse(self.client.get("/homes/h/settings").json()["vastuHidden"])

    def test_keys_are_never_returned_or_stored(self):
        made = self.client.post("/homes/h/copies", json={"state": STATE, "consent": True}).json()
        with SessionLocal() as db:
            row = db.get(HomeCopy, made["id"])
            self.assertNotIn(made["editKey"], str(vars(row)))
        for answer in (
            self.client.put("/homes/h/settings", json={"vastuHidden": True, "builderKey": "test-key"}),
            self.client.put("/homes/h/settings", json={"vastuHidden": "wrong", "builderKey": "test-key"}),
            self.client.post("/homes/h/choices", json={"builderKey": "test-key"}),
        ):
            self.assertNotIn("test-key", answer.text)

    def test_consent_can_be_taken_back(self):
        made = self.client.post("/homes/h/copies", json={"state": STATE, "consent": True}).json()
        count = lambda: self.client.post("/homes/h/choices", json={"builderKey": "test-key"}).json()["buyers"]
        self.assertEqual(count(), 1)
        self.client.put(f"/homes/h/copies/{made['id']}", json={"state": STATE, "consent": False, "editKey": made["editKey"]})
        self.assertEqual(count(), 0)

    def test_a_service_that_fails_gives_503_and_no_details(self):
        broken = {
            "no connection": httpx.ConnectError("secret-host refused"),
            "slow": httpx.ReadTimeout("secret-host timed out"),
            "not JSON": service(b"<html>secret-host</html>"),
            "other JSON": service({"error": "secret-host"}),
        }
        for name, effect in broken.items():
            for path in OUTSIDE:
                with self.subTest(f"{name}: {path}"), patch(GET, side_effect=effect), patch("time.sleep"):
                    message = self.refused(self.client.get(f"/conditions/{path}"), 503)
                    self.assertIn("does not answer", message)
                    self.assertNotIn("secret-host", message)

    def test_every_call_to_a_service_has_a_timeout(self):
        for path in OUTSIDE:
            with self.subTest(path), patch(GET, side_effect=httpx.ConnectError("x")) as get, patch("time.sleep"):
                self.client.get(f"/conditions/{path}")
                self.assertLessEqual(get.call_args.kwargs["timeout"], 10)

    def test_a_good_answer_is_changed_to_our_format_and_saved(self):
        now = {"time": "2026-06-21T09:00", "temperature_2m": 31.5, "weather_code": 61,
               "wind_speed_10m": 12, "wind_direction_10m": 225, "extra": "x"}  # fmt: skip
        with patch(GET, side_effect=service({"timezone": "Asia/Kolkata", "current": now})) as get:
            first = self.client.get("/conditions/weather?lat=23.031&lon=72.56").json()
            again = self.client.get("/conditions/weather?lat=23.029&lon=72.56").json()
        self.assertEqual(first["data"], {
            "timezone": "Asia/Kolkata", "time": "2026-06-21T09:00", "temperatureC": 31.5,
            "windKmh": 12, "windFromDeg": 225, "code": 61, "sky": "rain",
        })  # fmt: skip
        self.assertEqual((again, get.call_count), (first, 1))

        with patch(GET, side_effect=service([{"display_name": "London", "lat": "51.5", "lon": "-0.1"}])), patch("time.sleep"):
            self.assertEqual(self.client.get("/conditions/address?q=London").json()["data"], [{"name": "London", "lat": 51.5, "lon": -0.1}])
        with patch(GET, side_effect=service([])), patch("time.sleep"):
            self.assertEqual(self.client.get("/conditions/address?q=qqqqqq").json()["data"], [])
        with patch(GET, side_effect=service({"time_last_update_unix": 5, "rates": {"INR": 1, "GBP": 0.009}})):
            self.assertEqual(self.client.get("/conditions/rates?base=INR").json()["data"]["rates"]["GBP"], 0.009)

    def test_costly_searches_have_the_strict_limit(self):
        for path in ("address?q=London", "area?lat=1&lon=1"):
            limiter.reset()
            with self.subTest(path), patch(GET, side_effect=httpx.ConnectError("x")), patch("time.sleep"):
                seen = [self.client.get(f"/conditions/{path}").status_code for _ in range(11)]
                self.assertEqual(seen, [503] * 10 + [429])

    def test_a_busy_address_search_does_not_wait_for_ever(self):
        with patch.object(conditions, "_address_lock") as lock, patch(GET) as get:
            lock.acquire.return_value = False
            self.refused(self.client.get("/conditions/address?q=London"), 503)
            self.assertIn("timeout", lock.acquire.call_args.kwargs)
            lock.release.assert_not_called()
            get.assert_not_called()

    def test_one_area_request_loads_few_tiles(self):
        with patch(GET) as get:
            self.refused(self.client.get("/conditions/area?lat=85&lon=0&radius=600"))
            get.assert_not_called()
        info = json.dumps({"tiles": ["https://tiles.openfreemap.org/planet/1/{z}/{x}/{y}.pbf"]}).encode()
        with patch(GET, side_effect=service(info)) as get, patch.object(conditions, "AREA_SECONDS", -1):
            self.refused(self.client.get("/conditions/area?lat=1&lon=1"), 503)
            self.assertEqual(get.call_count, 1)

    def test_map_height_is_never_invented(self):
        """A building near the point (0, 0). The map writes 5 when it does not know the height."""
        def building(x, height):
            return {"geometry": f"POLYGON(({x} 60, {x + 20} 60, {x + 20} 90, {x} 90, {x} 60))", "properties": {"render_height": height}}

        tile = mapbox_vector_tile.encode([{"name": "building", "features": [building(60, 24), building(100, 5)]}])
        info = json.dumps({"tiles": ["https://tiles.openfreemap.org/planet/1/{z}/{x}/{y}.pbf"]}).encode()
        answer = lambda url, **k: service(info if url.endswith("planet") else tile if url.endswith("/8192/8191.pbf") else b"")(url)
        with patch(GET, side_effect=answer):
            data = self.client.get("/conditions/area?lat=0&lon=0").json()["data"]
        self.assertEqual({(b["height"], b["heightKnown"]) for b in data["buildings"]}, {(24, True), (9, False)})
        self.assertTrue(data["someHeightsUnknown"])
