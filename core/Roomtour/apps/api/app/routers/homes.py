"""Buyer copies of a home, and the builder's settings and totals (F6, F7, F13)."""

import hashlib
import secrets
import uuid
from collections import Counter
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import HomeCopy, HomeSettings

router = APIRouter(prefix="/homes", tags=["homes"])

Name = Annotated[str, Field(min_length=1, max_length=80)]
Colour = Annotated[str, Field(pattern="^#[0-9a-f]{6}$")]
Finish = Literal[
    "wood", "herringbone", "marble", "tile", "darkWood", "terrazzo", "concrete", "terracotta",
    "paleOak", "darkHerringbone", "carpetCream", "carpetNavy", "travertine", "blackMarble", "blueTiles", "checkTiles",
]  # fmt: skip
# The builder sees the type, so a buyer must not be able to write free text in it. Same list as fit.ts.
ItemType = Literal[
    "sofa", "doubleBed", "singleBed", "diningTable", "coffeeTable", "wardrobe", "desk",
    "tvUnit", "kitchenCounter", "toilet", "basin", "shower", "custom",
    "armchair", "plant", "rug", "floorLamp",
    "chair", "ottoman", "sideTable", "shelf", "sideboard", "hangingLamp",
]  # fmt: skip
Style = Literal[
    "straight", "corner", "curved", "padded", "wood", "marble", "round", "fluted", "gloss", "floating",
    "cabinet", "base", "tall", "lounge", "plain", "border", "pattern",
    "creamSofa", "leatherSofa", "navySofa", "rustSofa", "chesterfield", "greyScandi", "greenDaybed",
    "chaiseSofa", "goldFrame", "greenWing", "leatherClub", "velvetNavy", "oakTub", "mossCube", "oakChair",
    "mustardChair", "loftChair", "wishbone", "velvetChair", "chevronBed", "lowGrey", "walnutBed", "ironBed",
    "tuftedBed", "goldBed", "tealBed", "hexWood", "marbleGold", "twinTables", "drumTable", "roundGold",
    "walnutDrawers", "walnutSet", "loftSet", "roundSet", "farmSet", "acaciaSide", "blackWalnut", "midCentury",
    "marbleShelf", "nestTables", "whiteDesk", "walnutDesk", "goldDesk", "oakShelf", "openShelf", "roundShelf",
    "acaciaChest", "creamGold", "chequer", "goldLines", "blackTv", "tileTv", "arcGold", "tripod", "globeLamp",
    "domeLamp", "fiveGlobes", "brassGlobes", "goldBranches", "copperDome", "navyRug", "gardenRug",
    "classicRug", "sunsetRug", "zigzagRug", "kilimRug", "greenPouf", "greyPouf", "leatherPouf", "tuftedBench",
]  # fmt: skip
WallDesign = Literal[
    "plain", "feature", "slats", "slatsDark", "arches", "panels", "classic", "padded", "stone",
    "brick", "concrete", "wallpaper", "fluted", "lattice",
    "plaster", "grassPaper", "rattan", "leather", "travertine", "blackMarble", "greenOnyx", "blueTiles",
    "oldBrick", "whiteBrick", "stoneWall",
]  # fmt: skip
WallArt = Literal[
    "none", "one", "three", "mirror", "gallery", "shelves",
    "goldPalm", "sea", "mountains", "brush", "archMirror", "threeMirrors",
]  # fmt: skip
HomeId = Annotated[str, Path(pattern="^[a-z0-9-]{1,60}$")]
CopyId = Annotated[uuid.UUID, Path()]
Db = Annotated[Session, Depends(get_db)]
# Keys travel in the body: the CORS rule allows no extra headers, and an address ends up in logs.
Key = Annotated[str, Field(max_length=200)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Place(Strict):
    name: Annotated[str, Field(min_length=1, max_length=400)]
    lat: Annotated[float, Field(ge=-85, le=85)]
    lon: Annotated[float, Field(ge=-180, le=180)]
    timezone: Annotated[str, Field(min_length=1, max_length=60)]


class Item(Strict):
    id: Name
    type: ItemType
    name: Name
    roomId: Name
    x: Annotated[float, Field(ge=-100, le=200)]
    y: Annotated[float, Field(ge=-100, le=200)]
    w: Annotated[float, Field(gt=0, le=20)]
    d: Annotated[float, Field(gt=0, le=20)]
    h: Annotated[float, Field(gt=0, le=10)]
    rot: Literal[0, 90, 180, 270]
    added: bool
    # A copy that was saved before these fields has no value here.
    style: Style | None = None
    fabric: Colour | None = None


class Wall(Strict):
    design: WallDesign | None = None
    art: WallArt | None = None


class RoomLook(Strict):
    look: Literal[
        "warm", "nordic", "classic", "dark", "japandi", "coastal", "indian", "industrial", "earthy", "luxury",
        "boutique", "cosy", "loft", "riviera",
    ]  # fmt: skip
    # The wall with the design.
    feature: Literal["top", "right", "bottom", "left"]
    ceiling: Literal["plain", "cove"] | None = None
    fan: bool | None = None
    curtain: Colour | None = None


class State(Strict):
    floors: Annotated[int, Field(ge=1, le=60)]
    unitFloor: Annotated[int, Field(ge=0, le=200)]
    northDeg: Annotated[float, Field(ge=0, lt=360)]
    place: Place
    wallColours: Annotated[dict[Name, Colour], Field(max_length=2000)]
    finishes: Annotated[dict[Name, Finish], Field(max_length=500)]
    items: Annotated[list[Item], Field(max_length=600)]
    closed: Annotated[list[Name], Field(max_length=1000)]
    rooms: Annotated[dict[Name, RoomLook], Field(max_length=500)] = {}
    walls: Annotated[dict[Name, Wall], Field(max_length=2000)] = {}


class CopyIn(Strict):
    state: State
    consent: bool


class CopyUpdate(CopyIn):
    editKey: Key


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _find(db: Session, home_id: str, copy_id: uuid.UUID) -> HomeCopy:
    copy = db.get(HomeCopy, str(copy_id))
    if not copy or copy.home_id != home_id:
        raise HTTPException(404, "This copy does not exist. Check the link.")
    return copy


@router.post("/{home_id}/copies", status_code=201)
def create_copy(home_id: HomeId, body: CopyIn, db: Db) -> dict[str, str]:
    edit_key = secrets.token_urlsafe(32)
    copy = HomeCopy(
        home_id=home_id, edit_key_hash=_hash(edit_key), state=body.state.model_dump(exclude_none=True), consent=body.consent
    )
    db.add(copy)
    db.commit()
    return {"id": copy.id, "editKey": edit_key}


@router.get("/{home_id}/copies/{copy_id}")
def read_copy(home_id: HomeId, copy_id: CopyId, db: Db) -> dict[str, Any]:
    copy = _find(db, home_id, copy_id)
    return {"id": copy.id, "state": copy.state}


@router.put("/{home_id}/copies/{copy_id}")
def update_copy(home_id: HomeId, copy_id: CopyId, body: CopyUpdate, db: Db) -> dict[str, str]:
    copy = _find(db, home_id, copy_id)
    if not secrets.compare_digest(copy.edit_key_hash, _hash(body.editKey)):
        raise HTTPException(403, "Only the owner of this copy can change it.")
    copy.state, copy.consent = body.state.model_dump(exclude_none=True), body.consent
    db.commit()
    return {"id": copy.id}


class BuilderIn(Strict):
    builderKey: Key


def builder_only(body: BuilderIn) -> None:
    """ponytail: one shared key. Replace with the role check when sign-in (F17) is ready."""
    expected = settings.builder_key
    if not expected or not secrets.compare_digest(body.builderKey.encode(), expected.encode()):
        raise HTTPException(403, "The builder key is not correct.")


class Settings(Strict):
    vastuHidden: bool


class SettingsIn(BuilderIn):
    vastuHidden: bool


@router.get("/{home_id}/settings")
def read_settings(home_id: HomeId, db: Db) -> Settings:
    row = db.get(HomeSettings, home_id)
    return Settings(vastuHidden=bool(row and row.vastu_hidden))


@router.put("/{home_id}/settings")
def write_settings(home_id: HomeId, body: SettingsIn, db: Db) -> Settings:
    builder_only(body)
    values = {"vastu_hidden": body.vastuHidden}
    db.execute(
        insert(HomeSettings)
        .values(home_id=home_id, **values)
        .on_conflict_do_update(index_elements=["home_id"], set_=values)
    )
    db.commit()
    return Settings(vastuHidden=body.vastuHidden)


@router.post("/{home_id}/choices")
def choices(home_id: HomeId, body: BuilderIn, db: Db) -> dict[str, Any]:
    """Totals of the buyers who agreed. Each buyer counts one time for each choice. No names, no IDs.

    It only reads. It is a POST because the key travels in the body.
    """
    builder_only(body)
    states = db.scalars(select(HomeCopy.state).where(HomeCopy.home_id == home_id, HomeCopy.consent)).all()
    colours, finishes, furniture = Counter(), Counter(), Counter()
    for state in states:
        colours.update(set(state["wallColours"].values()))
        finishes.update(set(state["finishes"].values()))
        # The type only. A buyer can type anything in the name.
        furniture.update({item["type"] for item in state["items"] if item["added"]})

    def ranked(counter: Counter[str]) -> list[dict[str, Any]]:
        return [{"value": value, "buyers": count} for value, count in counter.most_common(12)]

    return {
        "buyers": len(states),
        "colours": ranked(colours),
        "finishes": ranked(finishes),
        "furniture": ranked(furniture),
    }
