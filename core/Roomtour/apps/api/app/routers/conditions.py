"""Outside services for F4 to F9: address, map data, weather and exchange rates."""

import math
import re
import threading
import time
from collections import defaultdict
from datetime import date
from typing import Annotated, Any

import httpx
import mapbox_vector_tile
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter
from shapely.geometry import LineString, Point, Polygon

from app.config import settings
from app.security import costly_limit
from app.store import saved_answer

router = APIRouter(prefix="/conditions", tags=["conditions"])

HOUR = 3600
DAY = 24 * HOUR
Lat = Annotated[float, Query(ge=-85, le=85)]
Lon = Annotated[float, Query(ge=-180, le=180)]


class Outside(BaseModel):
    """An answer of an outside service. A wrong one counts as "the service does not answer"."""

    model_config = ConfigDict(allow_inf_nan=False)


class FoundPlace(Outside):
    display_name: Annotated[str, Field(min_length=1, max_length=2000)]
    lat: Annotated[float, Field(ge=-90, le=90)]
    lon: Annotated[float, Field(ge=-180, le=180)]


class CurrentWeather(Outside):
    time: Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")]
    temperature_2m: Annotated[float, Field(ge=-100, le=70)]
    weather_code: Annotated[int, Field(ge=0, le=99)]
    wind_speed_10m: Annotated[float, Field(ge=0, le=500)]
    wind_direction_10m: Annotated[float, Field(ge=0, le=360)]


class Forecast(Outside):
    timezone: Annotated[str, Field(min_length=1, max_length=60)]
    current: CurrentWeather


Day = Annotated[str, Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])-\d{2}$")]
Temperature = Annotated[float, Field(ge=-100, le=70)] | None


class Daily(Outside):
    time: Annotated[list[Day], Field(max_length=1200)]
    temperature_2m_max: list[Temperature]
    temperature_2m_min: list[Temperature]
    precipitation_sum: list[Annotated[float, Field(ge=0, le=3000)] | None]


class Archive(Outside):
    daily: Daily


class RateList(Outside):
    time_last_update_unix: Annotated[int, Field(gt=0)]
    rates: Annotated[dict[Annotated[str, Field(pattern="^[A-Z]{3}$")], Annotated[float, Field(gt=0)]], Field(max_length=400)]


class MapInfo(Outside):
    # The server opens this address, so it must stay on the map service.
    tiles: Annotated[list[Annotated[str, Field(pattern=r"^https://tiles\.openfreemap\.org/[\w/.-]+/\{z\}/\{x\}/\{y\}\.pbf$")]], Field(min_length=1)]


found_places = TypeAdapter(list[FoundPlace])

_address_lock = threading.Lock()
_last_address_call = 0.0


def _get(url: str, params: dict[str, Any] | None = None) -> httpx.Response:
    response = httpx.get(url, params=params, timeout=10, headers={"User-Agent": settings.service_user_agent})
    response.raise_for_status()
    return response


@router.get("/address")
@costly_limit
def find_address(request: Request, q: Annotated[str, Query(min_length=3, max_length=200, pattern=r"^[^\x00-\x1f\x7f]*[^\s\x00-\x1f\x7f][^\x00-\x1f\x7f]*$")]) -> dict[str, Any]:
    text = " ".join(q.split())

    def fetch() -> list[dict[str, Any]]:
        # Nominatim allows one request each second for the full app.
        # ponytail: one lock in one process. More server processes need a shared lock.
        global _last_address_call
        # Do not let many slow searches use all the threads of the server.
        if not _address_lock.acquire(timeout=5):
            raise httpx.TimeoutException("Too many searches at the same time")
        try:
            time.sleep(max(0.0, 1.1 - (time.monotonic() - _last_address_call)))
            try:
                answer = _get(
                    "https://nominatim.openstreetmap.org/search",
                    {"q": text, "format": "jsonv2", "limit": 5, "accept-language": "en"},
                )
            finally:
                _last_address_call = time.monotonic()
        finally:
            _address_lock.release()
        found = found_places.validate_json(answer.content)
        return [{"name": f.display_name, "lat": f.lat, "lon": f.lon} for f in found]

    return saved_answer(f"address:{text.lower()}", 30 * DAY, fetch, "address")


def _sky(code: int) -> str:
    """Group the WMO weather codes into the three looks of the 3D view."""
    if code <= 1:
        return "sunny"
    return "cloudy" if code <= 48 else "rain"


@router.get("/weather")
def weather_now(lat: Lat, lon: Lon) -> dict[str, Any]:
    lat, lon = round(lat, 2), round(lon, 2)

    def fetch() -> dict[str, Any]:
        answer = Forecast.model_validate_json(_get(
            "https://api.open-meteo.com/v1/forecast",
            {
                "latitude": lat,
                "longitude": lon,
                "current": "temperature_2m,weather_code,wind_speed_10m,wind_direction_10m",
                "timezone": "auto",
            },
        ).content)
        now = answer.current
        return {
            "timezone": answer.timezone,
            "time": now.time,
            "temperatureC": now.temperature_2m,
            "windKmh": now.wind_speed_10m,
            "windFromDeg": now.wind_direction_10m,
            "code": now.weather_code,
            "sky": _sky(now.weather_code),
        }

    return saved_answer(f"weather:{lat}:{lon}", HOUR / 4, fetch, "weather")


def monthly_averages(daily: dict[str, list[Any]]) -> list[dict[str, float]]:
    highs, lows, rain = defaultdict(list), defaultdict(list), defaultdict(float)
    years = {day[:4] for day in daily["time"]}
    for day, high, low, wet in zip(
        daily["time"], daily["temperature_2m_max"], daily["temperature_2m_min"], daily["precipitation_sum"]
    ):
        month = int(day[5:7])
        if high is not None and low is not None:
            highs[month].append(high)
            lows[month].append(low)
        rain[month] += wet or 0
    return [
        {
            "month": month,
            "highC": round(sum(highs[month]) / len(highs[month]), 1),
            "lowC": round(sum(lows[month]) / len(lows[month]), 1),
            "rainMm": round(rain[month] / len(years)),
        }
        for month in range(1, 13)
    ]


@router.get("/climate")
def weather_year(lat: Lat, lon: Lon) -> dict[str, Any]:
    lat, lon = round(lat, 2), round(lon, 2)
    last = date.today().year - 1
    first = last - 2

    def fetch() -> dict[str, Any]:
        answer = Archive.model_validate_json(_get(
            "https://archive-api.open-meteo.com/v1/archive",
            {
                "latitude": lat,
                "longitude": lon,
                "start_date": f"{first}-01-01",
                "end_date": f"{last}-12-31",
                "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum",
                "timezone": "auto",
            },
        ).content)
        return {"firstYear": first, "lastYear": last, "months": monthly_averages(answer.daily.model_dump())}

    return saved_answer(f"climate:{lat}:{lon}:{last}", 90 * DAY, fetch, "yearly weather")


@router.get("/rates")
def exchange_rates(base: Annotated[str, Query(pattern="^[A-Z]{3}$")]) -> dict[str, Any]:
    def fetch() -> dict[str, Any]:
        answer = RateList.model_validate_json(_get(f"https://open.er-api.com/v6/latest/{base}").content)
        return {"base": base, "updated": answer.time_last_update_unix, "rates": answer.rates}

    return saved_answer(f"rates:{base}", 12 * HOUR, fetch, "exchange rate")


ZOOM = 14
METRES_PER_DEGREE = 111_320
MAX_TILES = 9
AREA_SECONDS = 20
UNKNOWN_HEIGHT = 9  # FR-3.5: three floors


def _tile(lat: float, lon: float) -> tuple[float, float]:
    n = 2**ZOOM
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return (lon + 180) / 360 * n, y


def _place(tile_x: float, tile_y: float) -> tuple[float, float]:
    n = 2**ZOOM
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * tile_y / n)))), tile_x / n * 360 - 180


@router.get("/area")
@costly_limit
def area(request: Request, lat: Lat, lon: Lon, radius: Annotated[int, Query(ge=50, le=600)] = 300) -> dict[str, Any]:
    """Buildings and roads near the home. Points are metres east and north of the home."""
    lat, lon = round(lat, 5), round(lon, 5)

    def metres(tile_x: float, tile_y: float) -> tuple[float, float]:
        p_lat, p_lon = _place(tile_x, tile_y)
        east = (p_lon - lon) * METRES_PER_DEGREE * math.cos(math.radians(lat))
        return round(east, 1), round((p_lat - lat) * METRES_PER_DEGREE, 1)

    d_lat = radius / METRES_PER_DEGREE
    d_lon = d_lat / math.cos(math.radians(lat))
    left, top = _tile(lat + d_lat, lon - d_lon)
    right, bottom = _tile(lat - d_lat, lon + d_lon)
    # Tiles get very small near the poles, so one request could cause a lot of downloads.
    if (int(right) - int(left) + 1) * (int(bottom) - int(top) + 1) > MAX_TILES:
        raise HTTPException(400, "This area is too large so near to a pole. Use a smaller radius.")

    def fetch() -> dict[str, Any]:
        deadline = time.monotonic() + AREA_SECONDS
        template = MapInfo.model_validate_json(_get("https://tiles.openfreemap.org/planet").content).tiles[0]
        home = Point(0, 0)
        buildings: list[dict[str, Any]] = []
        roads: list[dict[str, Any]] = []
        for tx in range(int(left), int(right) + 1):
            for ty in range(int(top), int(bottom) + 1):
                url = template.format(z=ZOOM, x=tx % 2**ZOOM, y=ty)
                if time.monotonic() > deadline:
                    raise httpx.TimeoutException("The map is too slow")
                content = _get(url).content
                try:
                    layers = mapbox_vector_tile.decode(content, default_options={"y_coord_down": True})
                except Exception as error:  # The decoder has its own error types.
                    raise ValueError("The map tile is not readable") from error

                def line(points: list[Any], extent: int) -> list[tuple[float, float]]:
                    return [metres(tx + px / extent, ty + py / extent) for px, py in points]

                layer = layers.get("building", {"features": [], "extent": 4096})
                for feature in layer["features"]:
                    shape, props = feature["geometry"], feature["properties"]
                    if props.get("hide_3d"):
                        continue
                    parts = shape["coordinates"] if shape["type"] == "MultiPolygon" else [shape["coordinates"]]
                    height = props.get("render_height")
                    # In OpenMapTiles data, 5 can mean "height not known".
                    known = isinstance(height, (int, float)) and 0 < height < 1000 and height != 5
                    for part in parts:
                        ring = line(part[0], layer["extent"])
                        # Skip far buildings, and the plot of the home itself.
                        if len(ring) > 3 and 12 < Polygon(ring).distance(home) < radius:
                            buildings.append(
                                {"points": ring, "height": height if known else UNKNOWN_HEIGHT, "heightKnown": known}
                            )
                layer = layers.get("transportation", {"features": [], "extent": 4096})
                for feature in layer["features"]:
                    shape = feature["geometry"]
                    if shape["type"] not in ("LineString", "MultiLineString"):
                        continue
                    parts = shape["coordinates"] if shape["type"] == "MultiLineString" else [shape["coordinates"]]
                    for part in parts:
                        road = line(part, layer["extent"])
                        if len(road) > 1 and LineString(road).distance(home) < radius:
                            roads.append({"points": road, "class": str(feature["properties"].get("class", ""))[:40]})
        return {
            "buildings": buildings,
            "roads": roads,
            "someHeightsUnknown": any(not b["heightKnown"] for b in buildings),
        }

    return saved_answer(f"area:{lat}:{lon}:{radius}", 30 * DAY, fetch, "map")
