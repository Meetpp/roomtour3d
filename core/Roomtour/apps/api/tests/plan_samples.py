"""Invented plans for the tests. 100 pixels are 1 metre."""

from app.plan_reading import Found, FoundPlan, ReadLine, ReadOpening, ReadPoint, ReadRoom, Reading


def line(x1, y1, x2, y2) -> ReadLine:
    return ReadLine(x1=x1, y1=y1, x2=x2, y2=y2)


def room(name, x1, y1, x2, y2, width=None, depth=None, type="other") -> ReadRoom:
    corners = [ReadPoint(x=x, y=y) for x, y in ((x1, y1), (x2, y1), (x2, y2), (x1, y2))]
    return ReadRoom(name=name, type=type, corners=corners, width_text=width, depth_text=depth, unsure=False)


def opening(kind, x1, y1, x2, y2, main=False) -> ReadOpening:
    return ReadOpening(kind=kind, x1=x1, y1=y1, x2=x2, y2=y2, main_entrance=main, unsure=False)


L_SHAPE = ReadRoom(
    name="Salón", type="living", width_text="6.0", depth_text="5.0", unsure=False,
    corners=[ReadPoint(x=x, y=y) for x, y in ((0, 0), (600, 0), (600, 300), (300, 300), (300, 500), (0, 500))],
)  # fmt: skip


def reading(**changes) -> Reading:
    values = dict(
        unit="m",
        rooms=[
            room("Bedroom", 100, 100, 460, 500, "3.60", "4.00", "bedroom"),
            room("Kitchen", 475, 100, 775, 500, "3.00", "4.00", "kitchen"),
            room("शयनकक्ष", 100, 515, 775, 815, None, "3.00", "bedroom"),
        ],
        openings=[
            opening("door", 467, 200, 467, 290),
            opening("door", 200, 507, 290, 507),
            opening("door", 400, 820, 500, 820, main=True),
            opening("window", 200, 95, 320, 95),
        ],
        dimensions=[],
        north_arrow=None, wall_height_text=None, address=None, floors=None, unit_floor=None,
    )  # fmt: skip
    return Reading(**{**values, **changes})


def found(*boxes, page=1) -> Found:
    plans = [
        FoundPlan(page=page, label=f"Type {number}", left=a, top=b, right=c, bottom=d)
        for number, (a, b, c, d) in enumerate(boxes, start=1)
    ]
    return Found(is_floor_plan=bool(plans), what_it_shows="A test plan", plans=plans)


def select_ai(company: str, mode: str, model: str = "model-1") -> None:
    """The Room Tour 3D admin selected this AI, with a fake key and a tested model."""
    from app import ai_settings
    from app.db import SessionLocal

    with SessionLocal() as db:
        row, choice = ai_settings.provider_of(db, company), ai_settings.choice_of(db)
        row.key_locked, row.model, row.model_ok = ai_settings.lock("fake-key-of-the-tests-123456"), model, True
        choice.mode, choice.company = mode, company
        db.commit()
