"""The home format. Every feature that shows a home reads this.

Metres. x goes right and y goes down, from the top left of the plan.
A room is a list of corners, so it can have an L shape. Rooms that share a wall share its line.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

RoomType = Literal[
    "living", "kitchen", "dining", "mainBedroom", "bedroom", "toilet", "prayer",
    "store", "stairs", "hall", "balcony", "other",
]  # fmt: skip
FurnitureKind = Literal[
    "doubleBed", "wardrobe", "sofa", "diningTable", "coffeeTable", "tvUnit", "kitchenCounter", "toilet", "basin",
]  # fmt: skip
# The unit that the plan is printed in. The screens show sizes in it. The data is always in metres.
Unit = Literal["m", "cm", "mm", "ft", "in"]

Id = Annotated[str, Field(pattern="^[a-z0-9-]{1,40}$")]
Metres = Annotated[float, Field(ge=-500, le=500)]
Corner = tuple[Metres, Metres]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Room(Strict):
    id: Id
    name: Annotated[str, Field(min_length=1, max_length=80)]
    type: RoomType
    corners: Annotated[list[Corner], Field(min_length=3, max_length=40)]
    # The size as the plan prints it, for example 12'-6" x 10'-0".
    printedSize: Annotated[str, Field(max_length=80)] | None = None
    # Why a person must look at this value. Empty means that nothing looks wrong.
    note: Annotated[str, Field(max_length=200)] | None = None


class Opening(Strict):
    id: Id
    kind: Literal["door", "window", "passage"]
    # The centre of the opening. It is always on a wall.
    x: Metres
    y: Metres
    width: Annotated[float, Field(ge=0.3, le=12)]
    main: bool = False
    note: Annotated[str, Field(max_length=200)] | None = None


class WallBlock(Strict):
    """A wall as the plan draws it, with its thickness: left, top, right and bottom."""

    x1: Metres
    y1: Metres
    x2: Metres
    y2: Metres


class Furniture(Strict):
    """A piece of furniture that the plan draws. x and y are its centre, and width goes along its back."""

    id: Id
    kind: FurnitureKind
    x: Metres
    y: Metres
    width: Annotated[float, Field(ge=0.1, le=20)]
    depth: Annotated[float, Field(ge=0.1, le=20)]
    # Where its back is on the plan: 0 up, 90 right, 180 down, 270 left.
    turn: Literal[0, 90, 180, 270]


class Address(Strict):
    name: Annotated[str, Field(min_length=1, max_length=400)]
    # Empty until the user searches the address or selects a point on the map.
    lat: Annotated[float, Field(ge=-85, le=85)] | None = None
    lon: Annotated[float, Field(ge=-180, le=180)] | None = None
    timezone: Annotated[str, Field(min_length=1, max_length=60)] | None = None


class Home(Strict):
    unit: Unit = "m"
    # False: the plan shows no sizes, so the sizes are only a guess until the user gives one.
    sizesKnown: bool
    rooms: Annotated[list[Room], Field(max_length=100)]
    openings: Annotated[list[Opening], Field(max_length=300)]
    # What the plan draws. Empty when the reader could not trace it: then a screen uses the rooms only.
    wallBlocks: Annotated[list[WallBlock], Field(max_length=600)] = []
    furniture: Annotated[list[Furniture], Field(max_length=200)] = []
    wallHeight: Annotated[float, Field(ge=1.8, le=10)] = 2.7
    # Compass direction of the top of the plan: 0 is north, 90 is east.
    northDeg: Annotated[float, Field(ge=0, lt=360)] | None = None
    address: Address | None = None
    floors: Annotated[int, Field(ge=1, le=200)] | None = None
    unitFloor: Annotated[int, Field(ge=0, le=200)] | None = None

    @model_validator(mode="after")
    def unique_ids(self) -> "Home":
        for items in (self.rooms, self.openings, self.furniture):
            if len({item.id for item in items}) != len(items):
                raise ValueError("Each id must be different.")
        return self


class Wall(Strict):
    """Calculated from the rooms. It is not saved."""

    x1: float
    y1: float
    x2: float
    y2: float
    outside: bool


# What the user wants to see. "building" is one floor plan that repeats on each floor.
Scope = Literal["unit", "floor", "building"]


class Need(Strict):
    """Something that the user must give or correct."""

    code: Literal["closedRoom", "sizes", "north", "address", "floors", "unitFloor"]
    message: str
    # True: the 3D view is not possible before this is solved.
    blocks: bool
