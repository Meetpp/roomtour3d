"""What a reader finds on a plan, in pixels and printed text. plan_geometry.py calculates the metres.

Both readers give this: the rules in plan_rules.py, and the AI in plan_ai.py.
"""

from typing import Literal

from pydantic import BaseModel

from app.home_format import FurnitureKind, RoomType, Unit


class FoundPlan(BaseModel):
    page: int
    label: str
    left: int
    top: int
    right: int
    bottom: int


class Found(BaseModel):
    is_floor_plan: bool
    what_it_shows: str
    plans: list[FoundPlan]


class ReadPoint(BaseModel):
    x: float
    y: float


class ReadLine(BaseModel):
    x1: float
    y1: float
    x2: float
    y2: float


class ReadRoom(BaseModel):
    name: str
    type: RoomType
    corners: list[ReadPoint]
    width_text: str | None
    depth_text: str | None
    unsure: bool


class ReadOpening(ReadLine):
    kind: Literal["door", "window", "passage"]
    main_entrance: bool
    unsure: bool


class ReadDimension(ReadLine):
    text: str


class Reading(BaseModel):
    unit: Unit | None
    rooms: list[ReadRoom]
    openings: list[ReadOpening]
    dimensions: list[ReadDimension]
    north_arrow: ReadLine | None
    wall_height_text: str | None
    address: str | None
    floors: int | None
    unit_floor: int | None


class ReadPiece(BaseModel):
    kind: FurnitureKind
    x: float
    y: float
    width: float
    depth: float
    turn: Literal[0, 90, 180, 270]


class TracedReading(Reading):
    """What only the rules measure. The AI does not give it, so it is not in the schema of the AI."""

    walls: list[ReadLine] = []
    furniture: list[ReadPiece] = []
    leaf: float | None = None  # pixels of a usual door leaf, if the plan draws them
